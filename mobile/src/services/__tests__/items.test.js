// Lembretes, doses, semanas, pausas e nome entre aparelhos.
const { openDevice, DatabaseSync } = require('./support/device');
const { FakeServer, serve } = require('./support/fake-server');

const A = 'http://servidor-a';
const originalFetch = global.fetch;
const NOW = new Date(2026, 11, 22, 12);
let server;
beforeEach(() => {
  server = new FakeServer();
  serve({ [A]: server });
});
afterEach(() => { global.fetch = originalFetch; });

const remind = (device, extra = {}) => device.local.saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true, ...extra });
const sync = async (...devices) => { for (const device of devices) expect(await device.sync.fullSync()).toMatchObject({ status: 'ok' }); };
/** O que a pessoa vê, sem os ids locais. */
async function view({ local }, now = NOW) {
  const strip = ({ id, ...rest }) => rest;
  return {
    doses: (await local.getDoses(now)).map(strip), taken: await local.getDosesTaken(), weeks: (await local.getWeeks()).map(strip),
    pauses: await local.getStreakPauses(), name: await local.getProfileName(), about: await local.getAbout(),
    reminders: (await local.getReminders()).map(strip), marks: await local.getDoseMarks(),
    asNeeded: await local.getAsNeeded(), intakes: await local.getIntakes(),
  };
}
async function expectSame(...devices) {
  const first = await view(devices[0]);
  for (const device of devices) {
    expect(await view(device)).toEqual(first);
    expect(await device.local.getPendingCount()).toBe(0);
  }
  return first;
}
const later = () => new Promise(resolve => setTimeout(resolve, 3));

describe('migração 1 para 2', () => {
  /** Um banco como o app 2.0.0 deixa. */
  function version1() {
    const database = new DatabaseSync(':memory:');
    database.exec(`
      CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL, server_id INTEGER, systolic INTEGER NOT NULL,
        diastolic INTEGER NOT NULL, heart_rate INTEGER, medication_used INTEGER, medication_name TEXT, symptoms TEXT, notes TEXT, arm TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, synced_at TEXT, sync_error TEXT, deleted_at TEXT, base_json TEXT, base_revision INTEGER);
      CREATE UNIQUE INDEX idx_readings_client_id ON readings(client_id);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE medications_cache (name TEXT PRIMARY KEY COLLATE NOCASE, pending INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE medication_reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hour INTEGER NOT NULL, minute INTEGER NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE medication_doses (reminder_id INTEGER NOT NULL, day TEXT NOT NULL, taken_at TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (reminder_id, day));
      CREATE TABLE measurement_weeks (id INTEGER PRIMARY KEY AUTOINCREMENT, started_on TEXT NOT NULL, ended_on TEXT);
      CREATE TABLE streak_pauses (day TEXT PRIMARY KEY);
      CREATE TABLE health_links (external_id TEXT PRIMARY KEY, client_id TEXT NOT NULL, version TEXT NOT NULL);
      PRAGMA user_version = 1;
      INSERT INTO readings (client_id, systolic, diastolic, created_at, updated_at, synced_at, base_json, base_revision)
        VALUES ('r1', 120, 80, '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', '{}', 3);
      INSERT INTO meta VALUES ('profile_name', 'Dona "Zê"'), ('health_connected', '1'), ('cursor', '3');
      INSERT INTO medication_reminders VALUES (2, 'Losartana', 8, 0, 1), (5, 'Ácido "X" \\ 5 mg', 23, 30, 0);
      INSERT INTO medication_doses VALUES
        (2, '2026-12-21', '2026-12-21T11:00:00.000Z', 'Losartana'), (2, '2026-12-22', '2026-12-22T11:05:00.000Z', 'Losartana antiga'),
        (3, '2026-12-01', '2026-12-01T11:00:00.000Z', 'Apagado'), (3, '2026-12-02', '2026-12-02T11:00:00.000Z', 'Apagado'),
        (4, '2026-12-01', '2026-12-01T11:00:00.000Z', 'Outro apagado');
      INSERT INTO measurement_weeks VALUES (1, '2026-12-01', '2026-12-07'), (2, '2026-12-20', NULL);
      INSERT INTO streak_pauses VALUES ('2026-12-10');
      INSERT INTO health_links VALUES ('x', 'r1', 'import');`);
    return database;
  }

  test('nada do que a pessoa vê muda, nem os ids que identificam os avisos', async () => {
    const { local, database, rows } = openDevice(version1());
    expect((await local.getReminders()).map(({ key, plan, ...rest }) => rest)).toEqual([
      { id: 2, name: 'Losartana', hour: 8, minute: 0, enabled: true }, { id: 5, name: 'Ácido "X" \\ 5 mg', hour: 23, minute: 30, enabled: false },
    ]);
    expect((await local.getDoses(NOW)).map(dose => [dose.id, dose.takenAt])).toEqual([[2, '2026-12-22T11:05:00.000Z'], [5, null]]);
    expect(await local.getDosesTaken()).toBe(5);
    expect(await local.getWeeks()).toEqual([
      { id: 2, started_on: '2026-12-20', ended_on: null }, { id: 1, started_on: '2026-12-01', ended_on: '2026-12-07' },
    ]);
    expect([await local.getStreakPauses(), await local.getProfileName(), rows()[0].base_revision]).toEqual([['2026-12-10'], 'Dona "Zê"', 3]);
    expect(await local.getHealthLinks()).toHaveLength(1);
    // Uma key por lembrete, mesmo dos apagados; as dos existentes combinam com as doses.
    const doses = database.prepare('SELECT reminder_key AS key, name, day FROM medication_doses').all();
    expect(new Set(doses.map(dose => dose.key)).size).toBe(3);
    expect(doses.filter(dose => dose.key === doses.find(item => item.name === 'Apagado').key)).toHaveLength(2);
    // O próximo lembrete não reaproveita o id de um apagado.
    expect((await remind({ local }, { hour: 9 })).id).toBe(6);
  });

  test('sobe inteiro, e um celular novo recebe o mesmo, com as doses de lembretes apagados', async () => {
    const old = openDevice(version1());
    const before = await view(old);
    expect(await old.local.getPendingCount()).toBe(11);
    await sync(old);
    const fresh = openDevice();
    await sync(fresh, old);
    expect(await expectSame(fresh, old)).toEqual(before);
    expect(server.liveItems('dose')).toHaveLength(5);
  });

  test('interrompida em qualquer comando, desfaz tudo e conclui na próxima abertura', async () => {
    let finished = false;
    for (let failAt = 1; !finished; failAt++) {
      const database = version1();
      const device = openDevice(database);
      let calls = 0;
      for (const method of ['execAsync', 'runAsync', 'getAllAsync']) {
        const real = device.adapter[method];
        device.adapter[method] = async (sql, params) => {
          if (sql !== 'ROLLBACK' && ++calls === failAt) throw new Error('disk full');
          return real(sql, params);
        };
      }
      finished = await device.local.getReminders().then(() => calls < failAt, () => false);
      if (!finished) {
        const again = openDevice(database);
        expect([(await again.local.getReminders()).length, await again.local.getDosesTaken()]).toEqual([2, 5]);
      }
    }
  });
});

