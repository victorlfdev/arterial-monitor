const { openDevice } = require('../../services/__tests__/support/device');
const { FakeServer, serve } = require('../../services/__tests__/support/fake-server');

const originalFetch = global.fetch;
const originalSetTimeout = global.setTimeout;
// O timer da virada do dia não pode segurar o processo do Jest aberto.
beforeAll(() => {
  global.setTimeout = (...args) => {
    const timer = originalSetTimeout(...args);
    timer.unref?.();
    return timer;
  };
});
afterAll(() => { global.setTimeout = originalSetTimeout; });

let testNumber = 0;
let url;
let server;
let notifications;
let appState;

function openApp(previous) {
  const device = openDevice(undefined, { previous, url });
  jest.doMock('../../services/notifications', () => notifications);
  const { AppState } = require('react-native');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { appState = listener; return { remove() {} }; });
  device.store = require('../useAppStore').default;
  device.state = () => device.store.getState();
  return device;
}
const settled = device => waitFor(() => !['idle', 'syncing'].includes(device.state().syncStatus));
async function waitFor(condition) {
  for (let i = 0; i < 500; i++) {
    if (condition()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error('condição não atingida');
}

beforeEach(() => {
  server = new FakeServer();
  // Endereço único: um sync em segundo plano de um teste não alcança o servidor do seguinte.
  url = `http://servidor-${++testNumber}`;
  serve({ [url]: server });
  notifications = {
    configureNotifications: jest.fn(async () => {}), requirePermission: jest.fn(async () => {}),
    updateAlerts: jest.fn(async () => {}), cancelAlerts: jest.fn(async () => {}), watchAlarm: jest.fn(),
  };
});
afterEach(() => { global.fetch = originalFetch; jest.useRealTimers(); });

test('gravar atualiza a tela na hora e sobe sozinho', async () => {
  const app = openApp();
  await app.state().init();
  await settled(app);
  const id = await app.state().addReading({ systolic: 120, diastolic: 80 });
  expect(app.state().readings).toEqual([expect.objectContaining({ id, systolic: 120, client_id: expect.any(String), medication_used: null })]);
  expect(app.state().pendingCount).toBe(1);
  await waitFor(() => server.rows.length === 1 && app.state().pendingCount === 0);
  await app.state().updateReading(id, { systolic: 125, diastolic: 80 });
  await waitFor(() => server.rows[0].systolic === 125);
  await app.state().deleteReading(id);
  expect(app.state().readings).toEqual([]);
  await waitFor(() => server.live().length === 0);
});

test('mantém a ordem por data ao gravar uma medição antiga', async () => {
  const app = openApp();
  await app.state().init();
  await app.state().addReading({ systolic: 120, diastolic: 80 });
  await app.state().addReading({ systolic: 130, diastolic: 80, created_at: '2025-01-01T10:00:00Z' });
  expect(app.state().readings.map(reading => reading.systolic)).toEqual([120, 130]);
});

test('offline mostra tudo, inclusive remédios, e lastSync sobrevive a reabrir', async () => {
  let app = openApp();
  await app.state().addReading({ systolic: 120, diastolic: 80 });
  await app.state().addMedication('Captopril');
  await app.state().setName(' Maria ');
  await app.state().togglePauseToday();
  await app.state().fetchReadings();
  const { lastSync } = app.state();
  expect(lastSync).toEqual(expect.any(String));
  serve({});
  app = openApp(app);
  await app.state().init();
  await settled(app);
  expect(app.state()).toMatchObject({ syncStatus: 'offline', lastSync, profile: { name: 'Maria' }, loading: false, loadError: null });
  expect(app.state().readings).toHaveLength(1);
  expect(app.state().medications).toEqual(expect.arrayContaining(['Captopril', 'Losartana']));
  expect(app.state().streakPauses).toHaveLength(1);
});

test('voltar ao primeiro plano sincroniza', async () => {
  const app = openApp();
  await app.state().init();
  await settled(app);
  server.insert({ systolic: 150, diastolic: 90 });
  appState('background');
  appState('active');
  await waitFor(() => app.state().readings.length === 1);
});

test('servidor antigo: erro claro e dados intactos', async () => {
  server.hasSync = false;
  const app = openApp();
  await app.state().addReading({ systolic: 120, diastolic: 80 });
  await app.state().fetchReadings();
  expect(app.state()).toMatchObject({ syncStatus: 'error', syncError: expect.stringContaining('precisa ser atualizado'), pendingCount: 1 });
  expect(app.state().readings).toHaveLength(1);
});

test('falha ao gravar rejeita em português e não aparece na lista', async () => {
  const app = openApp();
  await app.state().init();
  const run = app.adapter.runAsync;
  app.adapter.runAsync = async () => { throw new Error('disk full'); };
  await expect(app.state().addReading({ systolic: 120, diastolic: 80 })).rejects.toThrow('Não foi possível salvar a medição');
  expect(app.state().readings).toEqual([]);
  app.adapter.runAsync = run;
  await expect(app.state().addReading({ systolic: 20, diastolic: 80 })).rejects.toThrow('sistólica deve ser maior');
});

test('banco ilegível vira loadError, e tentar de novo recupera', async () => {
  const app = openApp();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  app.failOpen = () => true;
  await app.state().init();
  expect(app.state().loadError).toContain('Elas não foram apagadas');
  expect(server.requests).toEqual([]);
  app.failOpen = null;
  await app.state().fetchReadings();
  expect(app.state().loadError).toBeNull();
  log.mockRestore();
});

test('na virada do dia a sequência, as doses e o dia são refeitos sem medição nova', async () => {
  const { readingStreaks } = require('../../lib/readingStats');
  jest.useFakeTimers({ now: new Date(2026, 9, 28, 23, 50), doNotFake: ['setImmediate', 'performance'] });
  const app = openApp();
  await app.state().init();
  await app.state().addReading({ systolic: 120, diastolic: 80, created_at: new Date(2026, 9, 27, 9).toISOString() });
  await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
  await app.state().markDose(app.state().reminders[0].id, 'taken');
  const before = app.state();
  expect(before).toMatchObject({ today: '2026-10-28', dosesTaken: 1, doses: [{ takenAt: expect.any(String) }] });
  expect(readingStreaks(before.readings).current).toBe(1);
  jest.advanceTimersByTime(11 * 60_000);
  await waitFor(() => app.state().today === '2026-10-29');
  // Até as 4h ainda vale a dose do dia anterior.
  expect(app.state().doses[0].takenAt).toEqual(expect.any(String));
  expect(app.state().today).toBe('2026-10-29');
  expect(app.state().readings).not.toBe(before.readings);
  jest.advanceTimersByTime(4 * 3_600_000);
  await waitFor(() => app.state().doses[0].takenAt === null);
  expect(readingStreaks(app.state().readings).current).toBe(0);
});

test('lembrete que não pôde ser agendado não fica salvo, nem perde o anterior', async () => {
  const app = openApp();
  await app.state().init();
  notifications.updateAlerts.mockRejectedValueOnce(new Error('denied'));
  await expect(app.state().saveReminder({ name: 'X', hour: 8, minute: 0, enabled: true })).rejects.toThrow('Não foi possível salvar o lembrete');
  expect(await app.local.getReminders()).toEqual([]);
  await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
  const [saved] = app.state().reminders;
  notifications.updateAlerts.mockRejectedValueOnce(new Error('denied'));
  await expect(app.state().saveReminder({ ...saved, hour: 9 })).rejects.toThrow();
  expect(await app.local.getReminders()).toEqual([saved]);
  await app.state().deleteReminder(saved.id);
  expect(app.state().doses).toEqual([]);
});

test('semana guiada: uma por vez, e encerrar libera outra', async () => {
  const app = openApp();
  await app.state().init();
  await app.state().startWeek();
  expect(app.state()).toMatchObject({ week: { ended_on: null }, weeksCompleted: 0 });
  await expect(app.state().startWeek()).rejects.toThrow('Já existe uma semana');
  await app.state().endWeek();
  expect(app.state().week).toBeNull();
  await app.state().startWeek();
  expect(app.state().week).not.toBeNull();
});

test('Retry-After agenda a nova tentativa sozinho', async () => {
  const app = openApp();
  server.before = () => ({ status: 429, body: {}, headers: { 'Retry-After': '1' } });
  await app.state().fetchReadings();
  expect(app.state()).toMatchObject({ syncStatus: 'error', syncError: expect.stringContaining('ocupado') });
  server.before = null;
  await new Promise(resolve => setTimeout(resolve, 1700));
  await waitFor(() => app.state().syncStatus === 'ok');
});

describe('primeira abertura', () => {
  const guest = previous => {
    const device = openDevice(undefined, { previous, url, guest: true });
    jest.doMock('../../services/notifications', () => notifications);
    jest.spyOn(require('react-native').AppState, 'addEventListener').mockReturnValue({ remove() {} });
    device.store = require('../useAppStore').default;
    device.state = () => device.store.getState();
    return device;
  };

  test('aparece em aparelho novo, não some enquanto a pessoa a preenche, e termina uma vez', async () => {
    let app = guest();
    expect(app.state().onboarded).toBeNull();
    await app.state().init();
    expect(app.state().onboarded).toBe(false);
    await app.state().setAbout({ birthDate: '1990-01-02', purpose: 'pressure' });
    await app.state().setAbout({ pregnant: false });
    await app.state().setName('Ana');
    expect(app.state()).toMatchObject({ onboarded: false, about: { birthDate: '1990-01-02', purpose: 'pressure', pregnant: false } });
    await expect(app.state().setAbout({ birthDate: '2999-01-01' })).rejects.toThrow('Data de nascimento inválida');
    await app.state().finishOnboarding();
    app = guest(app);
    await app.state().init();
    expect(app.state()).toMatchObject({ onboarded: true, about: { purpose: 'pressure' } });
  });

  test('quem já usava o app não a vê', async () => {
    const withReading = guest();
    await withReading.local.saveReading({ systolic: 120, diastolic: 80 });
    await withReading.state().init();
    expect(withReading.state().onboarded).toBe(true);
    const withAccount = openApp();
    await withAccount.state().init();
    expect(withAccount.state().onboarded).toBe(true);
  });
});

test('cada mudança que decide o que toca atualiza os avisos', async () => {
  const app = openApp();
  await app.state().init();
  await settled(app);
  await waitFor(() => notifications.updateAlerts.mock.calls.length >= 2);
  const updates = async task => {
    notifications.updateAlerts.mockClear();
    await task();
    await waitFor(() => notifications.updateAlerts.mock.calls.length > 0);
  };
  await updates(() => app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: { dose: 'meio' } }));
  const [{ id }] = app.state().reminders;
  await updates(() => app.state().markDose(id, 'skipped', 'Enjoo'));
  expect(app.state().doses[0]).toMatchObject({ skipReason: 'Enjoo', takenAt: null, left: null });
  expect(await app.state().loadDoseMarks()).toEqual([expect.objectContaining({ status: 'skipped', reason: 'Enjoo' })]);
  await updates(() => app.state().addReading({ systolic: 120, diastolic: 80 }));
  await updates(() => app.state().deleteReminder(id));
});

