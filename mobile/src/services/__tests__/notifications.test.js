// Avisos com o banco real: com o módulo de alarme (Android) e sem ele (expo-notifications).
const { openDevice, ANA } = require('./support/device');

const BIA = { id: '22222222-2222-4222-8222-222222222222', email: 'bia@example.com', name: null };
const SETTINGS = '@pressaoviva_avisos';
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
let scheduled;
let native;

/** O módulo nativo: guarda o plano e a fila, como o de verdade. */
function createAlarm() {
  const alarm = {
    plans: [], actions: [], listener: null, failPlan: false,
    setPlan: jest.fn(async plan => { if (alarm.failPlan) throw new Error('nativo'); alarm.plans.push(plan); }),
    clearPlan: jest.fn(async () => { alarm.plans.push(null); }),
    getActions: jest.fn(async () => [...alarm.actions]),
    ackActions: jest.fn(async upTo => { alarm.actions = alarm.actions.filter(({ seq }) => seq > upTo); }),
    getStatus: jest.fn(async () => ({ exact: true, fullScreen: false, notifications: true, batteryFree: false })),
    ringTest: jest.fn(async () => {}), remindAgain: jest.fn(async () => {}),
    openFullScreenSettings: jest.fn(async () => {}), checkVoice: jest.fn(async () => true),
    addListener: jest.fn((_, listener) => { alarm.listener = listener; }),
  };
  return alarm;
}

function open({ os = 'android', ...options } = {}) {
  const device = openDevice(undefined, options);
  jest.doMock('expo-notifications', () => native);
  const ReactNative = require('react-native');
  ReactNative.Platform.OS = os;
  device.alerts = require('../notifications');
  return device;
}
const remind = (device, extra) => device.local.saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true, ...extra });
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

beforeEach(() => {
  jest.useFakeTimers({ now: at(24, 12), doNotFake: ['setTimeout', 'setImmediate', 'clearTimeout', 'performance', 'queueMicrotask', 'nextTick'] });
  scheduled = new Map();
  native = {
    setNotificationHandler: jest.fn(), setNotificationChannelAsync: jest.fn(async () => {}),
    getPermissionsAsync: jest.fn(async () => ({ granted: true })), requestPermissionsAsync: jest.fn(async () => ({ granted: false })),
    scheduleNotificationAsync: jest.fn(async request => { scheduled.set(request.identifier, request); }),
    cancelScheduledNotificationAsync: jest.fn(async id => { scheduled.delete(id); }),
    getAllScheduledNotificationsAsync: jest.fn(async () => [...scheduled.values()]),
    SchedulableTriggerInputTypes: { DAILY: 'daily', DATE: 'date', WEEKLY: 'weekly' }, AndroidImportance: { HIGH: 4 }, IosAuthorizationStatus: { PROVISIONAL: 3 },
  };
});
afterEach(() => jest.useRealTimers());

