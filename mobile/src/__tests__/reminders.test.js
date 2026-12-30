// Lembrete, Remédios, Alarmes e avisos e a conferência do alarme, com serviços simulados.
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  const router = { push: jest.fn(), dismissTo: jest.fn(), navigate: jest.fn() };
  const params = {};
  const navigation = { dispatch: jest.fn() };
  return { router, params, navigation, useRouter: () => router, useNavigation: () => navigation, useLocalSearchParams: () => params, useFocusEffect: effect => useEffect(effect, [effect]) };
});
const mockGuard = {};
jest.mock('expo-router/react-navigation', () => ({ usePreventRemove: (active, callback) => Object.assign(mockGuard, { active, callback }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));
jest.mock('@/services/notifications', () => ({
  SNOOZE_OPTIONS: [5, 10, 15, 30], isAlarmSupported: jest.fn(), getReminderState: jest.fn(), getAlertSettings: jest.fn(), saveAlertSettings: jest.fn(),
  askPermission: jest.fn(), openFullScreenSettings: jest.fn(async () => {}), openExactAlarmSettings: jest.fn(async () => {}),
  requirePermission: jest.fn(async () => {}), requestBatteryExemption: jest.fn(async () => {}), testAlarm: jest.fn(async () => {}), hasVoice: jest.fn(async () => true), openVoiceSettings: jest.fn(async () => {}), remindAgain: jest.fn(),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { AppState, Linking } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const { router, params, navigation } = require('expo-router');
const { showToast } = require('@/components/ui/snackbar');
const notifications = require('@/services/notifications');
const store = require('@/store/useAppStore').default;
const { dayKey } = require('@/lib/dates');
const { confirm } = require('@/lib/confirm');
const { AlarmCheck } = require('@/components/settings/alarm-check');
const { maskDate, parseDate } = require('@/components/settings/reminder-model');
const { DoseRow } = require('@/components/settings/dose-row');
const { NowCard } = require('@/components/home/now-card');
const AlertsScreen = require('../app/(profile)/alertas').default;
const MedicationsScreen = require('../app/(remedios)/remedios').default;
const TimesScreen = require('../app/(profile)/horarios').default;
const ReminderScreen = require('../app/(remedios)/remedio').default;

const PLAN = { dose: null, weekdays: 127, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1, everyDays: null, cycleStart: null };
const losartana = { id: 7, key: 'k7', name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: PLAN };
const FREE = { morning: false, evening: false, permission: true, fullScreen: true, exact: true, batteryFree: true };
const SETTINGS = { morning: { enabled: false, hour: 8, minute: 0 }, evening: { enabled: true, hour: 20, minute: 0 }, measurementAlarm: false, hideNames: false, voice: false, snoozeMinutes: 10 };
const doseOf = (reminder, extra) => ({ ...reminder, takenAt: null, skippedAt: null, skipReason: null, left: null, ...extra });
const today = () => dayKey(new Date());
/** O mesmo remédio em vários horários: ids 7, 8, 9… e keys k7, k8, k9… */
const several = (hours, plan, extra) => hours.map((hour, index) => ({ ...losartana, id: 7 + index, key: `k${7 + index}`, hour, plan: { ...PLAN, ...plan }, ...extra }));
/** Só o relógio é simulado: sexta, 25/12/2026. */
const freeze = (hour, minute = 0) => jest.useFakeTimers({
  now: new Date(2026, 11, 25, hour, minute),
  doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
    'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
});

const by = (role, name) => rntl.screen.getByRole(role, { name });
const tap = (role, name) => fireEvent.press(by(role, name));
const press = name => tap('button', name);
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const seen = text => rntl.screen.queryByText(text) !== null;
const missing = (role, name) => rntl.screen.queryByRole(role, { name }) === null;
const open = async Screen => {
  await render(React.createElement(Screen));
  await act(async () => {});
};
const save = () => store.getState().saveTreatment;
const remove = () => store.getState().deleteTreatment;
const lastToast = () => showToast.mock.lastCall[0].message;

let appState;
beforeEach(() => {
  jest.clearAllMocks();
  delete params.id;
  appState = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    appState.push(listener);
    return { remove() {} };
  });
  jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  notifications.isAlarmSupported.mockReturnValue(true);
  notifications.getReminderState.mockResolvedValue(FREE);
  notifications.getAlertSettings.mockResolvedValue(SETTINGS);
  notifications.saveAlertSettings.mockImplementation(async change => ({ ...SETTINGS, ...change }));
  store.setState({
    account: null, dataOwner: 0, medications: ['Losartana', 'Outro'], reminders: [], doses: [], loading: false, loadError: null, today: today(),
    fetchReadings: jest.fn(async () => {}), saveTreatment: jest.fn(async () => {}), deleteTreatment: jest.fn(async () => {}), asNeeded: [], intakes: [],
    markDose: jest.fn(async () => {}), loadDoseMarks: jest.fn(async () => []), restoreReminders: jest.fn(async () => {}),
  }, true);
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('datas digitadas', () => {
  expect(['3', '311', '31122027', '31/1'].map(maskDate)).toEqual(['3', '31/1', '31/12/2027', '31/1']);
  expect([parseDate('31/12/2027'), parseDate('31/02/2027'), parseDate('1/2/27'), parseDate('')]).toEqual(['2027-12-31', null, null, null]);
});

describe('novo remédio', () => {
  const EVENING = 'À noite, 20:00';
  const MORNING = 'De manhã, 08:00';
  const toTimes = async () => {
    await open(ReminderScreen);
    await press('Losartana');
    await press('Continuar');
  };
  /** Até o último passo, com estes horários prontos e, se houver, um digitado. */
  const start = async (times = [EVENING], typed = null) => {
    await toTimes();
    for (const time of times) await tap('checkbox', time);
    if (typed) {
      await press('Outro horário');
      await type('Hora', typed[0]);
      await type('Minutos', typed[1]);
    }
    await press('Continuar');
  };
  const interval = async (hours, hour, minute = '00') => {
    await tap('radio', 'De tantas em tantas horas');
    await tap('radio', `${hours} horas`);
    await type('Hora, primeira dose do dia', hour);
    await type('Minutos, primeira dose do dia', minute);
  };
  const BASIC = { reminders: [], name: 'Losartana', enabled: true, times: [{ hour: 20, minute: 0 }] };

  test('três passos, um assunto em cada um; voltar não perde o que foi escolhido', async () => {
    await open(ReminderScreen);
    expect(seen('Passo 1 de 3') && seen('Qual é o remédio?')).toBe(true);
    expect(mockGuard.active).toBe(false);
    await press('Continuar');
    expect(seen('Digite o nome do remédio.')).toBe(true);
    await type('Escreva o nome', ' losartána ');
    await press('Continuar');
    expect(seen('Passo 2 de 3')).toBe(true);
    await press('Continuar');
    expect(seen('Escolha pelo menos um horário.')).toBe(true);
    await tap('checkbox', EVENING);
    await tap('checkbox', 'No almoço, 12:00');
    await press('Continuar');
    // O nome que já está na lista vale como está lá.
    expect(seen('Passo 3 de 3') && seen('Por quanto tempo?') && seen('Losartana') && seen('Todos os dias, às 12:00 e 20:00')).toBe(true);
    expect(by('radio', 'Sem data para acabar')).toBeChecked();
    expect(mockGuard.active).toBe(true);
    await act(async () => mockGuard.callback({ data: { action: 'voltar' } }));
    expect(navigation.dispatch).not.toHaveBeenCalled();
    expect(by('checkbox', EVENING)).toBeChecked();
    await press('Continuar');
    await press('Salvar');
    // Uma gravação só, com todos os horários.
    expect(save().mock.calls).toEqual([[{ ...BASIC, times: [{ hour: 12, minute: 0 }, { hour: 20, minute: 0 }] }]]);
    // Depois de salvar, a tela pode sair.
    mockGuard.callback({ data: { action: 'sair' } });
    expect(navigation.dispatch).toHaveBeenCalledWith('sair');
  });

  test('o básico basta, e o texto diz o que foi salvo', async () => {
    await start();
    expect(missing('radio', 'Todos os dias')).toBe(true);
    await press('Salvar');
    expect(save().mock.calls).toEqual([[BASIC]]);
    expect(lastToast()).toBe('Remédio salvo. Alarme às 20:00, todos os dias.');
    expect(router.dismissTo).toHaveBeenCalledWith('/(remedios)/remedios');
  });

  describe('de tantas em tantas horas', () => {
    test('preenche os horários, diz quais são e segue o que mudar', async () => {
      await toTimes();
      await tap('radio', 'De tantas em tantas horas');
      expect(rntl.screen.getAllByRole('radio').map(({ props }) => props.accessibilityLabel).slice(2)).toEqual(['4 horas', '6 horas', '8 horas', '12 horas', '24 horas']);
      await press('Continuar');
      expect(seen('Escolha de quantas em quantas horas.') && seen('De 0 a 23.')).toBe(true);
      await interval(8, '6');
      const result = rntl.screen.getByText('Você vai tomar às 06:00, 14:00 e 22:00.');
      expect(result.props.accessibilityLiveRegion).toBe('polite');
      await tap('radio', '24 horas');
      expect(seen('Você vai tomar às 06:00.')).toBe(true);
      // Um horário de madrugada aparece como os outros.
      await interval(6, '9', '30');
      expect(seen('Você vai tomar às 03:30, 09:30, 15:30 e 21:30.')).toBe(true);
      await tap('radio', '8 horas');
      await type('Hora, primeira dose do dia', '6');
      await type('Minutos, primeira dose do dia', '0');
      await press('Continuar');
      expect(seen('De 8 em 8 horas: 06:00, 14:00 e 22:00')).toBe(true);
      await press('Salvar');
      expect(save()).toHaveBeenCalledWith({ ...BASIC, times: [6, 14, 22].map(hour => ({ hour, minute: 0 })) });
    });

    test('voltar aos horários fixos vale o que está neles', async () => {
      await toTimes();
      await tap('checkbox', EVENING);
      await interval(4, '1');
      expect(seen('Você vai tomar às 01:00, 05:00, 09:00, 13:00, 17:00 e 21:00.')).toBe(true);
      await tap('radio', 'Horários fixos');
      expect(by('checkbox', EVENING)).toBeChecked();
      await press('Continuar');
      expect(seen('Todos os dias, às 20:00')).toBe(true);
    });
  });

  describe('por quanto tempo', () => {
    test('alguns dias: o último dia e o total de doses, mesmo começando à tarde', async () => {
      freeze(15);
      await toTimes();
      await interval(8, '6');
      await press('Continuar');
      await tap('radio', 'Por alguns dias');
      await press('Salvar');
      expect(seen('Digite um número inteiro, de 1 a 999.')).toBe(true);
      await type('Quantos dias?', '7');
      // 22:00 de hoje a 31/12; 06:00 e 14:00 de amanhã a 01/01.
      expect(rntl.screen.getByText('21 doses, até 01/01/2027').props.accessibilityLiveRegion).toBe('polite');
      await press('Salvar');
      expect(save()).toHaveBeenCalledWith({ ...BASIC, times: [6, 14, 22].map(hour => ({ hour, minute: 0 })), days: 7 });
      expect(lastToast()).toBe('Remédio salvo. Alarme às 06:00, 14:00 e 22:00, todos os dias, até 01/01/2027.');
    });

    test('até uma data, com as doses que cabem; o plural é certo', async () => {
      freeze(15);
      await start([MORNING, EVENING]);
      await tap('radio', 'Até uma data');
      await type('Último dia', '27122026');
      // Hoje só a das 20:00; depois, duas por dia.
      expect(seen('5 doses, até 27/12/2026')).toBe(true);
      await type('Último dia', '25122026');
      expect(seen('1 dose, até 25/12/2026')).toBe(true);
      await type('Último dia', '31129999');
      expect(seen('Até 31/12/9999')).toBe(true);
      await type('Último dia', '27122026');
      await press('Salvar');
      expect(save().mock.calls[0][0].plan).toEqual({ endsOn: '2026-12-27' });
    });

    test('data impossível, já passada, ou tempo sem nenhuma dose', async () => {
      freeze(7);
      await start([MORNING]);
      await tap('radio', 'Até uma data');
      await type('Último dia', '31022027');
      await press('Salvar');
      expect(seen(/^Digite uma data que exista/)).toBe(true);
      await type('Último dia', '01012020');
      await press('Salvar');
      expect(seen(/^Até essa data não há mais/)).toBe(true);
      await tap('radio', 'Por alguns dias');
      await type('Quantos dias?', '2');
      await press(/^Mais opções/);
      await tap('radio', 'Dias da semana');
      await tap('checkbox', 'Segunda');
      await press('Salvar');
      expect(seen(/^Nesse tempo não há nenhuma dose/)).toBe(true);
      expect(save()).not.toHaveBeenCalled();
    });
  });

  describe('dias', () => {
    const cycle = async (kind, now = 7) => {
      freeze(now);
      await start([MORNING]);
      await press(/^Mais opções/);
      await tap('radio', kind);
    };
    const planOf = () => save().mock.lastCall[0].plan;

    test('dia sim, dia não, a partir de hoje', async () => {
      await cycle('Dia sim, dia não');
      expect(by('radio', 'Hoje')).toBeChecked();
      expect(seen('Dia sim, dia não, às 08:00') && seen('Primeira dose: hoje')).toBe(true);
      await press('Salvar');
      expect(planOf()).toEqual({ everyDays: 2, cycleStart: '2026-12-25' });
      expect(lastToast()).toBe('Remédio salvo. Alarme às 08:00, dia sim, dia não.');
    });

    test('se o horário de hoje já passou, começa amanhã', async () => {
      await cycle('Dia sim, dia não', 9);
      expect(missing('radio', 'Hoje') && seen('Primeira dose: amanhã')).toBe(true);
      expect(by('radio', 'Amanhã')).toBeChecked();
      await press('Salvar');
      expect(planOf()).toEqual({ everyDays: 2, cycleStart: '2026-12-26' });
    });

    test('a hora passou com a tela aberta: pede outro dia em vez de pular a dose', async () => {
      await cycle('Dia sim, dia não');
      jest.setSystemTime(new Date(2026, 11, 25, 9));
      await press('Salvar');
      expect(seen('Os horários de hoje já passaram. Escolha amanhã ou outra data.')).toBe(true);
      expect(save()).not.toHaveBeenCalled();
    });

    test('a cada X dias, com outra data e duração', async () => {
      await cycle('A cada X dias');
      await type('De quantos em quantos dias?', '1');
      await tap('radio', 'Outra data');
      await press('Salvar');
      expect(seen('Digite um número inteiro, de 2 a 90.') && seen(/^Digite uma data que exista/)).toBe(true);
      await type('De quantos em quantos dias?', '3');
      await type('Data da próxima dose', '24122026');
      await press('Salvar');
      expect(seen('Essa data já passou.')).toBe(true);
      await type('Data da próxima dose', '30122026');
      await tap('radio', 'Por alguns dias');
      await type('Quantos dias?', '10');
      // 30/12, 02/01, 05/01 e 08/01.
      expect(seen('A cada 3 dias, às 08:00') && seen('Primeira dose: 30/12/2026') && seen('4 doses, até 08/01/2027')).toBe(true);
      await press('Salvar');
      expect(save().mock.lastCall[0]).toMatchObject({ days: 10, plan: { everyDays: 3, cycleStart: '2026-12-30' } });
    });

    test('dias da semana: pelo menos um, e o erro abre a parte recolhida', async () => {
      await cycle('Dias da semana');
      await press(/^Mais opções/);
      await press('Salvar');
      expect(seen('Escolha pelo menos um dia.')).toBe(true);
      await tap('checkbox', 'Segunda');
      await tap('checkbox', 'Quarta');
      await press('Salvar');
      expect(planOf()).toEqual({ weekdays: 0b1010 });
      expect(lastToast()).toBe('Remédio salvo. Alarme às 08:00, seg. e qua.');
    });
  });

  test('dose, tipo de aviso e um estoque só para todos os horários', async () => {
    await start([MORNING, EVENING]);
    await press(/^Mais opções/);
    await tap('radio', 'Notificação comum');
    await type('Dose (opcional)', ' 1  comprimido ');
    await type('Quantos comprimidos tenho (opcional)', '30');
    await type('Quantos por dose', '0');
    await press('Salvar');
    expect(seen('Digite um número inteiro, de 1 a 20.')).toBe(true);
    await type('Quantos por dose', '2');
    await press('Salvar');
    expect(save().mock.calls).toEqual([[{
      ...BASIC, times: [{ hour: 8, minute: 0 }, { hour: 20, minute: 0 }], plan: { dose: '1 comprimido', alarm: false, stock: 30, units: 2 },
    }]]);
    expect(lastToast()).toBe('Remédio salvo. Aviso às 08:00 e 20:00, todos os dias.');
  });

  test('sem aviso', async () => {
    await start();
    await press(/^Mais opções/);
    await tap('radio', 'Sem aviso');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ ...BASIC, enabled: false });
    expect(lastToast()).toBe('Remédio salvo, sem aviso.');
  });

  test('sem alarme no aparelho, não oferece nem promete', async () => {
    notifications.isAlarmSupported.mockReturnValue(false);
    await start();
    await press(/^Mais opções/);
    expect(missing('radio', 'Alarme em tela cheia')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith(BASIC);
    expect(lastToast()).toBe('Remédio salvo. Aviso às 20:00, todos os dias.');
  });

  test('falta liberar a tela cheia: o texto diz', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, fullScreen: false });
    await start();
    await press('Salvar');
    expect(lastToast()).toMatch(/Falta liberar o alarme neste aparelho\.$/);
  });

  test('a falha é dita, nada foi salvo, e tentar de novo manda tudo outra vez', async () => {
    await start([MORNING], ['20', '30']);
    save().mockRejectedValueOnce(new Error('Não gravou.'));
    await press('Salvar');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Não gravou.' });
    expect(router.dismissTo).not.toHaveBeenCalled();
    await press('Salvar');
    expect(save().mock.calls[1]).toEqual(save().mock.calls[0]);
    expect(router.dismissTo).toHaveBeenCalled();
  });

  test('avisos bloqueados: explica e deixa salvar sem aviso', async () => {
    await start();
    notifications.getReminderState.mockResolvedValue({ ...FREE, permission: false });
    save().mockRejectedValueOnce(new Error('negada'));
    await press('Salvar');
    expect(seen(/^O remédio ainda não foi salvo\./)).toBe(true);
    await press('Salvar sem aviso');
    expect(save()).toHaveBeenLastCalledWith({ ...BASIC, enabled: false });
  });

  test('horário repetido no formulário não é salvo', async () => {
    await start([MORNING], ['8', '0']);
    expect(seen('O horário 08:00 está repetido.') && seen('Passo 2 de 3')).toBe(true);
    expect(save()).not.toHaveBeenCalled();
  });

  test('o mesmo horário em outros dias é outro cadastro', async () => {
    freeze(7);
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, everyDays: 2, cycleStart: '2026-12-25' } }] });
    await start([MORNING]);
    await press('Salvar');
    expect(seen('Losartana das 08:00 já está na sua lista.')).toBe(true);
    // Uma dose em um dia, outra dose no seguinte.
    await press(/^Mais opções/);
    await tap('radio', 'Dia sim, dia não');
    await press('Salvar');
    expect(save()).not.toHaveBeenCalled();
    await tap('radio', 'Amanhã');
    await press('Salvar');
    expect(save()).toHaveBeenCalledTimes(1);
  });
});

