// Entrar, sair e trocar de conta com o app inteiro: o que se testa é que nada passa de uma pessoa para outra.
const { openDevice, ANA, GUEST_FILE, REGISTRY_KEY, SESSION_KEY } = require('../../services/__tests__/support/device');
const { FamilyServer, serve } = require('../../services/__tests__/support/fake-server');

const BIA = { id: '22222222-2222-4222-8222-222222222222', email: 'bia@example.com', name: null };
const URL_KEY = '@pressao_arterial_server_url';
const originalFetch = global.fetch;
const originalSetTimeout = global.setTimeout;
beforeAll(() => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'teste.apps.googleusercontent.com';
  // O timer da virada do dia não pode segurar o processo do Jest aberto.
  global.setTimeout = (...args) => {
    const timer = originalSetTimeout(...args);
    timer.unref?.();
    return timer;
  };
});
afterAll(() => {
  delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  global.setTimeout = originalSetTimeout;
});

let testNumber = 0;
let url;
let server;
let ana;
let bia;
let scheduled;
let permission;
const alerts = () => [...scheduled.values()].map(({ identifier, trigger, content }) => [identifier.split('-')[0], `${trigger.hour}:${trigger.minute}`, content.body.split('.')[0]]).sort();
let google;
let appState;

/** Notificações do sistema: sobrevivem ao app, como no aparelho. */
const notifications = () => ({
  setNotificationHandler: () => {}, setNotificationChannelAsync: async () => {},
  getPermissionsAsync: async () => ({ granted: permission }),
  scheduleNotificationAsync: async request => { scheduled.set(request.identifier, request); },
  cancelScheduledNotificationAsync: async id => { scheduled.delete(id); },
  getAllScheduledNotificationsAsync: async () => [...scheduled.values()],
  SchedulableTriggerInputTypes: { DAILY: 'daily', WEEKLY: 'weekly' }, AndroidImportance: { HIGH: 4 }, IosAuthorizationStatus: { PROVISIONAL: 3 },
});

