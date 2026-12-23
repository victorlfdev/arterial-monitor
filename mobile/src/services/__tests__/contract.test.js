/* global __dirname */
// O app real contra o servidor real, sem servidor falso: cada teste reproduz um
// problema que já aconteceu. Precisa de `npm ci` em ../server.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { openDevice: openAnyDevice, DatabaseSync } = require('./support/device');

const SERVER = path.resolve(__dirname, '../../../../server');
const installed = fs.existsSync(path.join(SERVER, 'node_modules'));
if (!installed && process.env.CI) throw new Error('Instale as dependências de server/ antes dos testes de contrato.');

// O servidor não inicia sem um código de acesso.
const TOKEN = 'codigo-de-teste-com-mais-de-32-caracteres';
const openDevice = (database, options) => openAnyDevice(database, { token: TOKEN, ...options });

const originalFetch = global.fetch;
const cleanups = [];

/** O fetch do jest-expo não sai para a rede; este usa HTTP de verdade. */
function realFetch(href, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(href, { method, headers }, response => {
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

async function startServer(dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-contrato-')), env = {}) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER, stdio: 'ignore',
    env: { ...process.env, NODE_ENV: 'test', API_TOKEN: TOKEN, PORT: String(port), DATA_DIR: dataDir, BACKUP_DAILY: 'false', ...env },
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
      if ((await realFetch(`${url}/health`)).ok) return { url, dataDir, stop };
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('O servidor de teste não respondeu.');
}

const api = async (url, method, route, body) =>
  (await realFetch(url + route, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: body && JSON.stringify(body) })).json();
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
    const { url } = await startServer();
    const a = openDevice(undefined, { url });
    await a.local.insertImportedReadings([imported]);
    await a.sync.fullSync();
    const b = openDevice(undefined, { url });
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
    const { url } = await startServer();
    const a = openDevice(undefined, { url });
    await a.local.insertImportedReadings([imported]);
    await a.sync.fullSync();
    await a.local.deleteReading((await a.local.getAllReadings())[0].id);
    await a.sync.fullSync();
    const b = openDevice(undefined, { url });
    await b.sync.fullSync();
    await b.local.insertImportedReadings([imported]);
    await b.sync.fullSync();
    await a.sync.fullSync();
    expect(await values(b)).toEqual([]);
    expect(await values(a)).toEqual([]);

    const c = openDevice(undefined, { url });
    await c.local.insertImportedReadings([imported]);
    await c.local.saveReading({ id: (await c.local.getAllReadings())[0].id, notes: 'era minha' });
    await c.sync.fullSync();
    await a.sync.fullSync();
    expect(await values(a)).toEqual([150]);
  });

  test('salvar um formulário aberto há tempo não desfaz o que outro aparelho corrigiu', async () => {
    const { url } = await startServer();
    const a = openDevice(undefined, { url });
    await measure(a, 120);
    await a.sync.fullSync();
    const { changedFields, initialValues, readForm } = require('../../components/home/reading-form-model');
    const [original] = await a.local.getAllReadings();
    const form = { ...initialValues(original, null), heartRate: '70' };
    const b = openDevice(undefined, { url });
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
    const { url } = await startServer();
    const device = openDevice(undefined, { url });
    const notes = `caixa d'água & "dor" <3`;
    const { id } = await measure(device, 120, { notes });
    for (const systolic of [121, 122]) {
      expect(await device.sync.fullSync()).toMatchObject({ status: 'ok' });
      await device.local.saveReading({ id, systolic, diastolic: 70 });
    }
    await device.sync.fullSync();
    expect(await device.local.getReading(id)).toMatchObject({ notes, systolic: 122 });
    expect((await api(url, 'GET', '/api/readings')).data).toMatchObject([{ notes, systolic: 122 }]);
  });

  test('editar uma medição excluída em outro aparelho não trava a fila nem perde a edição', async () => {
    const { url } = await startServer();
    const device = openDevice(undefined, { url });
    const { id } = await measure(device, 120);
    await device.sync.fullSync();
    const [{ id: serverId }] = (await api(url, 'GET', '/api/readings')).data;
    await api(url, 'DELETE', `/api/readings/${serverId}`);
    await device.local.saveReading({ id, systolic: 125, diastolic: 70 });
    await measure(device, 140);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect((await api(url, 'GET', '/api/readings')).data.map(row => row.systolic).sort()).toEqual([125, 140]);
  });

  test('trocar de servidor não sobrescreve nem apaga medições dos dois lados', async () => {
    const first = await startServer();
    const second = await startServer();
    await api(second.url, 'POST', '/api/readings', { systolic: 190, diastolic: 110 });
    const device = openDevice(undefined, { url: first.url });
    for (const systolic of [111, 112, 113]) await measure(device, systolic);
    await device.sync.fullSync();
    await device.server.setServerUrl(second.url);
    await measure(device, 114);
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await values(device)).toEqual([111, 112, 113, 114, 190]);
    expect((await api(second.url, 'GET', '/api/readings')).data).toHaveLength(5);
  });

  test('700 medições feitas sem rede sobem de uma vez', async () => {
    const { url } = await startServer();
    const device = openDevice(undefined, { url });
    for (let i = 0; i < 700; i++) await measure(device, 100 + (i % 90));
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await device.local.getPendingCount()).toBe(0);
  }, 30000);

  test('edições em campos diferentes, em dois aparelhos, são mantidas', async () => {
    const { url } = await startServer();
    const device = openDevice(undefined, { url });
    const { id } = await measure(device, 120);
    await device.sync.fullSync();
    const [{ id: serverId }] = (await api(url, 'GET', '/api/readings')).data;
    await api(url, 'PUT', `/api/readings/${serverId}`, { notes: 'do outro aparelho' });
    await device.local.saveReading({ id, systolic: 128, diastolic: 70 });
    await device.sync.fullSync();
    expect((await api(url, 'GET', '/api/readings')).data).toMatchObject([{ systolic: 128, notes: 'do outro aparelho' }]);
  });

  test('atualização: servidor e celular da versão antiga se ligam sem duplicar e com o texto recuperado', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-contrato-'));
    const legacy = new DatabaseSync(path.join(dataDir, 'readings.db'));
    legacy.exec(`CREATE TABLE medications (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT);
      CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL, heart_rate INTEGER,
        medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT, notes TEXT, arm TEXT, created_at TEXT, updated_at TEXT, client_id TEXT);
      INSERT INTO medications (name) VALUES ('Losartana');
      INSERT INTO readings (systolic, diastolic, notes, created_at, updated_at, client_id) VALUES
        (131, 81, 'd&amp;amp;#x27;água', '2026-10-01T11:00:00.000Z', '2026-10-01T11:00:00.000Z', 'abc-1'),
        (132, 82, NULL, '2026-10-02 11:00:00', '2026-10-02 11:00:00', NULL);`);
    legacy.close();
    const phone = new DatabaseSync(':memory:');
    phone.exec(`CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER UNIQUE, systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL,
        heart_rate INTEGER, medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT, notes TEXT, arm TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, synced_at TEXT, client_id TEXT, deleted_at TEXT);
      INSERT INTO readings (server_id, systolic, diastolic, notes, created_at, updated_at, synced_at, client_id) VALUES
        (1, 131, 81, 'd&amp;amp;#x27;água', '2026-10-01T11:00:00.000Z', '2026-10-01T11:00:00.000Z', '2026-10-01T11:00:01.000Z', 'abc-1'),
        (2, 132, 82, NULL, '2026-10-02 11:00:00', '2026-10-02 11:00:00', '2026-10-02T11:00:01.000Z', NULL),
        (NULL, 133, 83, NULL, '2026-10-03T11:00:00.000Z', '2026-10-03T11:00:00.000Z', NULL, 'abc-3');`);
    const { url } = await startServer(dataDir);
    const device = openDevice(phone, { url });
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(await values(device)).toEqual([131, 132, 133]);
    const { data } = await api(url, 'GET', '/api/readings');
    expect(data.map(row => row.systolic).sort()).toEqual([131, 132, 133]);
    expect(data.find(row => row.systolic === 131).notes).toBe("d'água");
    expect(fs.readdirSync(path.join(dataDir, 'backups'))).toHaveLength(1);
  });
});