describe('editar remédio', () => {
  beforeEach(() => { params.id = '7'; });
  const EIGHT = [6, 14, 22];
  const show = async reminders => {
    store.setState({ reminders });
    await open(ReminderScreen);
  };
  const sync = reminders => act(async () => store.setState({ reminders }));
  const value = label => rntl.screen.getByLabelText(label).props.value;

  test('o plano mudado em outro aparelho é avisado, e só vai o que a pessoa mexeu', async () => {
    await show([losartana]);
    await press(/^Mais opções/);
    await type('Dose (opcional)', '2 comprimidos');
    // O próprio cálculo de `since` não é uma mudança que a pessoa veja.
    await sync([{ ...losartana, plan: { ...PLAN, since: '2026-01-01' } }]);
    expect(seen('Este remédio mudou em outro aparelho')).toBe(false);
    await sync([{ ...losartana, plan: { ...PLAN, weekdays: 0b10, alarm: false } }]);
    expect(seen('Este remédio mudou em outro aparelho')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ reminders: [7], plan: { dose: '2 comprimidos' } });
    expect(lastToast()).toBe('Remédio salvo. Aviso às 08:00, só segunda.');
  });

  test('um formulário para todos os horários: muda um, tira outro e acrescenta', async () => {
    await show(several([8, 13, 20]));
    expect([value('Hora, 1º horário'), value('Hora, 2º horário'), value('Hora, 3º horário')]).toEqual(['08', '13', '20']);
    await type('Hora, 1º horário', '7');
    await press('Tirar 2º horário');
    await press('Outro horário');
    await type('Hora, 3º horário', '20');
    await type('Minutos, 3º horário', '0');
    await press('Salvar');
    expect(seen('O horário 20:00 está repetido.')).toBe(true);
    await type('Hora, 3º horário', '16');
    await press('Salvar');
    expect(save().mock.calls).toEqual([[{ reminders: [7, 8, 9], times: [{ id: 7, hour: 7, minute: 0 }, { hour: 16, minute: 0 }, { id: 9, hour: 20, minute: 0 }] }]]);
  });

  test('o último horário não sai, só o remédio inteiro', async () => {
    await show(several([8, 13]));
    await press('Tirar 1º horário');
    expect(missing('button', /^Tirar/)).toBe(true);
  });

  test('reconhece o intervalo; mudar a primeira dose leva junto os horários gravados', async () => {
    await show(several(EIGHT));
    expect(by('radio', '8 horas')).toBeChecked();
    expect(seen('Você vai tomar às 06:00, 14:00 e 22:00.')).toBe(true);
    await type('Hora, primeira dose do dia', '7');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8, 9], times: [{ id: 7, hour: 7, minute: 0 }, { id: 8, hour: 15, minute: 0 }, { id: 9, hour: 23, minute: 0 }] });
  });

  test('troca horários fixos por um intervalo, aproveitando o mais perto de cada um', async () => {
    await show(several([8, 21]));
    await tap('radio', 'De tantas em tantas horas');
    await tap('radio', '8 horas');
    await type('Hora, primeira dose do dia', '6');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8], times: [{ id: 7, hour: 6, minute: 0 }, { hour: 14, minute: 0 }, { id: 8, hour: 22, minute: 0 }] });
  });

  test('o horário por onde a tela abriu sai em outro aparelho: segue com os outros, sem perder o digitado', async () => {
    const all = several([8, 13, 20]);
    await show(all);
    await type('Nome do remédio', 'Losartana 50');
    await type('Hora, 3º horário', '21');
    await sync(all.slice(1));
    expect(seen('Este remédio mudou em outro aparelho')).toBe(true);
    expect([value('Nome do remédio'), value('Hora, 1º horário'), value('Hora, 2º horário')]).toEqual(['Losartana 50', '13', '21']);
    // Um horário criado lá não se perde ao salvar aqui.
    await sync([...all.slice(1), { ...losartana, id: 12, key: 'k12', hour: 23 }]);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({
      reminders: [8, 9, 12], name: 'Losartana 50', times: [{ id: 8, hour: 13, minute: 0 }, { id: 9, hour: 21, minute: 0 }, { id: 12, hour: 23, minute: 0 }],
    });
  });

  test('excluído em outro aparelho, ou de outra conta: não mostra outro remédio no lugar', async () => {
    await show(several([8, 20]));
    await act(async () => store.setState({ dataOwner: 1 }));
    expect(seen('Remédio não encontrado')).toBe(true);
    await open(ReminderScreen);
    await sync([]);
    expect(seen('Remédio não encontrado')).toBe(true);
  });

  test('o link com o id de qualquer horário abre o remédio inteiro', async () => {
    params.id = '9';
    await show(several([8, 13, 20]));
    expect(value('Hora, 1º horário')).toBe('08');
  });

  test('o mesmo horário criado em dois aparelhos não impede de corrigir a dose', async () => {
    await show(several([8, 8]));
    await press(/^Mais opções/);
    await type('Dose (opcional)', 'meio');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ reminders: [7, 8], plan: { dose: 'meio' } });
  });

  test('duração: troca por alguns dias a contar de agora, ou tira o fim', async () => {
    freeze(7);
    await show(several(EIGHT, { endsOn: '2026-12-28' }));
    expect(value('Último dia')).toBe('28/12/2026');
    await tap('radio', 'Por alguns dias');
    await type('Quantos dias?', '2');
    // 14:00 e 22:00 de hoje a 26/12; 06:00 de amanhã a 27/12.
    expect(seen('6 doses, até 27/12/2026')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8, 9], days: 2 });
    await open(ReminderScreen);
    await tap('radio', 'Sem data para acabar');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8, 9], plan: { endsOn: null } });
  });

  test('ciclo: mostra a próxima dose; mudar o intervalo conta a partir dela, e sair dele limpa os dois', async () => {
    freeze(7);
    await show(several([8], { everyDays: 3, cycleStart: '2026-12-24' }));
    await press(/^Mais opções/);
    expect(value('De quantos em quantos dias?')).toBe('3');
    expect(value('Data da próxima dose')).toBe('27/12/2026');
    // Mudar e voltar atrás não é uma mudança.
    await type('De quantos em quantos dias?', '4');
    await type('De quantos em quantos dias?', '3');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7] });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    await type('De quantos em quantos dias?', '4');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7], plan: { everyDays: 4, cycleStart: '2026-12-27' } });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    await tap('radio', 'Todos os dias');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7], plan: { everyDays: null, cycleStart: null } });
  });

  test('o estoque é um só, mostra o que resta e não reinicia a conta sem querer', async () => {
    const stockAt = '2026-01-01T00:00:00.000Z';
    const [a, b] = several([8, 20], { units: 2 });
    store.setState({
      loadDoseMarks: jest.fn(async () => [
        { reminderKey: 'k7', status: 'taken', at: '2026-01-02T11:00:00.000Z' }, { reminderKey: 'k7', status: 'taken', at: '2025-12-31T11:00:00.000Z' },
        { reminderKey: 'k7', status: 'skipped', at: '2026-01-03T11:00:00.000Z' }, { reminderKey: 'k8', status: 'taken', at: '2026-01-03T11:00:00.000Z' },
      ]),
    });
    await show([{ ...a, plan: { ...a.plan, stock: 30, stockAt } }, b]);
    expect(value('Quantos comprimidos tenho (opcional)')).toBe('26');
    await type('Dose (opcional)', 'meio');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8], plan: { dose: 'meio' } });
    await open(ReminderScreen);
    await type('Quantos comprimidos tenho (opcional)', '');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ reminders: [7, 8], plan: { stock: null } });
  });

  test('um tratamento terminado pode ser corrigido, sem prometer aviso', async () => {
    await show([{ ...losartana, plan: { ...PLAN, endsOn: '2026-01-10' } }]);
    await press(/^Mais opções/);
    await type('Dose (opcional)', '1 comprimido');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ reminders: [7], plan: { dose: '1 comprimido' } });
    expect(lastToast()).toBe('Remédio salvo. O último dia foi 10/01/2026: não há mais avisos.');
  });

  test('excluir leva todos os horários, depois de confirmar', async () => {
    await show([...several([8, 20]), { ...losartana, id: 20, key: 'k20', plan: { ...PLAN, dose: 'meio' } }]);
    confirm.mockResolvedValueOnce(false);
    await press('Excluir Losartana');
    expect(remove()).not.toHaveBeenCalled();
    await press('Excluir Losartana');
    expect(confirm.mock.lastCall[0].message).toBe(
      'Losartana, às 08:00 e 20:00. Os avisos deixam de tocar. Losartana com outra dose, outros dias ou outro aviso continua na lista. As doses já marcadas não são apagadas.');
    expect(remove()).toHaveBeenCalledWith([7, 8]);
    expect(lastToast()).toBe('Remédio excluído.');
    expect(router.dismissTo).toHaveBeenCalled();
  });
});