test('cópia: leva tudo a outro aparelho, sem repetir nem sobrescrever, e sobe', async () => {
  const a = openApp();
  await a.state().addReading({ systolic: 120, diastolic: 80, notes: 'cópia "1"' });
  await a.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: { dose: 'meio', stock: 9 } });
  await a.state().markDose(1, 'taken');
  await a.state().setAbout({ pregnant: false });
  await a.state().addMedication('Captopril');
  const content = await require('../../services/backup').createBackup();
  expect(JSON.parse(content)).toMatchObject({ app: 'pressaoviva', format: 1, exported_at: expect.any(String), data: { readings: [{ systolic: 120 }], medications: ['Captopril'] } });
  expect(await a.state().restoreFromBackup(content)).toEqual({ readings: 0, items: 0 });

  server = new FakeServer();
  serve({ [url]: server });
  const b = openApp();
  await b.state().init();
  expect(await b.state().restoreFromBackup(content)).toEqual({ readings: 1, items: 4 });
  expect(b.state()).toMatchObject({
    readings: [{ systolic: 120, notes: 'cópia "1"' }], reminders: [{ plan: { dose: 'meio', stock: 9 } }], doses: [{ takenAt: expect.any(String), left: 8 }],
    about: { pregnant: false }, medications: expect.arrayContaining(['Captopril']),
  });
  await waitFor(() => server.live().length === 1 && server.liveItems('plan').length === 1 && b.state().pendingCount === 0);
  await b.state().updateReading(b.state().readings[0].id, { systolic: 150 });
  expect(await b.state().restoreFromBackup(content)).toEqual({ readings: 0, items: 0 });
  expect(b.state().readings[0].systolic).toBe(150);
});

