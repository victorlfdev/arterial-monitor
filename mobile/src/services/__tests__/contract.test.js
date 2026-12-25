/* global __dirname */
// O app real contra o servidor real, sem servidor falso: cada teste reproduz um
// problema que já aconteceu. Precisa de `npm ci` em ../server.
const { Buffer } = require('node:buffer');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { openDevice: openAnyDevice } = require('./support/device');

const SERVER = path.resolve(__dirname, '../../../../server');
const installed = fs.existsSync(path.join(SERVER, 'node_modules'));
if (!installed && process.env.CI) throw new Error('Instale as dependências de server/ antes dos testes de contrato.');

const ANA = 'ana@example.com';
const BIA = 'bia@example.com';
/** Um aparelho com a sessão (por padrão, a da Ana) já aberta naquele servidor. */
const openDevice = (database, { server, session = server.sessions[ANA], ...options }) =>
  openAnyDevice(database, { url: server.url, token: session.token, account: session.account, ...options });

const originalFetch = global.fetch;
const cleanups = [];

/** O fetch do jest-expo não sai para a rede; este usa HTTP de verdade. */
function realFetch(href, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(href, { method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({
        ok: response.statusCode < 300, status: response.statusCode,
        headers: { get: name => response.headers[name.toLowerCase()] ?? null },
        text: async () => text, json: async () => JSON.parse(text),
      }));
    });
    request.on('error', () => reject(new TypeError('Network request failed')));
    request.end(body);
  });
}

/** Cria a conta e a sessão sem passar pelo Google. Só com o servidor fechado. */
function createSession(dataDir, email) {
  return JSON.parse(execFileSync(process.execPath, ['test/create-session.js', email], {
    cwd: SERVER, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dataDir },
  }).trim().split('\n').at(-1));
}

