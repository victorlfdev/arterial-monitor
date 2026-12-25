// Família, aparelhos e os avisos em segundo plano, com o servidor simulado por rota.
const { openDevice, ANA, SESSION_KEY } = require('./support/device');

const originalFetch = global.fetch;
const LINK = { id: 'v1', email: 'maria@example.com', name: 'Maria', status: 'accepted', share_names: true, share_readings: false };
const NOW = new Date(2026, 11, 24, 11);
const summary = reminder => ({
  person: { name: 'Maria', email: 'maria@example.com' }, updated_at: null, doses: [], last_reading: null,
  reminders: [{ key: 'k', name: 'Losartana', hour: 8, minute: 0, weekdays: 127, since: null, ends_on: null, ...reminder }],
});
let routes;
let requests;
let notices;
let background;
let task;

beforeEach(() => {
  routes = {};
  requests = [];
  notices = [];
  task = null;
  const registered = new Set();
  background = {
    BackgroundTaskStatus: { Restricted: 1, Available: 2 }, BackgroundTaskResult: { Success: 1, Failed: 2 }, registered,
    getStatusAsync: jest.fn(async () => 2),
    registerTaskAsync: jest.fn(async name => { registered.add(name); }), unregisterTaskAsync: jest.fn(async name => { registered.delete(name); }),
  };
});
afterEach(() => { global.fetch = originalFetch; });

function open(options, { native = true } = {}) {
  const device = openDevice(undefined, options);
  jest.doMock('expo', () => ({ requireOptionalNativeModule: () => (native ? {} : null) }));
  jest.doMock('expo-task-manager', () => ({ defineTask: (_, run) => { task = run; }, isTaskRegisteredAsync: async name => background.registered.has(name) }));
  jest.doMock('expo-background-task', () => background);
  jest.doMock('../notifications', () => ({
    requirePermission: jest.fn(async () => {}), getAlertSettings: async () => ({ hideNames: device.hideNames ?? false }),
    notifyNow: jest.fn(async (_, body) => { notices.push(body); }), cancelAlerts: async () => {},
  }));
  require('react-native').Platform.OS = 'android';
  global.fetch = async (href, { method, body, headers }) => {
    const path = `${method} ${new URL(href).pathname}`;
    requests.push({ path, body: body && JSON.parse(body), token: headers.Authorization });
    const answer = routes[path];
    if (!answer) return { ok: false, status: 404, text: async () => '{"success":false,"error":"Endereço não encontrado."}', headers: { get: () => null } };
    if (answer instanceof Error) throw answer;
    return { ok: !answer.status || answer.status < 300, status: answer.status ?? 200, text: async () => JSON.stringify({ success: true, ...answer.body }), headers: { get: () => null } };
  };
  return device;
}

test('família: lista, convida, muda e remove, com o que as telas usam', async () => {
  open();
  const family = require('../family');
  routes = {
    'GET /api/family': { body: { sharing: [], following: [LINK] } }, 'POST /api/family': { status: 201, body: { link: { ...LINK, status: 'pending' } } },
    'PATCH /api/family/v1': { body: { link: LINK } }, 'DELETE /api/family/v1': { body: {} }, 'GET /api/family/v1/summary': { body: summary() },
  };
  expect(await family.listFamily()).toEqual({ sharing: [], following: [{ id: 'v1', email: 'maria@example.com', name: 'Maria', status: 'accepted', shareNames: true, shareReadings: false }] });
  await expect(family.inviteToFollowMe('maria', { shareNames: true, shareReadings: true })).rejects.toThrow('Digite um e-mail válido');
  await family.inviteToFollowMe(' Maria@Example.com ', { shareNames: true, shareReadings: false });
  expect(requests.at(-1)).toMatchObject({ body: { email: 'maria@example.com', share_names: true, share_readings: false }, token: 'Bearer token-ana' });
  await family.changeShares('v1', { shareReadings: true });
  expect(requests.at(-1).body).toEqual({ share_readings: true });
  await family.removeFamilyLink('v1');
  // O servidor anterior não manda o ciclo.
  expect((await family.getFamilySummary('v1')).reminders[0]).toMatchObject({ name: 'Losartana', endsOn: null, everyDays: null, cycleStart: null });
  routes['GET /api/family/v1/summary'] = { body: summary({ every_days: 3, cycle_start: '2026-12-22' }) };
  expect((await family.getFamilySummary('v1')).reminders[0]).toMatchObject({ everyDays: 3, cycleStart: '2026-12-22' });
  for (const bad of [{ every_days: 3 }, { every_days: 1, cycle_start: '2026-12-22' }, { every_days: 3, cycle_start: 'ontem' }]) {
    routes['GET /api/family/v1/summary'] = { body: summary(bad) };
    await expect(family.getFamilySummary('v1')).rejects.toThrow('não reconhece');
  }
});