test('cópia: traz de volta uma medição excluída, até no servidor, mas não desfaz a correção que ele tem', async () => {
  const app = openApp();
  await app.state().init();
  const deleted = await app.state().addReading({ systolic: 111, diastolic: 70 });
  await app.state().addReading({ systolic: 122, diastolic: 70 });
  await app.state().fetchReadings();
  const content = await require('../../services/backup').createBackup();
  await app.state().deleteReading(deleted);
  await app.state().fetchReadings();
  server.edit(server.rows.find(row => row.systolic === 122).client_id, { systolic: 133 });
  expect(await app.state().restoreFromBackup(content)).toEqual({ readings: 1, items: 0 });
  await app.state().fetchReadings();
  expect(server.live().map(row => row.systolic).sort()).toEqual([111, 133]);

  const fresh = openApp();
  await fresh.state().restoreFromBackup(content);
  await fresh.state().fetchReadings();
  expect(fresh.state().readings.map(reading => reading.systolic).sort()).toEqual([111, 133]);
});

test('cópia: arquivo errado explica e não muda nada; linhas ruins ficam de fora', async () => {
  const app = openApp();
  await app.state().init();
  const file = (data, extra) => JSON.stringify({ app: 'pressaoviva', format: 1, data, ...extra });
  const good = { client_id: 'x', systolic: 120, diastolic: 80, created_at: '2026-01-01T10:00:00.000Z' };
  for (const [content, message] of [
    ['oi', 'não é uma cópia'], ['{}', 'não é uma cópia'], ['null', 'não é uma cópia'], [file({ readings: [], items: [] }, { format: 2 }), 'versão mais nova'],
    [file({ readings: 1 }), 'danificada'], [file({ readings: [{ ...good, systolic: '120' }], items: [] }), 'danificada'],
  ]) await expect(app.state().restoreFromBackup(content)).rejects.toThrow(message);
  expect(app.state().readings).toEqual([]);
  expect(await app.state().restoreFromBackup(file({
    readings: [good, good, null, { ...good, client_id: 'y', created_at: '2999-01-01T00:00:00Z' }, { ...good, client_id: 'z', notes: 5 }],
    items: [{ kind: 'pause', key: '2026-01-01', data: {} }, { kind: 'pause', key: 'ontem', data: {} }, { kind: 'constructor', key: 'x', data: {} }],
  }))).toEqual({ readings: 1, items: 1 });
});