describe('dois aparelhos', () => {
  test('tudo o que se cria, muda e exclui chega ao outro', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a);
    const other = await remind(a, { name: 'Metformina', hour: 20 });
    await a.local.markDose(id, 'taken', NOW);
    await a.local.insertWeek('2026-12-20');
    await a.local.setStreakPause('2026-12-22', true);
    await a.local.setProfileName('Ana');
    await sync(a, b);
    expect(await expectSame(a, b)).toMatchObject({
      doses: [{ name: 'Losartana', enabled: true, takenAt: NOW.toISOString() }, { name: 'Metformina' }], weeks: [{ ended_on: null }], pauses: ['2026-12-22'], name: 'Ana',
    });
    const [onB] = await b.local.getReminders();
    await b.local.saveReminder({ id: onB.id, hour: 9, enabled: false });
    await b.local.markDose(onB.id, null, NOW);
    await b.local.closeWeek((await b.local.getWeeks())[0].id, '2026-12-22');
    await b.local.setStreakPause('2026-12-22', false);
    await b.local.setProfileName('');
    await sync(b, a);
    expect(await expectSame(a, b)).toMatchObject({
      doses: [{ name: 'Losartana', hour: 9, enabled: false, takenAt: null }, {}], taken: 0, weeks: [{ ended_on: '2026-12-22' }], pauses: [], name: '',
    });
    expect((await a.local.getReminders())[0].id).toBe(id);
    await a.local.markDose(other.id, 'taken', NOW);
    await a.local.deleteReminder(other.id);
    await sync(a, b);
    // A dose de um lembrete excluído continua contando, também no outro aparelho.
    expect(await expectSame(a, b)).toMatchObject({ doses: [{ name: 'Losartana' }], taken: 1 });
  });

  test('alteração pendente vence a remota do mesmo item, inclusive exclusão', async () => {
    const [a, b] = [openDevice(), openDevice()];
    for (const name of ['R1', 'R2', 'R3']) await remind(a, { name });
    await sync(a, b);
    const ids = async device => (await device.local.getReminders()).map(item => item.id);
    const [a1, a2, a3] = await ids(a);
    const [b1, b2, b3] = await ids(b);
    await a.local.saveReminder({ id: a1, hour: 10 });
    await b.local.saveReminder({ id: b1, hour: 11 });
    await a.local.deleteReminder(a2);
    await b.local.saveReminder({ id: b2, hour: 12 });
    await a.local.saveReminder({ id: a3, hour: 13 });
    await b.local.deleteReminder(b3);
    await sync(a, b, a);
    const { doses } = await expectSame(a, b);
    expect(doses.map(({ name, hour }) => [name, hour])).toEqual([['R1', 11], ['R2', 12]]);
  });

  test('o nome nunca preenchido não apaga o da conta', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await a.local.setProfileName('Ana');
    await sync(a, b);
    expect(await b.local.getProfileName()).toBe('Ana');
    expect(server.requests.filter(item => item.method === 'POST')).toHaveLength(1);
  });

  test('marcar a dose que o outro aparelho já marcou não desmarca nem troca a hora', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a);
    await sync(a, b);
    await a.local.markDose(id, 'taken', NOW);
    await sync(a, b);
    const [onB] = await b.local.getReminders();
    await b.local.markDose(onB.id, 'taken', new Date(NOW.getTime() + 60_000));
    expect(await b.local.getPendingCount()).toBe(0);
    await sync(b, a);
    expect((await expectSame(a, b)).doses[0].takenAt).toBe(NOW.toISOString());
  });

  test('mudanças e falhas aleatórias terminam iguais, sem item pendente', async () => {
    let seed = 11;
    const random = max => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % max; };
    const devices = [openDevice(), openDevice()];
    for (let step = 0; step < 250; step++) {
      const { local, sync: { fullSync } } = devices[random(2)];
      const reminders = await local.getReminders();
      const { id } = reminders[random(reminders.length || 1)] ?? {};
      const day = `2026-12-1${random(5)}`;
      const action = random(9);
      if (!id || action === 0) await remind({ local }, { name: `R${random(3)}`, hour: 8 + random(3) });
      else if (action === 1) await local.saveReminder({ id, hour: random(24), enabled: !!random(2) });
      else if (action === 2) await local.markDose(id, random(2) ? 'taken' : null, new Date(`${day}T12:00:00`));
      else if (action === 3) await local.setStreakPause(day, !!random(2));
      else if (action === 4) await local.setProfileName(`N${random(4)}`);
      else if (action === 5) {
        const choice = random(8);
        if (choice === 0) await local.deleteReminder(id);
        else if (choice === 1) await local.saveReminder({ id, plan: { weekdays: 1 + random(127), dose: random(2) ? 'meio' : null } });
        else if (choice === 2) await local.saveReminder({ id, plan: { stock: random(30), alarm: !!random(2) } });
        else if (choice === 3) await local.markDose(id, 'skipped', new Date(`${day}T13:00:00`), random(2) ? 'Enjoo' : null);
        else if (choice === 5) await local.saveReminder({ id, plan: random(3) ? { everyDays: 2 + random(3), cycleStart: day } : { everyDays: null, cycleStart: null } });
        else if (choice === 6) {
          const [medication] = await local.getAsNeeded();
          if (!medication || !random(3)) await local.saveAsNeeded({ key: medication?.key, name: `S${random(3)}`, dose: null, minHours: null });
          else if (random(4)) await local.addIntake(medication.key, new Date(`${day}T12:00:00`), NOW);
          else await local.deleteAsNeeded(medication.key);
        } else if (choice === 7) await local.saveTreatment({ reminders: [id], times: [{ id, hour: 8, minute: 0 }, { hour: 20, minute: random(60) }] });
        else await local.setAbout({ pregnant: [null, true, false][random(3)] });
      }
      else if (action === 6) {
        const open = (await local.getWeeks()).find(week => !week.ended_on);
        if (open) await local.closeWeek(open.id, day);
        else await local.insertWeek(day);
      } else {
        const failAt = random(3) ? 0 : 1 + random(6);
        let calls = 0;
        const fail = () => { if (++calls === failAt) throw new TypeError('Network request failed'); };
        server.before = random(2) ? fail : null;
        server.after = server.before ? null : fail;
        await fullSync();
        server.before = server.after = null;
      }
    }
    await sync(...devices, ...devices, ...devices);
    const { weeks } = await expectSame(...devices);
    expect(weeks.filter(week => !week.ended_on).length).toBeLessThanOrEqual(1);
    const doses = await devices[0].local.getDosesTaken();
    expect(server.liveItems('dose')).toHaveLength(doses);
    const reminders = await devices[0].local.getReminders();
    expect(server.liveItems('reminder')).toHaveLength(reminders.length);
    // Nenhum plano sobra sem lembrete.
    for (const kind of ['plan', 'cycle']) expect(server.liveItems(kind).every(({ key }) => reminders.some(reminder => key === reminder.key))).toBe(true);
  });
});