describe('uma dose de hoje', () => {
  const show = (dose, extra) => open(() => React.createElement(DoseRow, { dose, ...extra }));

  test('não tomei: o motivo é opcional', async () => {
    await show(doseOf(losartana));
    expect(seen('Era às 08:00. Sem marcação.')).toBe(true);
    await press('Não tomei: Losartana das 08:00');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', null);
    await press('Não tomei: Losartana das 08:00');
    await tap('radio', 'O médico pediu');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', 'O médico pediu');
    await press('Não tomei: Losartana das 08:00');
    await tap('radio', 'Outro');
    await type('Qual motivo? (opcional)', ' Viajei ');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', 'Viajei');
  });

  test('mostra a dose e o motivo, e deixa desfazer ou marcar que tomou depois', async () => {
    await show(doseOf({ ...losartana, plan: { ...PLAN, dose: '1 comprimido' } }, { skippedAt: new Date().toISOString(), skipReason: 'Esqueci' }));
    expect(seen('1 comprimido') && seen('Marcado como não tomado. Motivo: Esqueci')).toBe(true);
    await press('Tomei: Losartana das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'taken', null);
    await press('Desfazer: Losartana das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, null, null);
  });

  test('antes da hora só dá para adiantar o "Tomei"', async () => {
    await show(doseOf(losartana), { later: true });
    expect(seen('Hoje, às 08:00') && by('button', 'Tomei: Losartana das 08:00') !== null).toBe(true);
    expect(missing('button', /^Não tomei/)).toBe(true);
  });

  test('a falha ao marcar é dita e mantém a escolha', async () => {
    store.setState({ markDose: jest.fn(async () => { throw new Error('Não marcou.'); }) });
    await show(doseOf(losartana));
    await press('Não tomei: Losartana das 08:00');
    await press('Marcar como não tomado');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Não marcou.' });
    expect(by('button', 'Marcar como não tomado')).toBeTruthy();
  });
});

describe('cartão "Agora"', () => {
  const at = new Date(2026, 11, 24, 8);
  const hidro = { ...losartana, id: 8, key: 'k8', name: 'Hidroclorotiazida' };
  const show = (doses, minutes = 5) => open(() => React.createElement(NowCard, { doses, at, now: new Date(at.getTime() + minutes * 60_000) }));

  test('um remédio: tomei em um toque, ou não tomei com motivo', async () => {
    await show([doseOf({ ...losartana, plan: { ...PLAN, dose: '1 comprimido' } })]);
    expect(seen('Agora, às 08:00') && seen('1 comprimido')).toBe(true);
    await press('Tomei: Losartana das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'taken', null);
    await press('Não tomei: Losartana das 08:00');
    await tap('radio', 'Esqueci');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', 'Esqueci');
  });

  test('dois juntos: marca os dois, ou só um deles', async () => {
    await show([doseOf(losartana), doseOf(hidro)]);
    await press(/^Tomei os 2/);
    expect(store.getState().markDose.mock.calls).toEqual([[7, 'taken', null], [8, 'taken', null]]);
    await press('Só um deles');
    await press('Tomei: Hidroclorotiazida das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(8, 'taken', null);
    await press('Voltar');
    expect(by('button', 'Só um deles')).toBeTruthy();
  });

  test('a conta trocada no meio não recebe a segunda dose', async () => {
    const markDose = jest.fn(async () => { store.setState({ dataOwner: 1 }); });
    store.setState({ markDose });
    await show([doseOf(losartana), doseOf(hidro)]);
    await press(/^Tomei os 2/);
    expect(markDose).toHaveBeenCalledTimes(1);
  });

  test('lembrar de novo diz a que horas, e só vale para quem tem aviso', async () => {
    notifications.remindAgain.mockResolvedValue(new Date(2026, 11, 24, 8, 15));
    const quiet = doseOf({ ...hidro, enabled: false });
    await show([doseOf(losartana), quiet]);
    await press('Lembrar em 10 min');
    expect(notifications.remindAgain.mock.calls[0][0].map(dose => dose.key)).toEqual(['k7']);
    expect(by('button', 'Vai lembrar às 08:15')).toBeDisabled();
    await show([quiet]);
    expect(missing('button', /^Lembrar/)).toBe(true);
  });

  test('sem alarme ou sem permissão, não oferece lembrar; depois de uma hora, diz que já passou', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, permission: false });
    await show([doseOf(losartana)], 60);
    expect(seen('Era às 08:00') && missing('button', /^Lembrar/)).toBe(true);
    notifications.getReminderState.mockResolvedValue(FREE);
    notifications.isAlarmSupported.mockReturnValue(false);
    await show([doseOf(losartana)]);
    expect(missing('button', /^Lembrar/)).toBe(true);
  });
});

describe('lista de remédios', () => {
  const antibiotic = { ...losartana, id: 8, key: 'k8', name: 'Antibiótico', plan: { ...PLAN, endsOn: '2026-01-10' } };

  test('mostra todos, com o que importa de cada um, e abre para mudar', async () => {
    store.setState({ reminders: [{ ...losartana, enabled: false, plan: { ...PLAN, dose: '1 comprimido' } }, antibiotic] });
    await open(MedicationsScreen);
    expect(by('button', 'Antibiótico. Todos os dias, às 08:00. Terminou em 10/01/2026')).toBeTruthy();
    // Sem nenhum aviso ligado, não há alarme para conferir.
    expect(missing('button', 'Ouvir um teste')).toBe(true);
    await press('Losartana. 1 comprimido. Todos os dias, às 08:00. Sem aviso');
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/(remedios)/remedio', params: { id: '7' } });
    await press('Adicionar remédio');
    expect(router.push).toHaveBeenLastCalledWith('/(remedios)/remedio');
  });

  test('um cartão por remédio, com o intervalo, o ciclo e a próxima dose', async () => {
    freeze(9);
    const cycle = { ...losartana, id: 20, key: 'k20', name: 'Metotrexato', plan: { ...PLAN, everyDays: 7, cycleStart: '2026-12-19' } };
    store.setState({ reminders: [...several([6, 14, 22], { endsOn: '2026-12-30' }), cycle] });
    await open(MedicationsScreen);
    expect(by('button', 'Metotrexato. A cada 7 dias, às 08:00. Próxima dose: amanhã')).toBeTruthy();
    await press('Losartana. De 8 em 8 horas: 06:00, 14:00 e 22:00. Até 30/12/2026');
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/(remedios)/remedio', params: { id: '7' } });
    await tap('link', 'Corrigir doses dos últimos dias');
    expect(router.push).toHaveBeenLastCalledWith('/(remedios)/doses');
  });

  test('sem nenhum remédio com horário, ainda dá para ter um se necessário', async () => {
    await open(MedicationsScreen);
    expect(seen('Nenhum remédio cadastrado') && !missing('link', /^Adicionar remédio se necessário/)).toBe(true);
  });

  test('avisa que acaba em 7 dias ou menos, somando os horários', async () => {
    const plan = { ...PLAN, stock: 7, stockAt: '2026-01-01T00:00:00.000Z' };
    const plenty = { ...losartana, id: 8, key: 'k8', name: 'Enalapril', plan: { ...plan, stock: 60 } };
    store.setState({ reminders: [{ ...losartana, plan: { ...plan, stock: 14 } }, { ...losartana, id: 9, key: 'k9', hour: 20 }, plenty] });
    freeze(9);
    await open(MedicationsScreen);
    expect(rntl.screen.getAllByText(/^Dura até/).map(node => node.props.children)).toEqual(['Dura até 31/12, pelo que marcou.']);
    expect(seen('Restam 14 comprimidos') && seen('Restam 60 comprimidos')).toBe(true);
  });

  test.each([
    // comprimidos contados às 7h, por dose, tomou hoje?, aviso, quantos restam
    [3, 1, false, 'Dura até 27/12, pelo que marcou.', 'Restam 3 comprimidos'],
    [3, 1, true, 'Dura até 27/12, pelo que marcou.', 'Restam 2 comprimidos'],
    [2, 1, true, 'Dura até 26/12, pelo que marcou.', 'Resta 1 comprimido'],
    [1, 1, false, 'Não dá para todas as doses de amanhã, pelo que marcou.', 'Resta 1 comprimido'],
    [1, 1, true, 'Acabou, pelo que marcou.', null],
    [3, 2, true, 'Não há o bastante para a próxima dose.', 'Resta 1 comprimido'],
  ])('estoque de %i, %i por dose, tomou hoje: %s', async (stock, units, taken, warning, left) => {
    freeze(9);
    const plan = { ...PLAN, stock, units, stockAt: new Date(2026, 11, 25, 7).toISOString() };
    store.setState({
      reminders: [{ ...losartana, plan }],
      loadDoseMarks: jest.fn(async () => (taken ? [{ reminderKey: 'k7', day: '2026-12-25', status: 'taken', at: new Date(2026, 11, 25, 8).toISOString() }] : [])),
    });
    await open(MedicationsScreen);
    expect(seen(warning)).toBe(true);
    expect(rntl.screen.queryAllByText(/^Resta/).map(node => node.props.children)).toEqual(left ? [left] : []);
  });

  test('diz se os alarmes funcionam e resolve ali mesmo o que falta', async () => {
    store.setState({ reminders: [losartana] });
    notifications.getReminderState.mockResolvedValue({ ...FREE, batteryFree: false });
    await open(MedicationsScreen);
    expect(seen('Os alarmes estão funcionando')).toBe(true);
    // A recomendação da bateria fica em Mais opções.
    expect(seen('Recomendado: bateria sem restrição')).toBe(false);
    notifications.getReminderState.mockResolvedValue({ ...FREE, fullScreen: false });
    await act(async () => appState.forEach(listener => listener('active')));
    expect(seen('Os alarmes estão funcionando')).toBe(false);
    await press('Permitir tela cheia');
    expect(notifications.openFullScreenSettings).toHaveBeenCalled();
  });

  describe('no tablet deitado', () => {
    const size = (width, height) => jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height, scale: 1, fontScale: 1 });
    beforeEach(() => { store.setState({ reminders: [losartana, { ...losartana, id: 9, key: 'k9', name: 'Enalapril', hour: 20 }] }); });

    test('o remédio abre ao lado da lista, e trocar com algo digitado pergunta antes', async () => {
      size(1280, 800);
      await open(MedicationsScreen);
      await press(/^Losartana/);
      expect(router.push).not.toHaveBeenCalled();
      await type('Hora', '9');
      confirm.mockResolvedValueOnce(false);
      await press(/^Enalapril/);
      expect(rntl.screen.getByLabelText('Nome do remédio').props.value).toBe('Losartana');
      await press(/^Enalapril/);
      expect(rntl.screen.getByLabelText('Nome do remédio').props.value).toBe('Enalapril');
      expect(rntl.screen.getByLabelText('Hora').props.value).toBe('20');
      await type('Hora', '21');
      await press('Salvar');
      expect(save()).toHaveBeenCalledWith({ reminders: [9], times: [{ id: 9, hour: 21, minute: 0 }] });
      expect(rntl.screen.queryByLabelText('Nome do remédio')).toBeNull();
    });

    test('virar o tablet mantém o que foi digitado', async () => {
      size(1280, 800);
      await open(MedicationsScreen);
      await press(/^Losartana/);
      await type('Hora', '9');
      size(800, 1280);
      await act(async () => store.setState({ doses: [] }));
      expect(rntl.screen.getByLabelText('Hora').props.value).toBe('9');
      await press('Voltar à lista');
      expect(rntl.screen.queryByLabelText('Hora')).toBeNull();
    });
  });
});