describe('tratamento', () => {
  const times = [{ hour: 8, minute: 0 }, { hour: 20, minute: 0 }];
  const ready = async () => { const app = openApp(); await app.state().init(); await settled(app); return app; };

  test('se os avisos falham, volta tudo como era, com as mesmas keys, e nada some do servidor', async () => {
    const app = await ready();
    notifications.updateAlerts.mockRejectedValueOnce(new Error('denied'));
    await expect(app.state().saveTreatment({ reminders: [], name: 'X', times })).rejects.toThrow('Não foi possível salvar o remédio');
    expect(app.state().reminders).toEqual([]);
    await app.state().saveTreatment({ reminders: [], name: 'Amoxicilina', times, days: 7, plan: { stock: 14, everyDays: 2, cycleStart: '2026-12-21' } });
    await app.state().fetchReadings();
    const before = app.state().reminders;
    expect([before.length, server.liveItems('cycle').length, app.state().pendingCount]).toEqual([2, 2, 0]);
    notifications.updateAlerts.mockRejectedValueOnce(new Error('denied'));
    await expect(app.state().saveTreatment({
      reminders: before.map(({ id }) => id), name: 'Outro', times: [{ id: before[1].id, hour: 9, minute: 0 }, { hour: 10, minute: 0 }], plan: { everyDays: null, cycleStart: null },
    })).rejects.toThrow('Não foi possível salvar o remédio');
    expect(app.state().reminders).toEqual(before);
    await app.state().fetchReadings();
    expect(await app.local.getReminders()).toEqual(before);
    expect(server.liveItems('reminder').map(({ key }) => key).sort()).toEqual(before.map(({ key }) => key).sort());
    expect([server.liveItems('cycle').length, server.liveItems('plan').length, await app.local.getPendingCount()]).toEqual([2, 2, 0]);
    await app.state().deleteTreatment(before.map(({ id }) => id));
    expect([app.state().reminders, app.state().doses]).toEqual([[], []]);
  });

  test('só pede permissão para ligar: ao criar, ou quando a pessoa pede', async () => {
    const app = await ready();
    notifications.requirePermission.mockRejectedValue(new Error('negada'));
    await expect(app.state().saveTreatment({ reminders: [], name: 'X', times })).rejects.toThrow();
    await app.state().saveTreatment({ reminders: [], name: 'X', times, enabled: false });
    const reminders = app.state().reminders.map(({ id }) => id);
    await app.state().saveTreatment({ reminders, plan: { dose: 'meio' } });
    await expect(app.state().saveTreatment({ reminders, enabled: true })).rejects.toThrow();
    expect(app.state().reminders).toMatchObject([{ enabled: false, plan: { dose: 'meio' } }, { enabled: false }]);
  });

  test('corrigir um dia que passou aparece na lista e na conta', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 20, 7), doNotFake: ['setImmediate', 'performance', 'setTimeout', 'clearTimeout'] });
    const app = await ready();
    await app.state().saveTreatment({ reminders: [], name: 'X', times, plan: { stock: 10 } });
    jest.setSystemTime(new Date(2026, 11, 22, 12));
    const [morning] = app.state().reminders;
    await app.state().markDose(morning.id, 'taken', null, { day: '2026-12-20', at: new Date(2026, 11, 20, 8, 30) });
    expect(app.state()).toMatchObject({ dosesTaken: 1, doses: [{ left: 9, takenAt: null }, { left: 9 }] });
    expect((await app.state().loadPastDoses()).map(({ day, hour, takenAt }) => [day.slice(-2), hour, !!takenAt])).toEqual([
      ['22', 8, false], ['21', 20, false], ['21', 8, false], ['20', 20, false], ['20', 8, true]]);
    await expect(app.state().markDose(morning.id, 'taken', null, { day: '2026-12-01' })).rejects.toThrow('últimos 7 dias');
  });
});