describe('duplicatas criadas antes de sincronizar', () => {
  test.each([[['a', 'b', 'a']], [['b', 'a', 'b']]])('o mesmo lembrete vira um só, com as doses dos dois (%s)', async order => {
    const devices = { a: openDevice(), b: openDevice() };
    const { a, b } = devices;
    const onA = await remind(a, { name: 'Ácido fólico' });
    const onB = await remind(b, { name: ' ACIDO  FOLICO' });
    await remind(b, { name: 'Ácido fólico', hour: 20 });
    await a.local.markDose(onA.id, 'taken', new Date(2026, 11, 20, 9));
    await b.local.markDose(onB.id, 'taken', new Date(2026, 11, 21, 9));
    for (const name of order) await sync(devices[name]);
    const { doses, taken } = await expectSame(a, b);
    expect(doses.map(dose => dose.hour)).toEqual([8, 20]);
    expect(taken).toBe(2);
    expect([server.liveItems('reminder').length, server.liveItems('dose').length]).toEqual([2, 2]);
    // O id que já tinha o aviso agendado continua.
    expect([(await a.local.getReminders())[0].id, (await b.local.getReminders())[0].id]).toEqual([onA.id, onB.id]);
  });

  test('a mesma dose marcada nos dois conta uma vez, e juntar não cala um aviso ligado', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await a.local.markDose((await remind(a, { enabled: false })).id, 'taken', NOW);
    await b.local.markDose((await remind(b)).id, 'taken', new Date(NOW.getTime() + 60_000));
    await sync(a, b, a);
    expect(await expectSame(a, b)).toMatchObject({ taken: 1, doses: [{ enabled: true, takenAt: NOW.toISOString() }] });
  });

  test('já sincronizados não são unidos, nem quando o servidor muda', async () => {
    const a = openDevice();
    await remind(a);
    await sync(a);
    server.setItem('reminder', '33333333-3333-4333-8333-333333333333', { name: 'Losartana', hour: 8, minute: 0, enabled: true });
    await sync(a);
    expect(await a.local.getReminders()).toHaveLength(2);
    server.databaseId = 'outro';
    await sync(a);
    expect(await a.local.getReminders()).toHaveLength(2);
  });

  test('enviado sem que a resposta voltasse não é tratado como nunca enviado', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await remind(a);
    server.after = ({ method }) => { if (method === 'POST') { server.after = null; throw new TypeError('Network request failed'); } };
    expect((await a.sync.fullSync()).status).toBe('offline');
    await remind(b);
    await sync(b, a, b);
    await expectSame(a, b);
    expect(server.liveItems('reminder')).toHaveLength(1);
  });

  test('a mesma semana vira uma; encerrar e recomeçar no mesmo dia não se perde', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await a.local.insertWeek('2026-12-20');
    await a.local.closeWeek((await a.local.getWeeks())[0].id, '2026-12-20');
    await sync(a);
    await a.local.insertWeek('2026-12-20');
    await sync(a);
    expect((await a.local.getWeeks()).map(week => week.ended_on)).toEqual([null, '2026-12-20']);
    await b.local.insertWeek('2026-12-20');
    await sync(b, a);
    expect((await expectSame(a, b)).weeks.map(week => week.ended_on)).toEqual([null, '2026-12-20']);
  });

  test.each([[['a', 'b', 'a']], [['b', 'a', 'b']]])('duas semanas abertas: fica a mais recente (%s)', async order => {
    const devices = { a: openDevice(), b: openDevice() };
    await devices.a.local.insertWeek('2026-12-19');
    await devices.b.local.insertWeek('2026-12-21');
    for (const name of order) await sync(devices[name]);
    expect((await expectSame(devices.a, devices.b)).weeks).toEqual([
      { started_on: '2026-12-21', ended_on: null }, { started_on: '2026-12-19', ended_on: '2026-12-21' },
    ]);
  });
});

