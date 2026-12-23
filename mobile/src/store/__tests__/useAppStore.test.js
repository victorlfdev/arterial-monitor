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
    configureNotifications: jest.fn(async () => {}), restoreMedicationReminders: jest.fn(async () => {}),
    getReminderState: jest.fn(async () => ({ morning: false, evening: false, permission: true })),
    scheduleMedicationReminder: jest.fn(async () => {}), cancelMedicationReminders: jest.fn(async () => {}), cancelMedicationReminder: jest.fn(async () => {}),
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
  await app.state().toggleDose(app.state().reminders[0].id);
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
  notifications.scheduleMedicationReminder.mockRejectedValueOnce(new Error('denied'));
  await expect(app.state().saveReminder({ name: 'X', hour: 8, minute: 0, enabled: true })).rejects.toThrow('Não foi possível salvar o lembrete');
  expect(await app.local.getReminders()).toEqual([]);
  await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
  const [saved] = app.state().reminders;
  notifications.scheduleMedicationReminder.mockRejectedValueOnce(new Error('denied'));
  await expect(app.state().saveReminder({ ...saved, hour: 9 })).rejects.toThrow();
  expect(await app.local.getReminders()).toEqual([saved]);
  await app.state().deleteReminder(saved.id);
  expect(notifications.cancelMedicationReminder).toHaveBeenCalledWith(saved.id);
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