test('se necessário: fica na tela, sobe, e some dela na troca de conta', async () => {
  const app = openApp();
  await app.state().init();
  await app.state().saveAsNeeded({ name: 'Dipirona', dose: null, minHours: 6 });
  const [{ key }] = app.state().asNeeded;
  const hours = count => new Date(Date.now() - count * 3_600_000);
  await app.state().addIntake(key, hours(24 * 30));
  await app.state().addIntake(key, hours(5));
  await app.state().addIntake(key);
  expect(app.state().intakes).toHaveLength(2);
  expect(app.state().intakes[0].takenAt > app.state().intakes[1].takenAt).toBe(true);
  expect(await app.state().loadIntakes()).toHaveLength(3);
  await app.state().deleteIntake(app.state().intakes[0].key);
  await app.state().deleteAsNeeded(key);
  expect([app.state().asNeeded, app.state().intakes.length, app.state().dosesTaken]).toEqual([[], 1, 0]);
  await waitFor(() => server.liveItems('intake').length === 2 && server.liveItems('as_needed').length === 0);
  await expect(app.state().addIntake(key)).rejects.toThrow('Remédio não encontrado.');
  await app.state().saveAsNeeded({ name: 'Dipirona', dose: null, minHours: null });
  await app.state().signOut();
  expect(app.state()).toMatchObject({ account: null, asNeeded: [], intakes: [] });
});