describe('com o módulo de alarme', () => {
  test('manda o plano da conta em uso, só quando muda, e a dose marcada entra nele', async () => {
    const alarm = createAlarm();
    const device = open({ alarm });
    const { id, key } = await remind(device);
    await device.alerts.updateAlerts();
    expect(alarm.plans).toEqual([expect.objectContaining({
      owner: ANA.id, snoozeMinutes: 10, entries: [expect.objectContaining({ id: key, mode: 'alarm', doneDays: [], openUrl: 'pressaoarterial://' })],
    })]);
    await device.alerts.updateAlerts();
    expect(alarm.plans).toHaveLength(1);
    await device.local.markDose(id, 'skipped', new Date());
    // Várias mudanças seguidas viram um agendamento só.
    await Promise.all([device.alerts.updateAlerts(), device.alerts.updateAlerts(), device.alerts.updateAlerts()]);
    expect(alarm.plans).toHaveLength(2);
    expect(alarm.plans[1].entries[0].doneDays).toEqual(['2026-12-24']);
    await device.alerts.updateAlerts({ force: true });
    expect(alarm.plans).toHaveLength(3);
  });

  test('lembrar de novo: cada dose no seu dia, com o tempo escolhido', async () => {
    jest.setSystemTime(at(25, 0, 30));
    const alarm = createAlarm();
    const { alerts } = open({ alarm });
    await alerts.saveAlertSettings({ snoozeMinutes: 15 });
    // À 0h30, a das 23h é de ontem e a de 0h é de hoje.
    expect(await alerts.remindAgain([{ key: 'a', hour: 23 }, { key: 'b', hour: 0 }])).toEqual(at(25, 0, 45));
    expect(alarm.remindAgain.mock.calls).toEqual([[['a'], '2026-12-24'], [['b'], '2026-12-25']]);
    alarm.remindAgain.mockRejectedValueOnce(new Error('nativo'));
    await expect(alerts.remindAgain([{ key: 'a', hour: 23 }])).rejects.toThrow('Não foi possível lembrar de novo. Tente outra vez.');
  });

  test('migração: herda o que estava ligado e só cancela os antigos depois que o módulo aceita', async () => {
    for (const identifier of ['reading-evening', 'medication-3', 'de-outro']) scheduled.set(identifier, { identifier });
    const alarm = createAlarm();
    const device = open({ alarm });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    alarm.failPlan = true;
    await device.alerts.updateAlerts();
    expect(scheduled.size).toBe(3);
    alarm.failPlan = false;
    await device.alerts.updateAlerts();
    expect([...scheduled.keys()]).toEqual(['de-outro']);
    expect(alarm.plans[0].entries.map(entry => entry.id)).toEqual(['measure-evening']);
    expect(await device.alerts.getAlertSettings()).toMatchObject({ morning: { enabled: false }, evening: { enabled: true, hour: 20 } });
    warn.mockRestore();
  });

  test('"Tomei" no alarme: grava com a hora e o dia dele, avisa a tela e só então limpa a fila', async () => {
    const alarm = createAlarm();
    const device = open({ alarm });
    const { key } = await remind(device, { hour: 23 });
    const marked = jest.fn();
    device.alerts.watchAlarm(marked);
    alarm.actions = [{ seq: 4, owner: ANA.id, id: key, day: '2026-12-23', action: 'taken', at: at(24, 0, 20).toISOString() }];
    alarm.ackActions.mockRejectedValueOnce(new Error('fechou'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    alarm.listener();
    await settle();
    const marks = await device.local.getDoseMarks();
    expect(marks).toEqual([expect.objectContaining({ day: '2026-12-23', at: at(24, 0, 20).toISOString(), status: 'taken' })]);
    expect(alarm.plans.at(-1).entries[0].doneDays).toEqual(['2026-12-23']);
    // A fila não foi limpa: a pessoa desfez no app, e reler não pode marcar de novo.
    await device.local.markDose((await device.local.getReminders())[0].id, null, at(24, 1));
    alarm.listener();
    await settle();
    expect(await device.local.getDoseMarks()).toEqual([]);
    expect([alarm.actions, marked.mock.calls.length]).toEqual([[], 1]);
    warn.mockRestore();
  });

  test('ações de outra conta esperam por ela, sem perder nem repetir; as de conta excluída saem', async () => {
    const device = open({ guest: true });
    const { local } = device;
    device.storage.set('@pressao_arterial_arquivos', JSON.stringify({
      active: 'bp-monitor.db', guest: 'bp-monitor.db', accounts: { [BIA.id]: { file: 'bp-monitor-bia.db', email: BIA.email, name: null } },
    }));
    const { key } = await remind(device);
    const action = (seq, owner, day) => ({ seq, owner, id: key, day: `2026-12-${day}`, at: at(24, 11).toISOString() });
    expect(await local.applyDoseActions([action(1, 'conta-excluida', '20'), action(2, BIA.id, '21'), action(3, 'guest', '22')])).toEqual({ changed: true, settledUpTo: 1 });
    expect((await local.getDoseMarks()).map(mark => mark.day)).toEqual(['2026-12-22']);
    expect(await local.applyDoseActions([action(2, BIA.id, '21'), action(3, 'guest', '22'), action(4, 'guest', '23')])).toEqual({ changed: true, settledUpTo: 0 });
    // Quando a Bia aplicar a dela, o resto da fila já consta como gravado.
    expect(await local.applyDoseActions([action(3, 'guest', '22'), action(4, 'guest', '23')])).toEqual({ changed: false, settledUpTo: 4 });
    // Reinstalado, o mesmo número com outro conteúdo é outra ação.
    expect(await local.applyDoseActions([action(3, 'guest', '24')])).toEqual({ changed: true, settledUpTo: 3 });
  });

  test('pular depois de tocar em "Tomei" vale mais; lembrete desconhecido não vira dose', async () => {
    const { local } = open({ alarm: createAlarm() });
    const { id, key } = await remind({ local });
    await local.markDose(id, 'skipped', at(24, 11));
    const action = (seq, reminder, hour) => ({ seq, owner: ANA.id, id: reminder, day: '2026-12-24', at: at(24, hour).toISOString() });
    expect(await local.applyDoseActions([action(1, key, 10), action(2, 'sumiu', 10)])).toEqual({ changed: false, settledUpTo: 2 });
    expect(await local.applyDoseActions([action(3, key, 12)])).toEqual({ changed: true, settledUpTo: 3 });
    expect((await local.getDoseMarks()).map(mark => mark.status)).toEqual(['taken']);
  });

  test('antes de trocar de conta: cala, e grava o que ela já tinha marcado', async () => {
    const alarm = createAlarm();
    const device = open({ alarm });
    const { key } = await remind(device);
    alarm.actions = [{ seq: 1, owner: ANA.id, id: key, day: '2026-12-24', at: at(24, 11).toISOString() }];
    await device.alerts.cancelAlerts();
    expect([alarm.plans, await device.local.getDosesTaken()]).toEqual([[null], 1]);
    alarm.clearPlan.mockRejectedValueOnce(new Error('nativo'));
    await expect(device.alerts.cancelAlerts()).rejects.toThrow('Não foi possível desligar');
  });

  test('ajustes: pede permissão só ao ligar, reagenda, e volta atrás se falhar', async () => {
    const alarm = createAlarm();
    const { alerts, storage } = open({ alarm });
    native.getPermissionsAsync.mockResolvedValue({ granted: false });
    expect(await alerts.saveAlertSettings({ hideNames: true, snoozeMinutes: 7 })).toMatchObject({ hideNames: true, snoozeMinutes: 10 });
    expect(native.requestPermissionsAsync).not.toHaveBeenCalled();
    await expect(alerts.saveAlertSettings({ morning: { enabled: true, hour: 7, minute: 30 } })).rejects.toThrow('Ative as notificações');
    native.getPermissionsAsync.mockResolvedValue({ granted: true });
    await alerts.saveAlertSettings({ morning: { enabled: true, hour: 7, minute: 30 }, measurementAlarm: true });
    expect(alarm.plans.at(-1)).toMatchObject({ hideNames: true, entries: [{ id: 'measure-morning', hour: 7, minute: 30, mode: 'alarm' }] });
    // Quem atualiza o app tem ajustes sem a voz: ela começa desligada.
    expect(alarm.plans.at(-1).voice).toBe(false);
    await alerts.saveAlertSettings({ voice: true });
    expect(alarm.plans.at(-1).voice).toBe(true);
    expect(await alerts.hasVoice()).toBe(true);
    alarm.checkVoice.mockRejectedValueOnce(new Error('nativo'));
    expect(await alerts.hasVoice()).toBe(false);
    alarm.failPlan = true;
    await expect(alerts.saveAlertSettings({ snoozeMinutes: 30 })).rejects.toThrow('Não foi possível mudar os avisos');
    expect(JSON.parse(storage.get(SETTINGS)).snoozeMinutes).toBe(10);
    expect(await alerts.getReminderState()).toEqual({ morning: true, evening: false, permission: true, fullScreen: false, exact: true, batteryFree: false });
    await alerts.testAlarm();
    expect(alarm.ringTest).toHaveBeenCalledWith(5);
    expect(alerts.isAlarmSupported()).toBe(true);
  });
});

describe('sem o módulo', () => {
  test('todo dia vira um aviso; dias da semana, um por dia; terminado ou desligado sai', async () => {
    const device = open({ os: 'ios' });
    const daily = await remind(device, { plan: { dose: '1 comprimido' } });
    const weekly = await remind(device, { name: 'Varfarina', plan: { weekdays: 0b0001010 } });
    await device.alerts.saveAlertSettings({ evening: { enabled: true, hour: 21, minute: 15 } });
    await device.alerts.updateAlerts();
    expect([...scheduled.values()].map(({ identifier, trigger }) => [identifier, trigger.type, trigger.weekday, trigger.hour, trigger.minute]).sort()).toEqual([
      [`medication-${daily.key}`, 'daily', undefined, 8, 0], [`medication-${weekly.key}-1`, 'weekly', 2, 8, 0], [`medication-${weekly.key}-3`, 'weekly', 4, 8, 0],
      ['reading-evening', 'daily', undefined, 21, 15],
    ].sort());
    expect(scheduled.get(`medication-${daily.key}`).content).toMatchObject({ title: 'Hora do remédio', body: 'Losartana, 1 comprimido. Depois de tomar, marque no app.' });

    // Só o que mudou é refeito, inclusive como o iOS devolve os que já existem.
    scheduled.get(`medication-${weekly.key}-3`).trigger = { type: 'calendar', dateComponents: { weekday: 4, hour: 8, minute: 0 } };
    native.scheduleNotificationAsync.mockClear();
    await device.local.saveReminder({ id: daily.id, minute: 30 });
    await device.alerts.updateAlerts();
    expect(native.scheduleNotificationAsync.mock.calls.map(([item]) => item.identifier)).toEqual([`medication-${daily.key}`]);

    await device.local.saveReminder({ id: weekly.id, plan: { endsOn: '2026-12-23' } });
    await device.local.saveReminder({ id: daily.id, enabled: false });
    await device.alerts.updateAlerts();
    expect([...scheduled.keys()]).toEqual(['reading-evening']);
  });

  test('em outro fuso, os avisos com data são refeitos para a mesma hora do relógio', async () => {
    const device = open({ os: 'ios' });
    await remind(device, { plan: { everyDays: 3, cycleStart: '2026-12-24' } });
    await device.alerts.updateAlerts();
    const before = [...scheduled.keys()].filter(id => id.startsWith('medication-'));
    // O relógio do aparelho anda 3 horas: 8h no fuso novo é outro instante.
    const shift = 3 * 3600_000;
    const { getTimezoneOffset, getTime } = Date.prototype;
    const offset = jest.spyOn(Date.prototype, 'getTimezoneOffset').mockImplementation(function () { return getTimezoneOffset.call(this) - 180; });
    const time = jest.spyOn(Date.prototype, 'getTime').mockImplementation(function () { return getTime.call(this) - (this.getHours() === 8 ? shift : 0); });
    try {
      await device.alerts.updateAlerts();
    } finally {
      offset.mockRestore();
      time.mockRestore();
    }
    const after = [...scheduled.keys()].filter(id => id.startsWith('medication-'));
    expect(after).toHaveLength(before.length);
    expect(after.filter(id => before.includes(id))).toEqual([]);
  });

  test('a cada 3 dias: agenda as próximas com data, renova a cada dia e não refaz as certas', async () => {
    const device = open({ os: 'ios' });
    const { id, key } = await remind(device, { plan: { everyDays: 3, cycleStart: '2026-12-24' } });
    const dates = () => [...scheduled.values()].map(({ trigger }) => trigger.date).sort((a, b) => a - b);
    await device.alerts.updateAlerts();
    expect(dates()).toEqual([27, 30, 33, 36, 39].map(day => at(day, 8)));
    expect(scheduled.get(`medication-${key}-${at(27, 8).getTime()}`).trigger).toMatchObject({ type: 'date' });
    // O plano é o mesmo, mas o dia virou e o primeiro já tocou: só falta um.
    scheduled.delete(`medication-${key}-${at(27, 8).getTime()}`);
    native.scheduleNotificationAsync.mockClear();
    jest.setSystemTime(at(27, 9));
    await device.alerts.updateAlerts();
    await device.alerts.updateAlerts();
    expect([native.scheduleNotificationAsync.mock.calls.length, native.cancelScheduledNotificationAsync.mock.calls.length, dates().at(-1)]).toEqual([1, 0, at(42, 8)]);
    // Tomou antes da hora: aquele aviso sai.
    jest.setSystemTime(at(30, 7));
    await device.local.markDose(id, 'taken', at(30, 7));
    await device.alerts.updateAlerts();
    expect(dates()[0]).toEqual(at(33, 8));
    await device.local.saveReminder({ id, hour: 9 });
    await device.alerts.updateAlerts();
    expect(dates().map(date => date.getHours())).toEqual([9, 9, 9, 9, 9]);
    await device.local.saveReminder({ id, plan: { endsOn: '2027-01-02' } });
    await device.alerts.updateAlerts();
    expect(dates()).toEqual([at(33, 9)]);
    await device.local.saveReminder({ id, plan: { everyDays: null, cycleStart: null, endsOn: null } });
    await device.alerts.updateAlerts();
    expect([...scheduled.values()].map(({ identifier, trigger }) => [identifier, trigger.type])).toEqual([[`medication-${key}`, 'daily']]);
  });

  test('nome escondido, e trocar de conta mantém só os avisos de medir', async () => {
    const device = open({ os: 'ios' });
    const { key } = await remind(device);
    await device.alerts.saveAlertSettings({ morning: { enabled: true, hour: 8, minute: 0 }, hideNames: true });
    expect(scheduled.get(`medication-${key}`).content.body).toBe('Depois de tomar, marque no app.');
    await device.alerts.cancelAlerts();
    expect([...scheduled.keys()]).toEqual(['reading-morning']);
  });

  test('um aviso que falha não deixa os outros sem agendar, e atualizar nunca pede permissão', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const device = open({ os: 'ios' });
    await remind(device);
    await remind(device, { name: 'Metformina' });
    native.scheduleNotificationAsync.mockRejectedValueOnce(new Error('denied'));
    await device.alerts.updateAlerts();
    expect(scheduled.size).toBe(1);
    native.scheduleNotificationAsync.mockRejectedValueOnce(new Error('denied'));
    await expect(device.alerts.updateAlerts({ strict: true })).rejects.toThrow('Não foi possível agendar');
    await device.alerts.updateAlerts();
    expect(scheduled.size).toBe(2);
    scheduled.clear();
    native.getPermissionsAsync.mockResolvedValue({ granted: false });
    await device.alerts.updateAlerts({ force: true });
    expect([scheduled.size, native.requestPermissionsAsync.mock.calls.length]).toEqual([0, 0]);
    // Permissão liberada: agenda, mesmo sem mudança nos lembretes.
    native.getPermissionsAsync.mockResolvedValue({ granted: true });
    await device.alerts.updateAlerts();
    expect(scheduled.size).toBe(2);
    warn.mockRestore();
  });

  test('o aviso aparece com o app aberto e há um canal no Android', async () => {
    const { alerts } = open();
    await alerts.configureNotifications();
    const [{ handleNotification }] = native.setNotificationHandler.mock.calls[0];
    expect(await handleNotification()).toMatchObject({ shouldShowBanner: true, shouldShowList: true });
    expect(native.setNotificationChannelAsync).toHaveBeenCalledWith('readings', expect.objectContaining({ importance: 4 }));
    await alerts.testAlarm();
    expect(native.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({ trigger: { channelId: 'readings' } }));
  });

  test('pedir permissão distingue recusar agora de já estar bloqueado', async () => {
    const { alerts } = open();
    native.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    expect(await alerts.askPermission()).toBe('denied');
    native.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    expect(await alerts.askPermission()).toBe('blocked');
    native.requestPermissionsAsync.mockResolvedValue({ granted: true });
    expect(await alerts.askPermission()).toBe('granted');
  });

  test('na web nada lança e nada é prometido', async () => {
    const device = open({ os: 'web' });
    await remind(device);
    await device.alerts.configureNotifications();
    await device.alerts.requirePermission();
    await device.alerts.saveAlertSettings({ morning: { enabled: true, hour: 8, minute: 0 } });
    await device.alerts.cancelAlerts();
    expect(await device.alerts.requestPermissions()).toBe(false);
    expect(await device.alerts.getReminderState()).toMatchObject({ morning: false, evening: false, permission: false });
    expect(native.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