describe('interrupções', () => {
  test('edição e exclusão durante o envio continuam pendentes e sobem na mesma chamada', async () => {
    const a = openDevice();
    const one = await remind(a, { name: 'R1' });
    const two = await remind(a, { name: 'R2' });
    await a.local.markDose(one.id, 'taken', NOW);
    server.after = async ({ method }) => {
      if (method !== 'POST') return;
      server.after = null;
      await a.local.saveReminder({ id: one.id, hour: 10 });
      await a.local.deleteReminder(two.id);
      await a.local.markDose(one.id, null, NOW);
    };
    await sync(a);
    expect(server.liveItems('reminder').map(item => item.data)).toEqual([{ name: 'R1', hour: 10, minute: 0, enabled: true }]);
    expect([server.liveItems('dose'), await a.local.getPendingCount()]).toEqual([[], 0]);
  });

  test('dose desmarcada e lembrete excluído depois de um envio sem resposta não reaparecem', async () => {
    const a = openDevice();
    const one = await remind(a, { name: 'R1' });
    const two = await remind(a, { name: 'R2' });
    await a.local.markDose(one.id, 'taken', NOW);
    server.after = ({ method }) => { if (method === 'POST') { server.after = null; throw new TypeError('Network request failed'); } };
    expect((await a.sync.fullSync()).status).toBe('offline');
    expect(server.liveItems('dose')).toHaveLength(1);
    await a.local.markDose(one.id, null, NOW);
    await a.local.deleteReminder(two.id);
    const again = openDevice(a.database);
    await sync(again);
    expect(await view(again)).toMatchObject({ doses: [{ name: 'R1', takenAt: null }], taken: 0 });
    expect(server.liveItems('dose')).toEqual([]);
    expect(server.liveItems('reminder')).toHaveLength(1);
  });

  test('erro ao gravar uma página desfaz a página e o cursor; mais de uma página chega inteira', async () => {
    const key = '33333333-3333-4333-8333-333333333333';
    const start = Date.parse('2024-01-01T12:00:00Z');
    server.setItem('reminder', key, { name: 'Losartana', hour: 8, minute: 0, enabled: true });
    for (let i = 0; i < 700; i++) {
      const at = new Date(start + i * 86_400_000).toISOString();
      server.setItem('dose', `${key}|${at.slice(0, 10)}`, { name: 'Losartana', taken_at: at });
    }
    const a = openDevice();
    await a.local.getReminders();
    const run = a.adapter.runAsync;
    a.adapter.runAsync = async (sql, params) => {
      if (params?.[0] === 'items_cursor') throw new Error('disk full');
      return run(sql, params);
    };
    expect((await a.sync.fullSync()).status).toBe('error');
    expect(await a.local.getReminders()).toEqual([]);
    a.adapter.runAsync = run;
    await sync(a);
    expect([await a.local.getDosesTaken(), (await a.local.getReminders()).length, server.count('POST', '/api/items')]).toEqual([700, 1, 0]);
  });

  test('um item recusado não trava os outros e continua pendente', async () => {
    const a = openDevice();
    await remind(a, { name: 'RECUSAR' });
    await remind(a, { name: 'Aceito' });
    expect(await a.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 1 });
    expect(server.liveItems('reminder').map(item => item.data.name)).toEqual(['Aceito']);
    expect(await a.local.getPendingCount()).toBe(1);
  });

  test('item malformado do servidor não vira lembrete; tipo desconhecido é ignorado', async () => {
    const a = openDevice();
    server.setItem('novidade', 'x', { valor: 1 });
    await sync(a);
    server.setItem('reminder', '33333333-3333-4333-8333-333333333333', { name: 'Losartana', hour: 99, minute: 0, enabled: true });
    expect((await a.sync.fullSync()).status).toBe('error');
    expect(await a.local.getReminders()).toEqual([]);
  });
});