describe('conferência do alarme', () => {
  test('lista o que falta, cada um com o seu botão, e atualiza ao voltar', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, permission: false, fullScreen: false, exact: false, batteryFree: false });
    notifications.askPermission.mockResolvedValue('blocked');
    await open(AlarmCheck);
    expect(seen('Os alarmes estão funcionando')).toBe(false);
    await press('Permitir notificações');
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
    await press('Permitir tela cheia');
    await press('Permitir alarmes');
    await press('Liberar bateria');
    expect([notifications.openFullScreenSettings, notifications.openExactAlarmSettings, notifications.requestBatteryExemption].map(call => call.mock.calls.length)).toEqual([1, 1, 1]);
    notifications.getReminderState.mockResolvedValue({ ...FREE, batteryFree: false });
    await act(async () => appState.forEach(listener => listener('active')));
    // A bateria é só recomendação: não impede o aviso de que está tudo certo.
    expect(seen('Os alarmes estão funcionando') && seen('Recomendado: bateria sem restrição')).toBe(true);
    expect(store.getState().restoreReminders).toHaveBeenCalledTimes(1);
  });

  test('testa o alarme e diz a falha', async () => {
    await open(AlarmCheck);
    await press('Ouvir um teste');
    expect(lastToast()).toBe('O alarme vai tocar em 5 segundos.');
    notifications.testAlarm.mockRejectedValueOnce(new Error('Não tocou.'));
    await press('Ouvir um teste');
    expect(showToast).toHaveBeenLastCalledWith({ type: 'error', message: 'Não tocou.' });
  });
});