test('erros em português: sem conta, sem rede, sessão vencida, servidor antigo e resposta estranha', async () => {
  const device = open();
  const { listFamily } = require('../family');
  await expect(listFamily()).rejects.toThrow('servidor é antigo');
  for (const [answer, message] of [
    [new TypeError('Network request failed'), 'Sem conexão'], [{ status: 401, body: {} }, 'Entre de novo'],
    [{ status: 400, body: { success: false, error: 'Este e-mail não está autorizado.' } }, 'não está autorizado'], [{ body: { sharing: 1 } }, 'não reconhece'],
  ]) {
    routes['GET /api/family'] = answer;
    await expect(listFamily()).rejects.toThrow(message);
  }
  device.secure.delete(SESSION_KEY);
  await expect(listFamily()).rejects.toThrow('Entre de novo');
  open({ guest: true });
  await expect(require('../family').listFamily()).rejects.toThrow('Entre na sua conta');
});

test('aparelhos: este primeiro, depois os mais recentes; encerra outro', async () => {
  open();
  const { listDevices, endDevice } = require('../devices');
  const session = (id, last, extra) => ({ id, device_name: `Celular ${id}`, created_at: '2026-01-01T00:00:00Z', last_used_at: last, current: false, ...extra });
  routes = {
    'GET /api/account/sessions': { body: { sessions: [session(1, '2026-02-01'), session(2, '2026-03-01'), session(3, null, { current: true, device_name: null })] } },
    'DELETE /api/account/sessions/2': { body: {} },
  };
  expect((await listDevices()).map(device => [device.id, device.deviceName])).toEqual([['3', null], ['2', 'Celular 2'], ['1', 'Celular 1']]);
  await endDevice('2');
});

describe('avisar neste aparelho', () => {
  const watching = async options => {
    const device = open(options);
    device.watch = require('../family-watch');
    routes = { 'GET /api/family': { body: { sharing: [], following: [LINK, { ...LINK, id: 'v2', status: 'pending' }] } }, 'GET /api/family/v1/summary': { body: summary() } };
    await device.watch.setFamilyWatch(true);
    return device;
  };

  test('só confere depois de ligar, avisa uma vez por dose e para ao desligar', async () => {
    const { watch, storage } = await watching();
    expect([background.registerTaskAsync.mock.calls.length, await watch.isFamilyWatchOn(), watch.isFamilyWatchSupported()]).toEqual([1, true, true]);
    await watch.checkFamily(NOW);
    await watch.checkFamily(NOW);
    expect(notices).toEqual(['Losartana das 8h ainda não foi marcada por Maria.']);
    expect(requests.some(({ path }) => path.includes('v2'))).toBe(false);
    await watch.setFamilyWatch(false);
    requests = [];
    await watch.checkFamily(new Date(2026, 11, 25, 11));
    expect([notices.length, requests, background.registered.size, storage.has('@pressaoviva_acompanhar')]).toEqual([1, [], 0, false]);
  });

  test('outra conta neste aparelho não recebe os avisos', async () => {
    const { watch, storage } = await watching();
    storage.set('@pressaoviva_acompanhar', JSON.stringify({ owner: 'outra', notified: [] }));
    requests = [];
    await watch.checkFamily(NOW);
    expect([notices, requests, await watch.isFamilyWatchOn()]).toEqual([[], [], false]);
    expect(ANA.id).not.toBe('outra');
  });

  test('uma pessoa com falha não cala a outra, e a tarefa diz que falhou', async () => {
    const { watch } = await watching();
    routes['GET /api/family'].body.following = [{ ...LINK, id: 'v0' }, LINK];
    routes['GET /api/family/v0/summary'] = new TypeError('Network request failed');
    await expect(watch.checkFamily(NOW)).rejects.toThrow();
    expect(notices).toHaveLength(1);
    expect(await task()).toBe(background.BackgroundTaskResult.Failed);
    routes['GET /api/family'].body.following = [];
    expect(await task()).toBe(background.BackgroundTaskResult.Success);
  });

  test('sem os módulos ou bloqueado pelo sistema, explica', async () => {
    open(undefined, { native: false });
    const watch = require('../family-watch');
    expect(watch.isFamilyWatchSupported()).toBe(false);
    await expect(watch.setFamilyWatch(true)).rejects.toThrow('segundo plano');
    await watch.setFamilyWatch(false);
    open();
    background.getStatusAsync.mockResolvedValue(1);
    await expect(require('../family-watch').setFamilyWatch(true)).rejects.toThrow('segundo plano');
  });
});