describe('servidor', () => {
  test('sem /api/items: medições sincronizam sem erro, e os itens sobem quando ele for atualizado', async () => {
    server.hasItems = false;
    const a = openDevice();
    await a.local.saveReading({ systolic: 120, diastolic: 80 });
    await remind(a);
    expect(await a.sync.fullSync()).toMatchObject({ status: 'ok', message: null });
    expect([server.live().length, await a.local.getPendingCount()]).toEqual([1, 1]);
    server.hasItems = true;
    await sync(a);
    expect([server.liveItems('reminder').length, await a.local.getPendingCount()]).toEqual([1, 0]);
  });

  test('restaurado de um backup recebe de volta o que perdeu e não reverte o que é mais novo', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a);
    await a.local.setProfileName('Ana');
    await sync(a, b);
    const backup = server.snapshot();
    await later();
    await a.local.saveReminder({ id, hour: 10 });
    await a.local.markDose(id, 'taken', NOW);
    await a.local.setProfileName('');
    await sync(a, b);
    const before = await expectSame(a, b);
    server.restore(backup);
    await sync(b, a, b);
    expect(await expectSame(a, b)).toEqual(before);
    expect(server.liveItems('reminder')[0].data.hour).toBe(10);
  });

  test('restaurar uma cópia traz de volta o que foi excluído depois dela, também no servidor', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a);
    await a.local.markDose(id, 'taken', NOW);
    await sync(a);
    const copy = await a.local.exportData();
    await later();
    await a.local.deleteReminder(id);
    await sync(a);
    expect(server.liveItems('reminder')).toHaveLength(0);
    await b.local.importData(copy);
    await sync(b, b, a);
    expect([server.liveItems('reminder').length, server.liveItems('plan').length, server.liveItems('dose').length]).toEqual([1, 1, 1]);
    await expectSame(a, b);
  });

  test('medição restaurada enquanto a exclusão dela está sendo enviada não se perde', async () => {
    const a = openDevice();
    const { id } = await a.local.saveReading({ systolic: 120, diastolic: 80 });
    await sync(a);
    const copy = await a.local.exportData();
    await a.local.deleteReading(id);
    server.before = async ({ method }) => {
      if (method !== 'POST') return;
      server.before = null;
      await a.local.importData(copy);
    };
    await sync(a, a);
    expect([(await a.local.exportData()).readings.length, server.live().length, await a.local.getPendingCount()]).toEqual([1, 1, 0]);
  });

  test('banco trocado, inclusive entre baixar e enviar: reenvia tudo uma vez', async () => {
    const a = openDevice();
    await a.local.saveReading({ systolic: 120, diastolic: 80 });
    const { id } = await remind(a);
    await sync(a);
    await a.local.markDose(id, 'taken', NOW);
    server.before = ({ method }) => {
      if (method !== 'POST') return;
      server.before = null;
      server.restore({ rows: [], items: new Map(), revision: 0, nextId: 1, databaseId: 'novo' });
    };
    await sync(a);
    expect([server.live().length, server.liveItems('reminder').length, server.liveItems('dose').length]).toEqual([1, 1, 1]);
    expect(await a.local.getPendingCount()).toBe(0);
  });

  test('o cursor das medições não pula nem relê por causa das revisões dos itens', async () => {
    const [a, b] = [openDevice(), openDevice()];
    for (let i = 0; i < 3; i++) {
      await a.local.saveReading({ systolic: 120 + i, diastolic: 80 });
      await remind(a, { hour: 8 + i });
      await sync(a, b);
    }
    expect([(await b.local.getAllReadings()).length, (await b.local.getReminders()).length]).toEqual([3, 3]);
    server.requests = [];
    await sync(b);
    expect(server.count('POST') + server.count('POST', '/api/items')).toBe(0);
  });
});

test('5 mil doses: contar o que falta e sincronizar em tempo aceitável', async () => {
  const a = openDevice();
  const { id } = await remind(a);
  const { key } = a.database.prepare('SELECT key FROM medication_reminders WHERE id = ?').get(id);
  const insert = a.database.prepare('INSERT INTO medication_doses VALUES (?, ?, ?, ?)');
  for (let i = 0; i < 5000; i++) {
    const at = new Date(Date.parse('2010-01-01T12:00:00Z') + i * 86_400_000).toISOString();
    insert.run(key, at.slice(0, 10), at, 'Losartana');
  }
  const time = async task => { const start = performance.now(); await task(); return performance.now() - start; };
  const upload = await time(() => sync(a));
  const count = await time(() => a.local.getPendingCount());
  const b = openDevice();
  const download = await time(() => sync(b));
  console.log(`5 mil doses: enviar ${upload.toFixed(0)} ms, contar pendências ${count.toFixed(0)} ms, baixar ${download.toFixed(0)} ms`);
  expect(await b.local.getDosesTaken()).toBe(5000);
  expect([upload < 15_000, count < 200, download < 5000]).toEqual([true, true, true]);
}, 40_000);