async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-contrato-'));
  const sessions = Object.fromEntries([ANA, BIA].map(email => [email, createSession(dataDir, email)]));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER, stdio: 'ignore',
    env: {
      ...process.env, NODE_ENV: 'test', PORT: String(port), DATA_DIR: dataDir, BACKUP_DAILY: 'false',
      GOOGLE_CLIENT_ID: 'teste.apps.googleusercontent.com', ALLOWED_EMAILS: `${ANA},${BIA}`,
    },
  });
  const url = `http://127.0.0.1:${port}`;
  const stop = () => new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode) return resolve();
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
  cleanups.push(async () => { await stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error('O servidor de teste não abriu.');
    try {
      if ((await realFetch(`${url}/health`)).ok) return { url, sessions };
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('O servidor de teste não respondeu.');
}

const api = async ({ url, sessions }, method, route, body, email = ANA) =>
  (await realFetch(url + route, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessions[email].token}` }, body: body && JSON.stringify(body) })).json();
const measure = (device, systolic, extra = {}) => device.local.saveReading({ systolic, diastolic: 70, ...extra });
const values = async device => (await device.local.getAllReadings()).map(reading => reading.systolic).sort();

(installed ? describe : describe.skip)('contrato entre app e servidor', () => {
  beforeEach(() => { global.fetch = realFetch; });
  afterEach(async () => {
    global.fetch = originalFetch;
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  const imported = {
    external_id: 'x1', client_id: 'health-x1', systolic: 150, diastolic: 90, heart_rate: null, medication_used: null, medication_name: null,
    symptoms: null, notes: null, arm: null, created_at: '2026-12-01T10:00:00.000Z',
  };

  test('importar do app de saúde não desfaz a correção feita em outro aparelho', async () => {
    const server = await startServer();
    const a = openDevice(undefined, { server });
    await a.local.insertImportedReadings([imported]);
    await a.sync.fullSync();
    const b = openDevice(undefined, { server });
    const [reading] = await a.local.getAllReadings();
    await a.local.saveReading({ id: reading.id, systolic: 130, diastolic: 80, notes: 'corrigida' });
    await a.sync.fullSync();
    await b.local.insertImportedReadings([imported]);
    await b.sync.fullSync();
    await a.sync.fullSync();
    for (const device of [a, b]) {
      expect(await device.local.getAllReadings()).toEqual([expect.objectContaining({ systolic: 130, diastolic: 80, notes: 'corrigida' })]);
    }
  });

  test('importar não traz de volta uma medição excluída, mas uma edição feita aqui prevalece', async () => {
    const server = await startServer();
    const a = openDevice(undefined, { server });
    await a.local.insertImportedReadings([imported]);
    await a.sync.fullSync();
    await a.local.deleteReading((await a.local.getAllReadings())[0].id);
    await a.sync.fullSync();
    const b = openDevice(undefined, { server });
    await b.sync.fullSync();
    await b.local.insertImportedReadings([imported]);
    await b.sync.fullSync();
    await a.sync.fullSync();
    expect(await values(b)).toEqual([]);
    expect(await values(a)).toEqual([]);

    const c = openDevice(undefined, { server });
    await c.local.insertImportedReadings([imported]);
    await c.local.saveReading({ id: (await c.local.getAllReadings())[0].id, notes: 'era minha' });
    await c.sync.fullSync();
    await a.sync.fullSync();
    expect(await values(a)).toEqual([150]);
  });

  test('salvar um formulário aberto há tempo não desfaz o que outro aparelho corrigiu', async () => {
    const server = await startServer();
    const a = openDevice(undefined, { server });
    await measure(a, 120);
    await a.sync.fullSync();
    const { changedFields, initialValues, readForm } = require('../../components/home/reading-form-model');
    const [original] = await a.local.getAllReadings();
    const form = { ...initialValues(original, null), heartRate: '70' };
    const b = openDevice(undefined, { server });
    await b.sync.fullSync();
    await b.local.saveReading({ id: (await b.local.getAllReadings())[0].id, systolic: 160, diastolic: 95, notes: 'de B' });
    await b.sync.fullSync();
    await a.sync.fullSync();
    const changes = changedFields(readForm(form, original).input, original);
    expect(changes).toEqual({ heart_rate: 70 });
    await a.local.saveReading({ ...changes, id: original.id });
    await a.sync.fullSync();
    await b.sync.fullSync();
    expect(await b.local.getAllReadings()).toEqual([expect.objectContaining({ systolic: 160, diastolic: 95, notes: 'de B', heart_rate: 70 })]);
  });

  test('texto com aspas e & não muda, nem depois de várias edições', async () => {
    const server = await startServer();
    const device = openDevice(undefined, { server });
    const notes = `caixa d'água & "dor" <3`;
    const { id } = await measure(device, 120, { notes });
    for (const systolic of [121, 122]) {
      expect(await device.sync.fullSync()).toMatchObject({ status: 'ok' });
      await device.local.saveReading({ id, systolic, diastolic: 70 });
    }
    await device.sync.fullSync();
    expect(await device.local.getReading(id)).toMatchObject({ notes, systolic: 122 });
    expect((await api(server, 'GET', '/api/readings')).data).toMatchObject([{ notes, systolic: 122 }]);
  });

  test('editar uma medição excluída em outro aparelho não trava a fila nem perde a edição', async () => {
    const server = await startServer();
    const device = openDevice(undefined, { server });
    const { id } = await measure(device, 120);
    await device.sync.fullSync();
    const [{ id: serverId }] = (await api(server, 'GET', '/api/readings')).data;
    await api(server, 'DELETE', `/api/readings/${serverId}`);
    await device.local.saveReading({ id, systolic: 125, diastolic: 70 });
    await measure(device, 140);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect((await api(server, 'GET', '/api/readings')).data.map(row => row.systolic).sort()).toEqual([125, 140]);
  });

  // A mesma pessoa em outro servidor teria outro id; aqui importa só a troca de database_id.
  test('trocar de servidor não sobrescreve nem apaga medições dos dois lados', async () => {
    const first = await startServer();
    const second = await startServer();
    await api(second, 'POST', '/api/readings', { systolic: 190, diastolic: 110 });
    const device = openDevice(undefined, { server: first });
    for (const systolic of [111, 112, 113]) await measure(device, systolic);
    await device.sync.fullSync();
    device.connect(second.url, second.sessions[ANA].token);
    await measure(device, 114);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await values(device)).toEqual([111, 112, 113, 114, 190]);
    expect((await api(second, 'GET', '/api/readings')).data).toHaveLength(5);
  });

  test('700 medições feitas sem rede sobem de uma vez', async () => {
    const server = await startServer();
    const device = openDevice(undefined, { server });
    for (let i = 0; i < 700; i++) await measure(device, 100 + (i % 90));
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await device.local.getPendingCount()).toBe(0);
  }, 30000);

  test('edições em campos diferentes, em dois aparelhos, são mantidas', async () => {
    const server = await startServer();
    const device = openDevice(undefined, { server });
    const { id } = await measure(device, 120);
    await device.sync.fullSync();
    const [{ id: serverId }] = (await api(server, 'GET', '/api/readings')).data;
    await api(server, 'PUT', `/api/readings/${serverId}`, { notes: 'do outro aparelho' });
    await device.local.saveReading({ id, systolic: 128, diastolic: 70 });
    await device.sync.fullSync();
    expect((await api(server, 'GET', '/api/readings')).data).toMatchObject([{ systolic: 128, notes: 'do outro aparelho' }]);
  });

  test('duas contas no mesmo servidor, até com o mesmo client_id, não veem as medições uma da outra', async () => {
    const server = await startServer();
    const a = openDevice(undefined, { server });
    await a.local.insertImportedReadings([imported]);
    await measure(a, 111);
    const b = openDevice(undefined, { server, session: server.sessions[BIA] });
    await b.local.insertImportedReadings([{ ...imported, systolic: 140 }]);
    await a.local.addMedicationName('Remédio da Ana');
    for (const device of [a, b, a, b]) expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect([await values(a), await values(b)]).toEqual([[111, 150], [140]]);
    expect(await b.local.getMedicationNames()).not.toContain('Remédio da Ana');
    expect((await api(server, 'GET', '/api/readings', undefined, BIA)).data.map(row => row.systolic)).toEqual([140]);
  });

  test('lembretes, doses, semanas, pausas e nome: vão, voltam, mudam, são excluídos e não cruzam contas', async () => {
    const server = await startServer();
    const at = new Date(2026, 11, 22, 12);
    const a = openDevice(undefined, { server });
    const b = openDevice(undefined, { server });
    // Uma espera entre contas diferentes: veja support/device.
    await b.local.getReminders();
    const bia = openDevice(undefined, { server, session: server.sessions[BIA] });
    const sync = async (...devices) => { for (const device of devices) expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 }); };
    const view = async ({ local }) => ({
      doses: (await local.getDoses(at)).map(({ id, ...dose }) => dose), taken: await local.getDosesTaken(), name: await local.getProfileName(),
      weeks: (await local.getWeeks()).map(({ id, ...week }) => week), pauses: await local.getStreakPauses(), pending: await local.getPendingCount(),
    });
    const reminder = { name: 'Ácido "fólico" & cia\n5 mg \\', hour: 8, minute: 0, enabled: true };
    const onA = await a.local.saveReminder(reminder);
    const onB = await b.local.saveReminder({ ...reminder, name: reminder.name.toLowerCase() });
    await a.local.markDose(onA.id, 'taken', at);
    await b.local.markDose(onB.id, 'taken', new Date(2026, 11, 21, 12));
    await a.local.insertWeek('2026-12-18');
    await b.local.insertWeek('2026-12-20');
    await a.local.setStreakPause('2026-12-19', true);
    await a.local.setProfileName('Ana "Zê"');
    await measure(a, 120);
    await sync(a, b, a, bia);
    expect(await view(b)).toEqual(await view(a));
    expect(await view(a)).toMatchObject({
      doses: [{ hour: 8, enabled: true, takenAt: at.toISOString() }], taken: 2, name: 'Ana "Zê"', pauses: ['2026-12-19'], pending: 0,
      weeks: [{ started_on: '2026-12-20', ended_on: null }, { started_on: '2026-12-18', ended_on: '2026-12-20' }],
    });
    expect(await view(bia)).toEqual({ doses: [], taken: 0, name: '', weeks: [], pauses: [], pending: 0 });

    const [{ id }] = await b.local.getReminders();
    await b.local.saveReminder({ id, hour: 9, enabled: false });
    await b.local.markDose(id, null, at);
    await b.local.setStreakPause('2026-12-19', false);
    await b.local.setProfileName('');
    await measure(b, 130);
    await sync(b, a);
    expect(await view(a)).toEqual(await view(b));
    expect(await view(a)).toMatchObject({ doses: [{ hour: 9, enabled: false, takenAt: null }], taken: 1, name: '', pauses: [] });
    await a.local.deleteReminder(onA.id);
    await sync(a, b);
    expect(await b.local.getReminders()).toEqual([]);
    expect([await values(a), await values(b)]).toEqual([[120, 130], [120, 130]]);
    // Tudo confirmado: o próximo sync não envia nada.
    const { latest_revision: revision } = await api(server, 'GET', '/api/items');
    await sync(a, b);
    expect((await api(server, 'GET', '/api/items')).latest_revision).toBe(revision);
  });

  test('itens: trocar de servidor reenvia tudo, e mais de um lote sobe inteiro', async () => {
    const [first, second] = [await startServer(), await startServer()];
    const device = openDevice(undefined, { server: first });
    const { id } = await device.local.saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
    for (let day = 1; day <= 230; day++) await device.local.markDose(id, 'taken', new Date(2026, 0, day, 12));
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    device.connect(second.url, second.sessions[ANA].token);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await device.local.getPendingCount()).toBe(0);
    const other = openDevice(undefined, { server: second });
    expect(await other.sync.fullSync()).toMatchObject({ status: 'ok' });
    expect([await other.local.getDosesTaken(), (await other.local.getReminders()).length]).toEqual([230, 1]);
  }, 30000);

  test('planos, pulos e dados da pessoa passam pelo servidor sem mudar', async () => {
    const server = await startServer();
    const [a, b] = [openDevice(undefined, { server }), openDevice(undefined, { server })];
    const sync = async (...devices) => { for (const device of devices) expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 }); };
    const view = async ({ local }) => ({
      reminders: (await local.getReminders()).map(({ id, ...rest }) => rest), marks: await local.getDoseMarks(), about: await local.getAbout(), pending: await local.getPendingCount(),
    });
    const { id } = await a.local.saveReminder({
      name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: { dose: '"meio" & meio', weekdays: 42, endsOn: '2027-01-10', alarm: false, stock: 30, units: 2 },
    });
    await a.local.saveReminder({ name: 'Metformina', hour: 20, minute: 0, enabled: true });
    await a.local.markDose(id, 'skipped', new Date(2026, 11, 21, 12), 'Enjoo');
    await a.local.setAbout({ birthDate: '1990-01-02', purpose: 'appointment', pregnant: true });
    await sync(a, b);
    expect(await view(b)).toEqual(await view(a));
    expect(await view(b)).toMatchObject({ pending: 0, marks: [{ reason: 'Enjoo' }], about: { pregnant: true } });
    await b.local.setAbout({ birthDate: null, pregnant: null });
    await b.local.deleteReminder((await b.local.getReminders())[0].id);
    await sync(b, a);
    expect(await view(b)).toEqual(await view(a));
    const { latest_revision: revision } = await api(server, 'GET', '/api/items');
    await sync(a, b);
    expect((await api(server, 'GET', '/api/items')).latest_revision).toBe(revision);
  });

  test('ciclos e remédios sem horário passam pelo servidor sem mudar, e a família vê só o ciclo', async () => {
    const server = await startServer();
    const [a, b] = [openDevice(undefined, { server }), openDevice(undefined, { server })];
    const sync = async (...devices) => { for (const device of devices) expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 }); };
    const view = async ({ local }) => ({
      reminders: (await local.getReminders()).map(({ id, ...rest }) => rest), asNeeded: await local.getAsNeeded(), intakes: await local.getIntakes(), pending: await local.getPendingCount(),
    });
    await a.local.saveTreatment({ reminders: [], name: 'Metotrexato', times: [{ hour: 8, minute: 0 }, { hour: 20, minute: 0 }], plan: { everyDays: 3, cycleStart: '2026-12-22', stock: 9 } });
    await a.local.saveAsNeeded({ name: 'Dipirona "gotas"', dose: '20 gotas', minHours: 6 });
    await a.local.addIntake((await a.local.getAsNeeded())[0].key, new Date());
    await sync(a, b);
    expect(await view(b)).toEqual(await view(a));
    expect(await view(b)).toMatchObject({ pending: 0, reminders: [{ plan: { everyDays: 3, stock: 9 } }, {}], intakes: [{ dose: '20 gotas' }] });
    const client = require('../api');
    const as = email => ({ url: server.url, token: server.sessions[email].token });
    const link = await client.inviteFamily(as(ANA), BIA, { shareNames: true, shareReadings: true });
    await client.acceptFamily(as(BIA), link.id);
    const summary = await client.getFamilySummary(as(BIA), link.id);
    expect(summary.reminders).toMatchObject([{ everyDays: 3, cycleStart: '2026-12-22' }, { everyDays: 3 }]);
    expect(JSON.stringify(summary)).not.toContain('Dipirona');
    await b.local.saveReminder({ id: (await b.local.getReminders())[0].id, plan: { everyDays: null, cycleStart: null } });
    await b.local.deleteAsNeeded((await b.local.getAsNeeded())[0].key);
    await sync(b, a);
    expect(await view(b)).toEqual(await view(a));
    expect((await client.getFamilySummary(as(BIA), link.id)).reminders[0]).toMatchObject({ everyDays: null, cycleStart: null });
  });

  test('família, aparelhos e exclusão da conta', async () => {
    const server = await startServer();
    const ana = openDevice(undefined, { server });
    const client = require('../api');
    const as = email => ({ url: server.url, token: server.sessions[email].token });
    const link = await client.inviteFamily(as(ANA), BIA, { shareNames: true, shareReadings: false });
    expect(link).toMatchObject({ email: BIA, status: 'pending', shareNames: true, shareReadings: false });
    expect((await client.getFamily(as(BIA))).following).toEqual([expect.objectContaining({ id: link.id, email: ANA, status: 'pending' })]);
    expect(await client.acceptFamily(as(BIA), link.id)).toMatchObject({ status: 'accepted' });

    const now = new Date();
    const { id, key } = await ana.local.saveReminder({ name: 'Losartana', hour: 12, minute: 0, enabled: true, plan: { weekdays: 127 } }, now);
    await ana.local.markDose(id, 'skipped', now, 'segredo');
    await measure(ana, 120);
    await ana.sync.fullSync();
    const summary = await client.getFamilySummary(as(BIA), link.id);
    expect(summary).toMatchObject({
      person: { email: ANA }, reminders: [{ key, name: 'Losartana', hour: 12, weekdays: 127, endsOn: null }],
      doses: [{ reminderKey: key, status: 'skipped' }], lastReading: { systolic: null, diastolic: null },
    });
    expect(JSON.stringify(summary)).not.toContain('segredo');
    expect(await client.updateFamily(as(ANA), link.id, { shareNames: false })).toMatchObject({ shareNames: false, shareReadings: false });
    expect((await client.getFamilySummary(as(BIA), link.id)).reminders[0].name).toBeNull();
    await client.removeFamily(as(BIA), link.id);
    await expect(client.getFamilySummary(as(BIA), link.id)).rejects.toMatchObject({ status: 404 });

    const sessions = await client.getSessions(as(ANA));
    expect(sessions).toEqual([expect.objectContaining({ id: expect.any(String), current: true, createdAt: expect.any(String) })]);
    await expect(client.deleteAccount(as(ANA), BIA)).rejects.toMatchObject({ code: 'email_mismatch' });
    await client.deleteAccount(as(ANA), ANA);
    await expect(client.getSessions(as(ANA))).rejects.toMatchObject({ kind: 'unauthorized' });
    await client.endSession(as(BIA), (await client.getSessions(as(BIA)))[0].id);
    await expect(client.getFamily(as(BIA))).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  test('login, teste de endereço e saída falam a mesma língua', async () => {
    const server = await startServer();
    const device = openDevice(undefined, { server });
    const { checkHealth, loginWithGoogle, logout } = require('../api');
    await expect(checkHealth(server.url)).resolves.toBeUndefined();
    await expect(loginWithGoogle(server.url, '')).rejects.toMatchObject({ status: 400 });
    expect((await api(server, 'GET', '/api/account')).account).toEqual(server.sessions[ANA].account);
    await measure(device, 120);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok' });
    await logout({ url: server.url, token: server.sessions[ANA].token });
    await measure(device, 121);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'unauthorized' });
    expect(await values(device)).toEqual([120, 121]);
    expect(await device.local.getPendingCount()).toBe(1);
    expect((await api(server, 'GET', '/api/account', undefined, BIA)).account.email).toBe(BIA);
  });
});