function openApp(previous) {
  const device = openDevice(undefined, { guest: true, url, previous });
  jest.doMock('expo-notifications', notifications);
  jest.doMock('@react-native-google-signin/google-signin', () => ({
    GoogleSignin: google, isErrorWithCode: error => !!error?.code,
    statusCodes: { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS', PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE' },
  }));
  const { AppState, Platform } = require('react-native');
  Platform.OS = 'android';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { appState = listener; return { remove() {} }; });
  device.store = require('../useAppStore').default;
  device.state = () => device.store.getState();
  return device;
}
async function start(previous) {
  const app = openApp(previous);
  await app.state().init();
  return app;
}
async function waitFor(condition) {
  for (let i = 0; i < 2000; i++) {
    if (condition()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error('condição não atingida');
}
const pause = () => new Promise(resolve => setTimeout(resolve, 20));
const settled = app => waitFor(() => app.state().account && !['idle', 'syncing'].includes(app.state().syncStatus) && app.state().accountWork === null);
const never = async () => { throw new Error('não devia perguntar'); };
async function enter(app, who, ask = never) {
  google.next = who.email;
  const result = await app.state().signIn(ask);
  if (result) await settled(app);
  return result;
}
const add = (app, systolic) => app.state().addReading({ systolic, diastolic: 80 });
const shown = app => app.state().readings.map(reading => reading.systolic).sort();
const stored = data => data.live().map(row => row.systolic).sort();
const fileOf = (app, who) => app.registry().accounts[who.id]?.file;

beforeEach(() => {
  server = new FamilyServer();
  ana = server.add(ANA);
  bia = server.add(BIA);
  url = `http://familia-${++testNumber}`;
  serve({ [url]: server });
  scheduled = new Map();
  permission = true;
  google = {
    next: null,
    configure: jest.fn(), hasPlayServices: jest.fn(async () => true), signOut: jest.fn(async () => null),
    signIn: jest.fn(async () => (google.next
      ? { type: 'success', data: { idToken: google.next, user: { email: google.next } } } : { type: 'cancelled', data: null })),
  };
});
afterEach(async () => {
  // O app confere os avisos em segundo plano: sem esperar, o Jest encerraria o ambiente no meio disso.
  await pause();
  global.fetch = originalFetch;
});

test('sem entrar, tudo funciona só no aparelho, sem falar com o servidor nem parecer erro', async () => {
  const app = await start();
  await add(app, 120);
  appState('active');
  await pause();
  expect(app.state()).toMatchObject({ account: null, syncStatus: 'idle', syncError: null });
  expect(server.requests).toEqual([]);
});

describe('entrar', () => {
  test('sem dados de visitante: não pergunta, cria um arquivo e envia o nome do aparelho', async () => {
    ana.insert({ systolic: 140, diastolic: 90 });
    const app = await start();
    expect(await enter(app, ANA)).toEqual({ account: ANA, guestReadings: 0 });
    expect(shown(app)).toEqual([140]);
    expect(server.requests[0].body).toEqual({ id_token: ANA.email, device_name: 'Celular de teste' });
    expect(app.registry()).toMatchObject({ guest: GUEST_FILE, active: fileOf(app, ANA) });
    expect(app.rows(GUEST_FILE)).toEqual([]);
  });

  test('"são minhas": o arquivo do visitante passa a ser o da conta, e ele ganha outro', async () => {
    const app = await start();
    await add(app, 120);
    await add(app, 130);
    await app.state().setName('Ana');
    const ask = jest.fn(async () => 'mine');
    expect(await enter(app, ANA, ask)).toMatchObject({ guestReadings: 0 });
    expect(ask).toHaveBeenCalledWith({ account: ANA, readings: 2 });
    expect(fileOf(app, ANA)).toBe(GUEST_FILE);
    expect(app.registry().guest).not.toBe(GUEST_FILE);
    expect(stored(ana)).toEqual([120, 130]);
    expect(app.state()).toMatchObject({ profile: { name: 'Ana' }, pendingCount: 0, dataOwner: 0 });
    await app.state().signOut();
    expect(shown(app)).toEqual([]);
    expect(app.state().profile.name).toBe('');
  });

  test('"não são minhas": ficam no aparelho, fora da conta, e nada sobe', async () => {
    const app = await start();
    await add(app, 120);
    expect(await enter(app, ANA, async () => 'other')).toMatchObject({ guestReadings: 1 });
    expect(shown(app)).toEqual([]);
    expect([stored(ana), fileOf(app, ANA) === GUEST_FILE]).toEqual([[], false]);
    await app.state().signOut();
    expect(shown(app)).toEqual([120]);
  });

  test('só lembretes também merecem a pergunta; desistir dela desfaz o login', async () => {
    const app = await start();
    await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
    const ask = jest.fn(async () => null);
    expect(await enter(app, ANA, ask)).toBeNull();
    expect(ask).toHaveBeenCalledWith({ account: ANA, readings: 0 });
    await waitFor(() => server.sessions.size === 0);
    expect([app.session(), app.registry(), app.state().account]).toEqual([null, null, null]);
    expect(google.signOut).toHaveBeenCalled();
    expect(alerts()).toEqual([['medication', '8:0', 'Losartana']]);
  });

  test('conta que já tem arquivo aqui: abre o dela, sem perguntar, e avisa do que há no visitante', async () => {
    const app = await start();
    await enter(app, ANA);
    await add(app, 111);
    await waitFor(() => stored(ana).length === 1);
    const file = fileOf(app, ANA);
    await app.state().signOut();
    await add(app, 150);
    expect(await enter(app, ANA)).toMatchObject({ guestReadings: 1 });
    expect([shown(app), fileOf(app, ANA), app.registry().active]).toEqual([[111], file, file]);
    expect(app.rows(GUEST_FILE).map(row => row.systolic)).toEqual([150]);
    expect(stored(ana)).toEqual([111]);
  });

  test('medições já enviadas ao servidor de antes das contas sobem inteiras para a conta', async () => {
    const app = await start();
    await add(app, 120);
    const guest = app.files.get(GUEST_FILE);
    guest.exec(`UPDATE readings SET synced_at = created_at, server_id = 9, base_revision = 4, base_json = '{}';
      INSERT INTO meta (key, value) VALUES ('database_id', 'antigo'), ('cursor', '4'), ('last_sync', '2026-01-01T00:00:00Z')`);
    server.before = ({ path }) => (path === '/api/sync' ? { status: 500, body: {} } : null);
    await enter(app, ANA, async () => 'mine');
    expect([await app.state().countUnsent(), app.state().lastSync]).toEqual([1, null]);
    server.before = null;
    await app.state().fetchReadings();
    expect(stored(ana)).toEqual([120]);
    expect(await app.state().countUnsent()).toBe(0);
  });

  test('cancelar no Google não é erro; falhas explicam e não mudam nada', async () => {
    const app = await start();
    await add(app, 120);
    expect(await app.state().signIn(never)).toBeNull();
    const fail = async message => {
      await expect(app.state().signIn(never)).rejects.toThrow(message);
      expect([app.session(), app.registry(), shown(app), app.state().accountWork]).toEqual([null, null, [120], null]);
    };
    for (const [code, message] of [
      ['10', 'DEVELOPER_ERROR'], ['PLAY_SERVICES_NOT_AVAILABLE', 'Google Play Services'], ['7', 'Sem internet'], ['12500', 'Tente de novo'],
    ]) {
      google.signIn.mockRejectedValueOnce(Object.assign(new Error('nativo'), { code }));
      await fail(message);
    }
    google.next = 'outro@example.com';
    await fail('outro@example.com não está autorizado');
    expect(google.signOut).toHaveBeenCalledTimes(1);
    google.next = ANA.email;
    server.before = () => ({ status: 503, body: { success: false, code: 'google_unavailable', error: 'O servidor não conseguiu falar com o Google.' } });
    await fail('não conseguiu falar com o Google');
    server.before = () => { throw new TypeError('Network request failed'); };
    await fail('Sem conexão com o servidor');
    server.before = null;
    app.storage.set(URL_KEY, 'http://exemplo.com');
    google.signIn.mockClear();
    await fail('não é seguro');
    expect(google.signIn).not.toHaveBeenCalled();
  });

  test('se o cofre não gravar, continua tudo como estava e o login é desfeito', async () => {
    const app = await start();
    await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
    await add(app, 120);
    app.failSecure = true;
    await expect(enter(app, ANA, async () => 'mine')).rejects.toThrow('Não foi possível entrar');
    await waitFor(() => server.sessions.size === 0 && scheduled.size === 1);
    expect([shown(app), app.registry(), app.state().account]).toEqual([[120], null, null]);
    app.failSecure = false;
    await enter(app, BIA, async () => 'mine');
    expect(stored(bia)).toEqual([120]);
  });

  test('se o registro não gravar, a sessão nova não sobra e o arquivo em uso não muda', async () => {
    const app = await start();
    await add(app, 120);
    app.failStorage = key => key === REGISTRY_KEY;
    await expect(enter(app, ANA, async () => 'other')).rejects.toThrow();
    expect([app.session(), shown(app)]).toEqual([null, [120]]);
    app.failStorage = null;
    await add(app, 121);
    expect(app.rows(GUEST_FILE)).toHaveLength(2);
  });

  test('se o arquivo da conta não abrir, o atual continua em uso', async () => {
    const app = await start();
    await add(app, 120);
    app.failOpen = name => name !== GUEST_FILE;
    await expect(enter(app, ANA, async () => 'other')).rejects.toThrow();
    expect([app.session(), app.registry(), shown(app)]).toEqual([null, null, [120]]);
  });
});

test('duas pessoas seguidas no mesmo aparelho: medições, remédios, nome e lembretes não se misturam', async () => {
  const app = await start();
  await enter(app, ANA);
  await add(app, 111);
  await app.state().setName('Ana');
  await app.state().addMedication('Remédio da Ana');
  await app.state().saveReminder({ name: 'Remédio da Ana', hour: 8, minute: 0, enabled: true });
  await app.state().fetchReadings();
  const owner = app.state().dataOwner;
  await app.state().signOut();
  expect(scheduled.size).toBe(0);

  await enter(app, BIA);
  expect(app.state()).toMatchObject({ account: BIA, readings: [], reminders: [], doses: [], profile: { name: '' }, streakPauses: [] });
  expect(app.state().medications).not.toContain('Remédio da Ana');
  expect(app.state().dataOwner).toBeGreaterThan(owner);
  await add(app, 122);
  // O mesmo id local (1), em outro arquivo.
  await app.state().saveReminder({ name: 'Remédio da Bia', hour: 8, minute: 0, enabled: true });
  await app.state().fetchReadings();
  expect(alerts()).toEqual([['medication', '8:0', 'Remédio da Bia']]);
  expect([stored(ana), stored(bia)]).toEqual([[111], [122]]);
  expect([ana.medications.includes('Remédio da Bia'), bia.medications.includes('Remédio da Ana')]).toEqual([false, false]);

  await app.state().signOut();
  await enter(app, ANA);
  expect([shown(app), app.state().profile.name]).toEqual([[111], 'Ana']);
  await waitFor(() => scheduled.size === 1);
  expect(alerts()).toEqual([['medication', '8:0', 'Remédio da Ana']]);
  await app.state().fetchReadings();
  expect([stored(ana), stored(bia)]).toEqual([[111], [122]]);
  // Cada token só apareceu com as medições da própria pessoa.
  expect(app.rows(fileOf(app, BIA)).map(row => row.systolic)).toEqual([122]);
});

describe('lembretes entre aparelhos da mesma conta', () => {
  const KEY = '33333333-3333-4333-8333-333333333333';
  const remote = (name, hour, extra) => ana.setItem('reminder', KEY, { name, hour, minute: 0, enabled: true, ...extra });

  test('criado, mudado e excluído em outro aparelho: a tela e os avisos acompanham, sem refazer o que está certo', async () => {
    remote('Losartana', 8);
    const app = await start();
    await enter(app, ANA);
    await waitFor(() => scheduled.size === 1);
    expect(alerts()).toEqual([['medication', '8:0', 'Losartana']]);
    const request = [...scheduled.values()][0];
    await app.state().fetchReadings();
    await pause();
    expect([...scheduled.values()][0]).toBe(request);

    remote('Losartana', 9);
    ana.setItem('dose', `${KEY}|2020-01-01`, { name: 'Losartana', taken_at: '2020-01-01T12:00:00.000Z' });
    ana.setItem('profile', 'profile', { name: 'Ana' });
    ana.setItem('week', KEY, { started_on: '2026-12-20', ended_on: null });
    ana.setItem('pause', '2026-12-20', {});
    await app.state().fetchReadings();
    await waitFor(() => alerts()[0][1] === '9:0');
    expect(app.state()).toMatchObject({
      reminders: [{ id: 1, hour: 9 }], doses: [{ hour: 9 }], dosesTaken: 1, profile: { name: 'Ana' }, week: { started_on: '2026-12-20' }, streakPauses: ['2026-12-20'],
    });

    remote('Losartana', 9, { enabled: false });
    await app.state().fetchReadings();
    await waitFor(() => scheduled.size === 0);
    remote('Losartana', 9);
    await app.state().fetchReadings();
    await waitFor(() => scheduled.size === 1);
    ana.setItem('reminder', KEY, null);
    await app.state().fetchReadings();
    await waitFor(() => scheduled.size === 0);
    expect(app.state()).toMatchObject({ reminders: [], doses: [], dosesTaken: 1 });
  });

  test('o mesmo lembrete já feito aqui sem conta continua com um aviso só', async () => {
    remote('LOSARTANA', 8);
    const app = await start();
    await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
    await app.state().markDose(app.state().doses[0].id, 'taken');
    await enter(app, ANA, async () => 'mine');
    await waitFor(() => alerts()[0]?.[2] === 'LOSARTANA');
    expect(alerts()).toEqual([['medication', '8:0', 'LOSARTANA']]);
    expect(app.state()).toMatchObject({ reminders: [{ id: 1 }], doses: [{ takenAt: expect.any(String) }], pendingCount: 0 });
    expect(ana.liveItems('dose').map(item => item.key)).toEqual([expect.stringContaining(KEY)]);
  });

  test('sem permissão neste aparelho: nada é agendado, e corrigir o horário vale para os outros', async () => {
    permission = false;
    remote('Losartana', 8);
    const app = await start();
    await enter(app, ANA);
    await pause();
    expect(scheduled.size).toBe(0);
    await app.state().saveReminder({ id: 1, hour: 10 });
    await waitFor(() => ana.liveItems('reminder')[0].data.hour === 10);
    expect(ana.liveItems('reminder')[0].data.enabled).toBe(true);
    // Um lembrete novo, que não tocaria em lugar nenhum ainda, continua exigindo a permissão.
    await expect(app.state().saveReminder({ name: 'X', hour: 9, minute: 0, enabled: true })).rejects.toThrow('Ative as notificações');
    await app.state().fetchReadings();
    expect(ana.liveItems('reminder')).toHaveLength(1);
    permission = true;
    await app.state().restoreReminders();
    expect(alerts()).toEqual([['medication', '10:0', 'Losartana']]);
  });

  test('criar um lembrete no meio de um sync não perde o aviso', async () => {
    const app = await start();
    await enter(app, ANA);
    for (let hour = 1; hour < 12; hour++) {
      void app.state().fetchReadings();
      await app.state().saveReminder({ name: `R${hour}`, hour, minute: 0, enabled: true });
    }
    await app.state().fetchReadings();
    await pause();
    expect(scheduled.size).toBe(11);
    await waitFor(() => ana.liveItems('reminder').length === 11);
  });

  test('a dose que a tela mostra sem marcar, já marcada em outro aparelho, não é desmarcada', async () => {
    remote('Losartana', 12);
    const app = await start();
    await enter(app, ANA);
    const { doseDay } = require('../../lib/dates');
    ana.setItem('dose', `${KEY}|${doseDay(12, new Date())}`, { name: 'Losartana', taken_at: new Date().toISOString() });
    await app.sync.fullSync(); // O banco já sabe; a tela ainda não.
    expect(app.state().doses[0].takenAt).toBeNull();
    await app.state().markDose(1, 'taken');
    expect(app.state().doses[0].takenAt).toEqual(expect.any(String));
    await app.state().fetchReadings();
    expect(ana.liveItems('dose')).toHaveLength(1);
  });

  test('de uma conta para outra, nada passa; o que falta enviar conta ao sair', async () => {
    const app = await start();
    await enter(app, ANA);
    serve({});
    await app.state().saveReminder({ name: 'Da Ana', hour: 8, minute: 0, enabled: true });
    await app.state().markDose(1, 'taken');
    await app.state().setName('Ana');
    await app.state().startWeek();
    await app.state().togglePauseToday();
    expect(await app.state().countUnsent()).toBe(5);
    await app.state().signOut();
    expect(app.state()).toMatchObject({ reminders: [], dosesTaken: 0, week: null, streakPauses: [], profile: { name: '' } });
    serve({ [url]: server });
    await enter(app, BIA);
    expect(app.state()).toMatchObject({ reminders: [], dosesTaken: 0, week: null, streakPauses: [], profile: { name: '' } });
    expect(bia.items.size).toBe(0);
    await app.state().signOut();
    await enter(app, ANA);
    expect(['reminder', 'dose', 'profile', 'week', 'pause'].map(kind => ana.liveItems(kind).length)).toEqual([1, 1, 1, 1, 1]);
    expect([await app.state().countUnsent(), bia.items.size]).toEqual([0, 0]);
  });

  test('desmarcar a pausa sem conta não apaga a pausa que a conta já tinha', async () => {
    const { periodOf } = require('../../lib/readingStats');
    const { day } = periodOf(new Date());
    ana.setItem('pause', day, {});
    const app = await start();
    await app.state().togglePauseToday();
    await app.state().togglePauseToday();
    await app.state().setName('Ana');
    await enter(app, ANA, async () => 'mine');
    expect(app.state().streakPauses).toEqual([day]);
  });
});

describe('sair', () => {
  test('sem rede sai na hora; o que não subiu espera e sobe ao entrar de novo', async () => {
    const app = await start();
    await enter(app, ANA);
    serve({});
    await add(app, 135);
    expect(await app.state().countUnsent()).toBe(1);
    await app.state().signOut();
    expect(app.state()).toMatchObject({ account: null, readings: [], syncStatus: 'idle' });
    expect(app.session()).toBeNull();
    expect(google.signOut).toHaveBeenCalled();
    serve({ [url]: server });
    await enter(app, ANA);
    await waitFor(() => stored(ana).length === 1);
    expect(shown(app)).toEqual([135]);
  });

  test('revoga só a sessão usada', async () => {
    const app = await start();
    await enter(app, ANA);
    const other = 'outro-aparelho';
    server.sessions.set(other, server.people.get(ANA.email));
    await app.state().signOut();
    await waitFor(() => server.sessions.size === 1);
    expect([...server.sessions.keys()]).toEqual([other]);
  });

  test('se o cofre falhar, sai mesmo assim, e a sessão que sobrou não é usada', async () => {
    const app = await start();
    await enter(app, ANA);
    app.failSecure = true;
    await app.state().signOut();
    app.failSecure = false;
    expect(app.session()).not.toBeNull();
    await add(app, 150);
    await app.state().fetchReadings();
    expect([app.state().syncStatus, stored(ana)]).toEqual(['idle', []]);
    const reopened = await start(app);
    expect([reopened.session(), shown(reopened)]).toEqual([null, [150]]);
  });
});

describe('corridas', () => {
  test('sair durante um sync parado na rede: nada da conta aparece no visitante', async () => {
    const app = await start();
    await enter(app, ANA);
    ana.insert({ systolic: 177, diastolic: 90 });
    let answer;
    let reached;
    const waiting = new Promise(resolve => { reached = resolve; });
    server.before = (request, options) => {
      if (request.path !== '/api/sync') return null;
      reached();
      // A resposta chega mesmo depois do cancelamento, como em uma rede ruim.
      return new Promise((resolve, reject) => {
        answer = () => resolve(null);
        options.signal.addEventListener('abort', () => reject(new Error('Aborted')));
      });
    };
    void app.state().fetchReadings();
    await waiting;
    await app.state().signOut();
    server.before = null;
    answer();
    await pause();
    expect(app.state()).toMatchObject({ account: null, readings: [], syncStatus: 'idle' });
    expect(app.rows(GUEST_FILE)).toEqual([]);
    await enter(app, ANA);
    expect(shown(app)).toEqual([177]);
  });

  test('gravações em curso terminam na conta de quem gravou, e as feitas durante a troca são recusadas', async () => {
    const app = await start();
    await enter(app, ANA);
    const saving = [add(app, 101), add(app, 102), app.state().setName('Ana')];
    const leaving = app.state().signOut();
    await Promise.all(saving);
    // Insiste até a troca acabar: cada tentativa ou é recusada ou cai inteira em um dos arquivos.
    const accepted = [];
    let done = false;
    void leaving.then(() => { done = true; });
    for (let i = 0; !done; i++) {
      const owner = app.state().account?.id ?? 'visitante';
      await add(app, 200 + i).then(() => accepted.push([owner, 200 + i]), () => {});
      await new Promise(resolve => setImmediate(resolve));
    }
    await leaving;
    const guest = app.rows(GUEST_FILE).map(row => row.systolic);
    const hers = app.rows(fileOf(app, ANA)).map(row => row.systolic);
    expect(hers).toEqual(expect.arrayContaining([101, 102]));
    expect(guest.some(value => hers.includes(value))).toBe(false);
    expect([...guest, ...hers]).toHaveLength(2 + accepted.length);
    expect(shown(app)).toEqual(guest.sort());
    await pause();
    expect(stored(ana).filter(value => guest.includes(value))).toEqual([]);
  });

  test('voltar ao primeiro plano no meio da troca não envia nem mostra dados da outra conta', async () => {
    const app = await start();
    await add(app, 120);
    google.next = ANA.email;
    const entering = app.state().signIn(async () => { appState('active'); return 'other'; });
    for (let i = 0; i < 40; i++) { appState('active'); await new Promise(resolve => setImmediate(resolve)); }
    await entering;
    appState('active');
    await settled(app);
    await pause();
    expect([shown(app), stored(ana)]).toEqual([[], []]);
  });

  test('importação do app de saúde em curso termina na conta que a pediu', async () => {
    const app = openApp();
    let release;
    const slow = new Promise(resolve => { release = resolve; });
    jest.doMock('react-native-health-connect', () => ({
      SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, HealthConnectFeature: {}, FeatureStatus: {}, BloodPressureMeasurementLocation: {},
      getSdkStatus: async () => 3, initialize: async () => true, getFeatureStatus: async () => 0,
      requestPermission: async () => [{ recordType: 'BloodPressure', accessType: 'read' }],
      getGrantedPermissions: async () => [{ recordType: 'BloodPressure', accessType: 'read' }],
      readRecords: async () => {
        await slow;
        return { records: [{
          time: '2026-01-02T10:00:00Z', systolic: { inMillimetersOfMercury: 166 }, diastolic: { inMillimetersOfMercury: 99 },
          metadata: { id: 'x', dataOrigin: 'com.outro' },
        }] };
      },
    }));
    const health = require('../../services/health');
    await app.state().init();
    await enter(app, ANA);
    expect(await health.connectHealth()).toBe(true);
    const importing = health.importReadings();
    await pause();
    const leaving = app.state().signOut();
    await pause();
    expect(app.state().account).toEqual(ANA);
    release();
    expect(await importing).toBe(1);
    await leaving;
    expect(app.rows(GUEST_FILE)).toEqual([]);
    expect(app.rows(fileOf(app, ANA)).map(row => row.systolic)).toEqual([166]);
    expect(await health.isHealthConnected()).toBe(false);
  });

  test('tocar duas vezes em entrar não abre dois logins', async () => {
    const app = await start();
    google.next = ANA.email;
    const first = app.state().signIn(never);
    await expect(app.state().signIn(never)).rejects.toThrow('Espere');
    await first;
    expect(google.signIn).toHaveBeenCalledTimes(1);
  });
});

describe('sessão vencida (401)', () => {
  test('pede para entrar de novo sem esconder nada, e a mesma conta continua de onde parou', async () => {
    const app = await start();
    await enter(app, ANA);
    await add(app, 111);
    await waitFor(() => stored(ana).length === 1);
    server.sessions.clear();
    await add(app, 112);
    await waitFor(() => app.state().syncStatus === 'unauthorized');
    expect(app.state()).toMatchObject({ account: ANA, pendingCount: 1 });
    const { dataOwner } = app.state();
    await enter(app, ANA);
    await waitFor(() => stored(ana).length === 2);
    expect([shown(app), app.state().dataOwner]).toEqual([[111, 112], dataOwner]);
  });

  test('entrar com outra conta nesse estado não leva as medições de quem estava', async () => {
    const app = await start();
    await enter(app, ANA);
    server.sessions.clear();
    await add(app, 112);
    await waitFor(() => app.state().syncStatus === 'unauthorized');
    await enter(app, BIA);
    expect([app.state().account, shown(app), stored(bia), stored(ana)]).toEqual([BIA, [], [], []]);
    expect(app.rows(fileOf(app, ANA)).map(row => row.systolic)).toEqual([112]);
  });
});

test('cofre ilegível: o app abre com os dados da conta, pede login e não apaga nada', async () => {
  let app = await start();
  await enter(app, ANA);
  await add(app, 111);
  await waitFor(() => stored(ana).length === 1);
  const { storage, secure } = app;
  const saved = secure.get(SESSION_KEY);
  app = openApp({ ...app, storage, secure });
  app.failSecure = true;
  await app.state().init();
  await waitFor(() => app.state().syncStatus === 'unauthorized');
  expect([shown(app), app.state().account, secure.get(SESSION_KEY)]).toEqual([[111], ANA, saved]);
  app.failSecure = false;
  await app.state().fetchReadings();
  expect(app.state().syncStatus).toBe('ok');
});

describe('app encerrado no meio da troca', () => {
  test.each(['sessão gravada, registro não', 'registro gravado, arquivo não anotado'])('entrando: %s', async moment => {
    const app = await start();
    await add(app, 120);
    // Uma cópia do aparelho no instante da interrupção.
    let frozen;
    const freeze = () => { frozen ??= { ...app, storage: new Map(app.storage), secure: new Map(app.secure) }; };
    app.failStorage = key => {
      if (key !== REGISTRY_KEY) return false;
      if (moment.startsWith('sessão')) freeze();
      else queueMicrotask(freeze);
      return false;
    };
    google.next = ANA.email;
    await app.state().signIn(async () => 'other');
    app.failStorage = null;
    await settled(app);
    await pause();
    const file = moment.startsWith('sessão') ? null : JSON.parse(frozen.storage.get(REGISTRY_KEY)).accounts[ANA.id].file;
    expect(frozen.secure.has(SESSION_KEY)).toBe(true);
    if (file) app.files.get(file).exec("DELETE FROM meta WHERE key = 'account'");

    const reopened = await start(frozen);
    await pause();
    if (!file) {
      expect(reopened.state()).toMatchObject({ account: null, syncStatus: 'idle' });
      expect([shown(reopened), reopened.session()]).toEqual([[120], null]);
    } else {
      expect([reopened.state().account, shown(reopened)]).toEqual([ANA, []]);
    }
    expect(stored(ana)).toEqual([]);
  });

  test('saindo: registro já é do visitante, mas a sessão sobrou', async () => {
    let app = await start();
    await enter(app, ANA);
    app.storage.set(REGISTRY_KEY, JSON.stringify({ ...app.registry(), active: GUEST_FILE }));
    app = await start(app);
    await add(app, 150);
    await pause();
    expect([app.session(), app.state().account, stored(ana)]).toEqual([null, null, []]);
    await waitFor(() => server.sessions.size === 0);
  });
});

test('se o registro se perder, o arquivo da conta não vira dado de visitante', async () => {
  let app = await start();
  await add(app, 120);
  await enter(app, ANA, async () => 'mine');
  app.storage.delete(REGISTRY_KEY);
  app = await start(app);
  await settled(app);
  expect([app.state().account, shown(app), app.state().syncStatus]).toEqual([ANA, [120], 'ok']);
  await app.state().signOut();
  await enter(app, BIA);
  expect([shown(app), stored(bia)]).toEqual([[], []]);
});

test('arquivo de uma conta nunca é aberto em nome de outra', async () => {
  const app = await start();
  await enter(app, ANA);
  await add(app, 111);
  await waitFor(() => stored(ana).length === 1);
  await app.state().signOut();
  const registry = app.registry();
  app.storage.set(REGISTRY_KEY, JSON.stringify({ ...registry, accounts: { [BIA.id]: { ...registry.accounts[ANA.id], email: BIA.email } } }));
  await expect(enter(app, BIA)).rejects.toThrow('Não foi possível entrar');
  expect([app.state().account, app.session(), stored(bia)]).toEqual([null, null, []]);
});

test('o código de acesso da versão antiga é apagado ao abrir', async () => {
  const app = openApp();
  app.storage.set('@pressao_arterial_server_token', 'segredo');
  await app.state().init();
  expect(app.storage.has('@pressao_arterial_server_token')).toBe(false);
});

describe('excluir a conta', () => {
  test('apaga no servidor e o arquivo daqui; o visitante e a outra conta não mudam', async () => {
    const app = await start();
    await add(app, 150);
    await enter(app, BIA, async () => 'other');
    await add(app, 122);
    await waitFor(() => stored(bia).length === 1);
    await app.state().signOut();
    await enter(app, ANA, async () => 'other');
    await add(app, 111);
    await app.state().saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
    const file = fileOf(app, ANA);
    const owner = app.state().dataOwner;
    await app.state().deleteAccount();
    expect([server.people.has(ANA.email), app.files.has(file), fileOf(app, ANA), app.session(), scheduled.size]).toEqual([false, false, undefined, null, 0]);
    expect(app.state()).toMatchObject({ account: null, accountWork: null, reminders: [] });
    expect([shown(app), app.state().dataOwner > owner, app.rows(fileOf(app, BIA)).length]).toEqual([[150], true, 1]);
    expect(app.storage.has('@pressaoviva_exclusao')).toBe(false);
  });

  test('sem rede, com a sessão vencida ou recusada pelo servidor: explica, e nada muda aqui', async () => {
    const app = await start();
    await enter(app, ANA);
    await add(app, 111);
    const fail = async message => {
      await expect(app.state().deleteAccount()).rejects.toThrow(message);
      expect([app.state().account, shown(app), app.state().accountWork]).toEqual([ANA, [111], null]);
      await settled(app);
    };
    serve({});
    await fail('Não deu para confirmar');
    serve({ [url]: server });
    server.before = ({ path }) => (path === '/api/account' ? { status: 404, body: { success: false, error: 'Endereço não encontrado.' } } : null);
    await fail('servidor é antigo');
    server.before = null;
    server.sessions.clear();
    await fail('Entre de novo');
  });

  test('fechado antes de apagar o arquivo, termina na próxima abertura', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let app = await start();
    await enter(app, ANA);
    await add(app, 111);
    const file = fileOf(app, ANA);
    app.failDelete = true;
    await app.state().deleteAccount();
    expect([app.state().account, app.files.has(file)]).toEqual([null, true]);
    app = await start(app);
    expect([app.files.has(file), app.state().account, app.storage.has('@pressaoviva_exclusao')]).toEqual([false, null, false]);
    warn.mockRestore();
  });
});