describe('planos, pulos e dados da pessoa', () => {
  const plan = { dose: '1 comprimido', weekdays: 42, endsOn: '2027-01-10', alarm: false, stock: 30, units: 2 };
  const [KEY] = ['33333333-3333-4333-8333-333333333333'];

  const DROP_V5 = 'DROP TABLE reminder_cycles; DROP TABLE as_needed; DROP TABLE intakes;';
  /** Um banco como o app 2.1.1 deixa: já sincronizado, com o cursor à frente dos tipos que ele pulou. */
  function version2(database) {
    database.exec(`DROP TABLE reminder_plans; DROP TABLE medication_skips; DROP TABLE about; ${DROP_V5}
      DELETE FROM item_base WHERE kind IN ('plan', 'skip', 'about'); PRAGMA user_version = 2`);
    return database;
  }

  test('migração 2 para 3: nada se perde, o lembrete antigo ganha o padrão, e o que o app antigo pulou é baixado', async () => {
    const old = openDevice();
    const { id, key } = await remind(old);
    await old.local.markDose(id, 'taken', NOW);
    await old.local.setProfileName('Ana');
    await sync(old);
    server.setItem('about', 'about', { birth_date: '1990-01-02', purpose: null, pregnant: null });
    server.setItem('skip', `${key}|2026-12-21`, { name: 'Losartana', reason: 'Enjoo', skipped_at: '2026-12-21T12:00:00.000Z' });
    server.items.delete(`plan:${key}`);
    old.database.exec(`UPDATE meta SET value = '${server.revision}' WHERE key = 'items_cursor'`);
    const device = openDevice(version2(old.database));
    expect(await device.local.getReminders()).toEqual([{
      id, key, name: 'Losartana', hour: 8, minute: 0, enabled: true,
      plan: { dose: null, weekdays: 127, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1, everyDays: null, cycleStart: null },
    }]);
    expect([await device.local.getDosesTaken(), await device.local.getProfileName(), await device.local.getPendingCount()]).toEqual([1, 'Ana', 0]);
    server.requests = [];
    await sync(device);
    expect(await device.local.getAbout()).toEqual({ birthDate: '1990-01-02', purpose: null, pregnant: null, sex: null });
    expect((await device.local.getDoseMarks()).map(({ status, reason }) => [status, reason])).toEqual([['skipped', 'Enjoo'], ['taken', null]]);
    expect(server.count('POST', '/api/items')).toBe(0);
    // Mexer só na hora não inventa um plano; mexer no plano cria.
    await device.local.saveReminder({ id, hour: 9 });
    await sync(device);
    expect(server.liveItems('plan')).toEqual([]);
    await device.local.saveReminder({ id, plan: { dose: 'meio' } });
    await sync(device);
    expect(server.liveItems('plan').map(item => item.data)).toEqual([
      { dose: 'meio', weekdays: 127, since: null, ends_on: null, alarm: true, stock: null, stock_at: null, units: 1 }]);
  });

  test('chegam ao outro aparelho, mudam e somem; a dose desconta o estoque nos dois', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id, key, plan: saved } = await a.local.saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true, plan }, new Date(2026, 11, 1, 7));
    await a.local.markDose(id, 'skipped', new Date(2026, 11, 21, 9), 'Enjoo');
    await a.local.setAbout({ birthDate: '1990-01-02', purpose: 'medication', pregnant: true });
    await sync(a, b);
    expect(await expectSame(a, b)).toMatchObject({
      reminders: [{ plan: { ...plan, since: '2026-12-01', stockAt: saved.stockAt } }], marks: [{ status: 'skipped', reason: 'Enjoo' }], about: { pregnant: true },
    });
    expect(Object.keys(server.liveItems('plan')[0].data)).toEqual(['dose', 'weekdays', 'since', 'ends_on', 'alarm', 'stock', 'stock_at', 'units']);
    const [onB] = await b.local.getReminders();
    await b.local.markDose(onB.id, 'taken', new Date(2026, 11, 21, 10));
    await sync(b, a);
    expect(await a.local.getDoseMarks()).toEqual([expect.objectContaining({ reminderKey: key, status: 'taken' })]);
    expect((await a.local.getDoses(new Date(2026, 11, 21, 12)))[0].left).toBe(28);
    expect(server.liveItems('skip')).toEqual([]);
    await b.local.deleteReminder(onB.id);
    await sync(b, a);
    expect([server.liveItems('reminder'), server.liveItems('plan'), (await expectSame(a, b)).marks.length]).toEqual([[], [], 1]);
  });

  test('o sexo sincroniza sozinho, e o app novo baixa o que o anterior pulou', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await a.local.setAbout({ sex: 'male' });
    await sync(a, b);
    expect((await expectSame(a, b)).about).toEqual({ birthDate: null, purpose: null, pregnant: null, sex: 'male' });
    expect([server.liveItems('about'), server.liveItems('sex').map(item => item.data)]).toEqual([[], [{ sex: 'male' }]]);
    b.database.exec("DELETE FROM meta WHERE key = 'sex'; DELETE FROM item_base WHERE kind = 'sex'; " + `${DROP_V5} PRAGMA user_version = 3`);
    const updated = openDevice(b.database);
    await sync(updated);
    expect((await updated.local.getAbout()).sex).toBe('male');
  });

  test('tomada em um aparelho e pulada no outro: vale a tomada nos dois', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a);
    await sync(a, b);
    await a.local.markDose(id, 'taken', NOW);
    await b.local.markDose((await b.local.getReminders())[0].id, 'skipped', NOW, 'Acabou');
    await sync(a, b, a);
    expect((await expectSame(a, b)).marks).toEqual([expect.objectContaining({ status: 'taken' })]);
    await a.local.markDose(id, null, NOW);
    await sync(a, b);
    expect((await expectSame(a, b)).marks).toEqual([]);
  });

  test('lembrete editado aqui e excluído lá volta com o plano; excluído por um app antigo leva o plano', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id, key } = await remind(a, { plan });
    await sync(a, b);
    await a.local.deleteReminder(id);
    await b.local.saveReminder({ id: (await b.local.getReminders())[0].id, hour: 10 });
    await sync(a, b, a);
    expect((await expectSame(a, b)).reminders).toEqual([expect.objectContaining({ hour: 10, plan: expect.objectContaining({ weekdays: 42 }) })]);
    server.setItem('reminder', key, null);
    await sync(a, b);
    expect([(await expectSame(a, b)).reminders, server.liveItems('plan')]).toEqual([[], []]);
  });

  test('unir repetidos leva plano e pulos, e não cala dia nem alarme', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await remind(a, { plan: { weekdays: 0b0111110, alarm: false, endsOn: '2027-01-10' } });
    const onB = await remind(b, { name: 'losartana', plan: { dose: 'meio', weekdays: 0b1000010, stock: 12 } });
    await b.local.markDose(onB.id, 'skipped', new Date(2026, 11, 21, 9), 'Enjoo');
    await sync(a, b, a);
    const { reminders, marks } = await expectSame(a, b);
    expect(reminders).toEqual([expect.objectContaining({
      name: 'Losartana', plan: expect.objectContaining({ dose: 'meio', weekdays: 0b1111110, alarm: true, endsOn: null, stock: 12 }),
    })]);
    expect(marks).toEqual([expect.objectContaining({ status: 'skipped', reason: 'Enjoo', reminderKey: reminders[0].key })]);
    expect([server.liveItems('reminder').length, server.liveItems('plan').length, server.liveItems('skip').length]).toEqual([1, 1, 1]);
  });

  test('mesma hora com dose diferente, ou em dias que não se cruzam, não é repetição', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await remind(a, { name: 'Varfarina', plan: { dose: '1 comprimido', weekdays: 0b0101010 } });
    await remind(b, { name: 'Varfarina', plan: { dose: 'meio', weekdays: 0b0101010 } });
    await remind(b, { name: 'Varfarina', plan: { dose: '1 comprimido', weekdays: 0b1010101 } });
    await sync(a, b, a);
    expect((await expectSame(a, b)).reminders).toHaveLength(3);
  });

  test('servidor antigo recusa só os tipos novos, sem erro, e eles sobem quando ele for atualizado', async () => {
    server.knowsPlans = false;
    const a = openDevice();
    const { id } = await remind(a, { plan });
    await a.local.markDose(id, 'skipped', NOW);
    await a.local.setAbout({ pregnant: false });
    await a.local.setProfileName('Ana');
    expect(await a.sync.fullSync()).toMatchObject({ status: 'ok', message: null, rejected: 0 });
    expect([server.liveItems('reminder').length, server.liveItems('profile').length]).toEqual([1, 1]);
    server.knowsPlans = true;
    await sync(a);
    expect([server.liveItems('plan').length, server.liveItems('skip').length, server.liveItems('about').length, await a.local.getPendingCount()]).toEqual([1, 1, 1, 0]);
  });

  test.each([
    ['plan', KEY, { dose: null, weekdays: 0, since: null, ends_on: null, alarm: true, stock: null, stock_at: null, units: 1 }],
    ['plan', KEY, { dose: null, weekdays: 1, since: null, ends_on: null, alarm: true, stock: 3, stock_at: null, units: 1 }],
    ['skip', `${KEY}|2026-02-30`, { name: 'X', reason: null, skipped_at: '2026-12-21T12:00:00.000Z' }],
    ['sex', 'sex', { sex: 'outro' }],
    ['cycle', KEY, { every_days: 1, start: '2026-12-21' }],
    ['cycle', KEY, { every_days: 3, start: '2026-02-30' }],
    ['as_needed', KEY, { name: 'X', dose: null, min_hours: 0 }],
    ['intake', KEY, { medication_key: 'x', name: 'X', dose: null, taken_at: '2026-12-21T12:00:00.000Z' }],
    ['about', 'about', { birth_date: 'ontem', purpose: null, pregnant: null }],
  ])('%s malformado do servidor não entra', async (kind, key, data) => {
    const a = openDevice();
    server.setItem(kind, key, data);
    expect((await a.sync.fullSync()).status).toBe('error');
    expect([await a.local.getDoseMarks(), await a.local.getAbout()]).toEqual([[], { birthDate: null, purpose: null, pregnant: null, sex: null }]);
  });
});

