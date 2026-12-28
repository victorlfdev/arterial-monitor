// O envio com o app fechado: banco e avisos de verdade, com o módulo de alarme e o servidor simulados. Nenhuma tela aberta.
const { openDevice, ANA } = require('./support/device');
const { FakeServer, serve } = require('./support/fake-server');

const originalFetch = global.fetch;
const KEY = '22222222-2222-4222-8222-222222222222';
let server;
let queue;
let background;
let run;

beforeEach(() => {
  server = new FakeServer();
  serve({ 'http://servidor-a': server });
  server.setItem('reminder', KEY, { name: 'Losartana', hour: 8, minute: 0, enabled: true });
  queue = [];
  run = null;
  const registered = new Set();
  background = {
    BackgroundTaskResult: { Success: 1, Failed: 2 }, registered,
    registerTaskAsync: jest.fn(async name => { registered.add(name); }), unregisterTaskAsync: jest.fn(async name => { registered.delete(name); }),
  };
});
afterEach(() => { global.fetch = originalFetch; });

function open(options, { native = true } = {}) {
  const alarm = {
    getActions: async () => queue, ackActions: async seq => { queue = queue.filter(action => action.seq > seq); },
    setPlan: jest.fn(async () => {}), addListener: jest.fn(),
  };
  const device = openDevice(undefined, { alarm, ...options });
  jest.doMock('expo', () => ({ requireOptionalNativeModule: () => (native ? {} : null) }));
  jest.doMock('expo-task-manager', () => ({ defineTask: (_, task) => { run = task; }, isTaskRegisteredAsync: async name => background.registered.has(name) }));
  jest.doMock('expo-background-task', () => background);
  jest.doMock('expo-notifications', () => ({ getAllScheduledNotificationsAsync: async () => [] }));
  require('react-native').Platform.OS = 'android';
  device.background = require('../background-sync');
  device.alarm = alarm;
  return device;
}

function take() {
  const now = new Date();
  const day = require('../../lib/dates').dayKey(now);
  queue.push({ seq: queue.length + 1, owner: ANA.id, id: KEY, day, action: 'taken', at: now.toISOString() });
  return `${KEY}|${day}`;
}

test('a dose marcada no alarme chega ao servidor sem abrir o app', async () => {
  open();
  expect(await run()).toBe(1);
  const key = take();
  expect(server.liveItems('dose')).toEqual([]);
  expect(await run()).toBe(1);
  expect(server.liveItems('dose').map(item => item.key)).toEqual([key]);
  expect(queue).toEqual([]);
});

test('sem internet pede nova tentativa e não perde nem repete a dose', async () => {
  open();
  await run();
  const key = take();
  serve({});
  expect(await run()).toBe(2);
  serve({ 'http://servidor-a': server });
  expect(await run()).toBe(1);
  expect(await run()).toBe(1);
  expect(server.liveItems('dose').map(item => item.key)).toEqual([key]);
});

test('um lembrete mudado em outro aparelho refaz o alarme deste', async () => {
  const { alarm } = open();
  await run();
  server.setItem('reminder', KEY, { name: 'Losartana', hour: 9, minute: 30, enabled: true });
  await run();
  expect(alarm.setPlan.mock.calls.at(-1)[0].entries).toEqual([expect.objectContaining({ id: KEY, hour: 9, minute: 30 })]);
});

test('sem conta não fala com o servidor nem insiste', async () => {
  open({ guest: true });
  expect(await run()).toBe(1);
  expect(server.requests).toEqual([]);
});

test('sessão vencida não insiste, e a dose continua no aparelho', async () => {
  const device = open();
  await run();
  take();
  server.token = 'outro';
  expect(await run()).toBe(1);
  expect(await device.local.getPendingCount()).toBeGreaterThan(0);
});

test('durante uma troca de conta não mexe em nada', async () => {
  open();
  await require('../data-gate').exclusively(async () => { expect(await run()).toBe(2); });
  expect(server.requests).toEqual([]);
});

test('liga com conta, desliga sem conta, e uma falha não atrapalha', async () => {
  const { background: { keepSyncing } } = open();
  await keepSyncing(true);
  expect(background.registered.size).toBe(1);
  await keepSyncing(false);
  await keepSyncing(false);
  expect([background.registered.size, background.unregisterTaskAsync.mock.calls.length]).toEqual([0, 1]);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  background.registerTaskAsync.mockRejectedValue(new Error('indisponível'));
  await keepSyncing(true);
  warn.mockRestore();
  await open(undefined, { native: false }).background.keepSyncing(true);
});