describe('Alarmes e avisos', () => {
  test('muda o horário e liga o aviso de medir', async () => {
    await open(TimesScreen);
    await press('Mudar horário: Medir de manhã');
    await type('Hora, medir de manhã', '25');
    await press('Salvar horário');
    expect(seen('De 0 a 23.')).toBe(true);
    await type('Hora, medir de manhã', '7');
    await type('Minutos, medir de manhã', '30');
    await press('Salvar horário');
    expect(notifications.saveAlertSettings).toHaveBeenLastCalledWith({ morning: { enabled: false, hour: 7, minute: 30 } });
    expect(lastToast()).toBe('Horário salvo: 07:30. O aviso continua desligado.');
    expect(seen('Todos os dias, às 07:30')).toBe(true);
    await tap('switch', 'Medir de manhã');
    expect(notifications.saveAlertSettings).toHaveBeenLastCalledWith({ morning: { enabled: true, hour: 7, minute: 30 } });
  });

  test('alarme na medição, adiar e esconder o nome', async () => {
    await open(TimesScreen);
    await tap('switch', 'Medição com alarme em tela cheia');
    await open(AlertsScreen);
    await tap('radio', '15 min');
    await tap('switch', 'Esconder o nome do remédio');
    expect(notifications.saveAlertSettings.mock.calls).toEqual([[{ measurementAlarm: true }], [{ snoozeMinutes: 15 }], [{ hideNames: true }]]);
  });

  test('voz do alarme: liga, e diz quando o aparelho não tem uma que sirva', async () => {
    await open(AlertsScreen);
    await tap('switch', 'Falar o nome do remédio');
    expect(notifications.saveAlertSettings).toHaveBeenLastCalledWith({ voice: true });
    expect(missing('button', 'Abrir ajustes de voz')).toBe(true);
    notifications.hasVoice.mockResolvedValueOnce(false);
    await open(AlertsScreen);
    expect(seen(/^Este aparelho não tem uma voz em português/)).toBe(true);
    await press('Abrir ajustes de voz');
    expect(notifications.openVoiceSettings).toHaveBeenCalled();
  });

  test('a falha fica dita e nada muda na tela', async () => {
    notifications.saveAlertSettings.mockRejectedValue(new Error('Ative as notificações.'));
    await open(TimesScreen);
    await tap('switch', 'Medir de manhã');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Ative as notificações.' });
    expect(by('switch', 'Medir de manhã')).not.toBeChecked();
  });

  test('sem o alarme, diz o que não existe e não mostra o que não funciona', async () => {
    notifications.isAlarmSupported.mockReturnValue(false);
    await open(AlertsScreen);
    expect(seen(/^No iPhone, o PressãoViva não tem alarme em tela cheia\./)).toBe(true);
    expect(missing('radio', '15 min')).toBe(true);
    expect(missing('switch', 'Falar o nome do remédio')).toBe(true);
    expect(by('button', 'Ouvir um teste')).toBeTruthy();
    await open(TimesScreen);
    expect(missing('switch', 'Medição com alarme em tela cheia')).toBe(true);
  });
});