describe('ciclos e remédios sem horário', () => {
  const cycle = { everyDays: 3, cycleStart: '2026-12-22' };
  const cyclesOn = async device => (await device.local.getReminders()).map(({ plan }) => [plan.everyDays, plan.cycleStart, plan.weekdays]);

  test('migração 4 para 5: nada muda para a pessoa, e o que o app anterior pulou é baixado', async () => {
    const old = openDevice();
    const { id, key } = await remind(old, { plan: { dose: 'meio', stock: 10, units: 2 } });
    await remind(old, { name: 'Metformina', plan: { weekdays: 42, endsOn: '2027-01-10' } });
    await old.local.markDose(id, 'taken', new Date());
    await old.local.setProfileName('Ana');
    await sync(old);
    const before = await view(old);
    server.setItem('cycle', key, { every_days: 3, start: '2026-12-22' });
    server.setItem('as_needed', '33333333-3333-4333-8333-333333333333', { name: 'Dipirona', dose: null, min_hours: 6 });
    old.database.exec(`DROP TABLE reminder_cycles; DROP TABLE as_needed; DROP TABLE intakes; PRAGMA user_version = 4;
      UPDATE meta SET value = '${server.revision}' WHERE key = 'items_cursor'`);
    const device = openDevice(old.database);
    expect(await view(device)).toEqual(before);
    expect(await device.local.getPendingCount()).toBe(0);
    server.requests = [];
    await sync(device);
    expect(await cyclesOn(device)).toEqual([[3, '2026-12-22', 127], [null, null, 42]]);
    expect((await device.local.getAsNeeded()).map(({ name, minHours }) => [name, minHours])).toEqual([['Dipirona', 6]]);
    expect(server.count('POST', '/api/items')).toBe(0);
  });

  test('o ciclo chega ao outro aparelho, muda, sai sozinho e sai com o lembrete', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a, { plan: cycle });
    expect(await a.local.getPendingCount()).toBe(1); // Lembrete, plano e ciclo são uma alteração só.
    await sync(a, b);
    await expectSame(a, b);
    expect(server.liveItems('cycle').map(item => item.data)).toEqual([{ every_days: 3, start: '2026-12-22' }]);
    expect(Object.keys(server.liveItems('plan')[0].data)).toEqual(['dose', 'weekdays', 'since', 'ends_on', 'alarm', 'stock', 'stock_at', 'units']);
    const onB = (await b.local.getReminders())[0].id;
    await b.local.saveReminder({ id: onB, plan: { everyDays: 5 } });
    await sync(b, a);
    expect(await cyclesOn(a)).toEqual([[5, '2026-12-22', 127]]);
    await a.local.saveReminder({ id, plan: { everyDays: null, cycleStart: null, weekdays: 62 } });
    await sync(a, b);
    await expectSame(a, b);
    expect([await cyclesOn(b), server.liveItems('cycle')]).toEqual([[[null, null, 62]], []]);
    await a.local.saveReminder({ id, plan: cycle });
    await sync(a, b);
    await b.local.deleteReminder(onB);
    await sync(b, a);
    expect([(await expectSame(a, b)).reminders, server.liveItems('plan'), server.liveItems('cycle')]).toEqual([[], [], []]);
  });

  test('editado aqui e excluído lá volta com o ciclo; tirar o ciclo lá vale mesmo com o lembrete editado aqui', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id, key } = await remind(a, { plan: cycle });
    await sync(a, b);
    const onB = (await b.local.getReminders())[0].id;
    await a.local.deleteReminder(id);
    await b.local.saveReminder({ id: onB, hour: 10 });
    await sync(a, b, a);
    await expectSame(a, b);
    expect(await cyclesOn(a)).toEqual([[3, '2026-12-22', 127]]);
    await a.local.saveReminder({ id: (await a.local.getReminders())[0].id, plan: { everyDays: null, cycleStart: null } });
    await b.local.saveReminder({ id: onB, hour: 11 });
    await sync(a, b, a);
    expect((await expectSame(a, b)).reminders).toMatchObject([{ hour: 11, plan: { everyDays: null } }]);
    // Excluído por um app que não conhece ciclos: o ciclo não fica sozinho.
    await b.local.saveReminder({ id: onB, plan: cycle });
    await sync(b, a);
    server.setItem('reminder', key, null);
    await sync(a, b);
    expect([(await expectSame(a, b)).reminders, server.liveItems('cycle')]).toEqual([[], []]);
  });

  test('o ciclo excluído que chega em outra página ainda volta com o lembrete', async () => {
    const a = openDevice();
    const { id, key } = await remind(a, { plan: cycle });
    await sync(a);
    await a.local.saveReminder({ id, hour: 10 });
    const page = (row, hasMore) => a.local.applyRemoteItemsPage({ rows: [row], next: row.revision, hasMore });
    await page(server.setItem('reminder', key, null), true);
    await page(server.setItem('plan', key, null), true);
    await page(server.setItem('cycle', key, null), false);
    expect(await cyclesOn(a)).toEqual([[3, '2026-12-22', 127]]);
    await sync(a);
    expect([server.liveItems('reminder').length, server.liveItems('plan').length, server.liveItems('cycle').length]).toEqual([1, 1, 1]);
  });

  test('repetidos: junta com o mesmo ciclo, levando-o, e não junta ciclos diferentes', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await remind(a, { plan: cycle });
    await remind(b, { plan: cycle });
    await sync(a, b, a);
    await expectSame(a, b);
    expect([await cyclesOn(b), server.liveItems('cycle').length]).toEqual([[[3, '2026-12-22', 127]], 1]);
    const [c, d, e] = [openDevice(), openDevice(), openDevice()];
    await remind(c, { hour: 9, plan: cycle });
    await remind(d, { hour: 9, plan: { ...cycle, everyDays: 2 } });
    await remind(e, { hour: 9 });
    await sync(c, d, e, c, d);
    expect((await expectSame(c, d, e)).reminders.filter(({ hour }) => hour === 9)).toHaveLength(3);
  });

  test('servidor anterior recusa só os tipos novos, sem parecer erro, e eles sobem depois', async () => {
    server.knowsCycles = false;
    const a = openDevice();
    await remind(a, { plan: cycle });
    await a.local.saveAsNeeded({ name: 'Dipirona', dose: null, minHours: null });
    await a.local.addIntake((await a.local.getAsNeeded())[0].key, NOW, NOW);
    expect(await a.sync.fullSync()).toMatchObject({ status: 'ok', message: null, rejected: 0 });
    expect([server.liveItems('reminder').length, server.liveItems('plan').length, server.liveItems('cycle').length]).toEqual([1, 1, 0]);
    // O plano que volta do servidor não apaga o ciclo daqui.
    await sync(a);
    expect(await cyclesOn(a)).toEqual([[3, '2026-12-22', 127]]);
    server.knowsCycles = true;
    const b = openDevice();
    await sync(a, b);
    expect(await expectSame(a, b)).toMatchObject({ asNeeded: [{ name: 'Dipirona' }], intakes: [{ name: 'Dipirona' }] });
    expect(await cyclesOn(b)).toEqual([[3, '2026-12-22', 127]]);
  });

  test('se necessário: a tomada chega ao outro aparelho, guarda o nome da época e fica depois de excluir o remédio', async () => {
    const [a, b] = [openDevice(), openDevice()];
    await a.local.saveAsNeeded({ name: ' Dipirona  gotas ', dose: '20 gotas', minHours: 6 });
    const [{ key }] = await a.local.getAsNeeded();
    await a.local.addIntake(key, new Date(NOW.getTime() - 3_600_000), NOW);
    await a.local.addIntake(key, NOW, NOW);
    await sync(a, b);
    await expectSame(a, b);
    await b.local.saveAsNeeded({ key, name: 'Dipirona', dose: null, minHours: null });
    await b.local.deleteIntake((await b.local.getIntakes())[0].key);
    await sync(b, a);
    expect(await expectSame(a, b)).toMatchObject({
      asNeeded: [{ key, name: 'Dipirona', dose: null, minHours: null }], intakes: [{ medicationKey: key, name: 'Dipirona gotas', dose: '20 gotas' }], doses: [], taken: 0, marks: [],
    });
    await a.local.deleteAsNeeded(key);
    await sync(a, b);
    expect(await expectSame(a, b)).toMatchObject({ asNeeded: [], intakes: [{ name: 'Dipirona gotas' }] });
    await expect(a.local.addIntake(key, NOW, NOW)).rejects.toThrow('Remédio não encontrado.');
  });

  test('cópia: leva ciclos e tomadas, e não devolve o ciclo a um lembrete que a pessoa mudou', async () => {
    const [a, b] = [openDevice(), openDevice()];
    const { id } = await remind(a, { plan: cycle });
    await a.local.saveAsNeeded({ name: 'Dipirona', dose: null, minHours: null });
    await a.local.addIntake((await a.local.getAsNeeded())[0].key, NOW, NOW);
    const copy = await a.local.exportData();
    const { isValidItem } = require('../api');
    expect(copy.items.every(({ kind, key, data }) => isValidItem(kind, key, data))).toBe(true);
    expect(await b.local.importData(copy)).toEqual({ readings: 0, items: 5 });
    expect(await cyclesOn(b)).toEqual([[3, '2026-12-22', 127]]);
    await a.local.saveReminder({ id, plan: { everyDays: null, cycleStart: null } });
    expect(await a.local.importData(copy)).toEqual({ readings: 0, items: 0 });
    expect(await cyclesOn(a)).toEqual([[null, null, 127]]);
  });
});