describe('o último dia de cada horário', () => {
  afterEach(() => jest.useRealTimers());

  test('reabrir um ciclo que terminou mostra o dia real dele, e escolher Hoje recomeça hoje', async () => {
    freeze(7);
    params.id = '7';
    store.setState({ reminders: several([8], { everyDays: 30, cycleStart: '2026-12-24', endsOn: '2026-12-24' }) });
    await open(ReminderScreen);
    await tap('radio', 'Sem data para acabar');
    await press(/^Mais opções/);
    expect(rntl.screen.getByLabelText('Data da próxima dose').props.value).toBe('23/01/2027');
    await tap('radio', 'Hoje');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ reminders: [7], plan: { everyDays: 30, cycleStart: '2026-12-25', endsOn: null } });
  });

  // As 8h vão até hoje e já passaram; as 20h terminaram ontem.
  const ending = plan => several([8, 20], plan).map((item, index) => ({ ...item, plan: { ...item.plan, endsOn: index ? '2026-12-24' : '2026-12-25' } }));

  test('a lista não promete uma dose de um horário que já terminou', async () => {
    freeze(10);
    store.setState({ reminders: ending({ everyDays: 2, cycleStart: '2026-12-23' }) });
    await open(MedicationsScreen);
    expect(rntl.screen.queryByText(/^Próxima dose/)).toBeNull();
  });

  test('mudar esse horário sem mexer na duração não é salvo como se fosse tocar', async () => {
    freeze(10);
    params.id = '7';
    store.setState({ reminders: ending() });
    await open(ReminderScreen);
    await tap('radio', 'Horários fixos');
    await type('Hora, 2º horário', '21');
    await press('Salvar');
    expect(save()).not.toHaveBeenCalled();
    expect(seen('Até essa data não há mais nenhum dia e horário deste remédio.')).toBe(true);
  });
});
