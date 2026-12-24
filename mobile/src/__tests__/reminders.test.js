// Lembrete, Remédios, Alarmes e avisos e a conferência do alarme, com serviços simulados.
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  const router = { push: jest.fn(), dismissTo: jest.fn() };
  const params = {};
  return { router, params, useRouter: () => router, useLocalSearchParams: () => params, useFocusEffect: effect => useEffect(effect, [effect]) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));
jest.mock('@/services/notifications', () => ({
  SNOOZE_OPTIONS: [5, 10, 15, 30], isAlarmSupported: jest.fn(), getReminderState: jest.fn(), getAlertSettings: jest.fn(), saveAlertSettings: jest.fn(),
  askPermission: jest.fn(), openFullScreenSettings: jest.fn(async () => {}), openExactAlarmSettings: jest.fn(async () => {}),
  requirePermission: jest.fn(async () => {}), requestBatteryExemption: jest.fn(async () => {}), testAlarm: jest.fn(async () => {}),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { AppState, Linking } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const { router, params } = require('expo-router');
const { showToast } = require('@/components/ui/snackbar');
const notifications = require('@/services/notifications');
const store = require('@/store/useAppStore').default;
const { addDays, dayKey } = require('@/lib/dates');
const { AlarmCheck } = require('@/components/settings/alarm-check');
const { formatDay, maskDate, parseDate } = require('@/components/settings/reminder-model');
const { TodayDoses } = require('@/components/home/today-doses');
const AlertsScreen = require('../app/(profile)/alertas').default;
const MedicationsScreen = require('../app/(profile)/medications').default;
const ReminderScreen = require('../app/(profile)/reminder').default;

const PLAN = { dose: null, weekdays: 127, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1 };
const losartana = { id: 7, key: 'k7', name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: PLAN };
const FREE = { morning: false, evening: false, permission: true, fullScreen: true, exact: true, batteryFree: true };
const SETTINGS = { morning: { enabled: false, hour: 8, minute: 0 }, evening: { enabled: true, hour: 20, minute: 0 }, measurementAlarm: false, hideNames: false, snoozeMinutes: 10 };
const doseOf = (reminder, extra) => ({ ...reminder, takenAt: null, skippedAt: null, skipReason: null, left: null, ...extra });
const today = () => dayKey(new Date());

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
const save = () => store.getState().saveReminder;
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
    fetchReadings: jest.fn(async () => {}), saveReminder: jest.fn(async () => {}), deleteReminder: jest.fn(async () => {}),
    markDose: jest.fn(async () => {}), loadDoseMarks: jest.fn(async () => []), restoreReminders: jest.fn(async () => {}),
  }, true);
});
afterEach(() => jest.restoreAllMocks());

test('datas digitadas', () => {
  expect(['3', '311', '31122027', '31/1'].map(maskDate)).toEqual(['3', '31/1', '31/12/2027', '31/1']);
  expect([parseDate('31/12/2027'), parseDate('31/02/2027'), parseDate('1/2/27'), parseDate('')]).toEqual(['2027-12-31', null, null, null]);
});

describe('novo lembrete', () => {
  const start = async (time = '20h') => {
    await open(ReminderScreen);
    await tap('radio', 'Losartana');
    if (time) await tap('radio', time);
  };

  test('o básico basta, e o texto diz o que foi salvo', async () => {
    await start();
    expect(missing('checkbox', 'Todos os dias')).toBe(true);
    await press('Salvar');
    expect(save().mock.calls).toEqual([[{ name: 'Losartana', hour: 20, minute: 0, enabled: true }]]);
    expect(lastToast()).toBe('Lembrete salvo. Alarme às 20:00, todos os dias.');
    expect(router.dismissTo).toHaveBeenCalledWith('/(profile)/medications');
  });

  test('dose, dias, último dia, tipo de aviso e estoque', async () => {
    await start();
    const end = addDays(today(), 30);
    await tap('radio', 'Notificação comum');
    await press(/^Mais opções/);
    await type('Dose (opcional)', ' 1  comprimido ');
    await tap('checkbox', 'Segunda');
    await tap('checkbox', 'Quarta');
    await tap('radio', 'Tem um último dia');
    await type('Último dia', formatDay(end).replace(/\//g, ''));
    await type('Quantos comprimidos tenho (opcional)', '30');
    await type('Quantos por dose', '2');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({
      name: 'Losartana', hour: 20, minute: 0, enabled: true,
      plan: { dose: '1 comprimido', weekdays: 0b1010, endsOn: end, alarm: false, stock: 30, units: 2 },
    });
    expect(lastToast()).toBe(`Lembrete salvo. Aviso às 20:00, seg. e qua., até ${formatDay(end)}.`);
  });

  test('erros nas opções abrem a parte recolhida', async () => {
    await start();
    await press(/^Mais opções/);
    await tap('checkbox', 'Segunda');
    await tap('checkbox', 'Segunda');
    await tap('radio', 'Tem um último dia');
    await type('Último dia', '31022027');
    await press(/^Mais opções/);
    await press('Salvar');
    expect(seen('Escolha pelo menos um dia.') && seen(/^Digite uma data que exista/)).toBe(true);
    await tap('checkbox', 'Todos os dias');
    await type('Último dia', '01012020');
    await press('Salvar');
    expect(seen(/^Até essa data não há mais/)).toBe(true);
    expect(save()).not.toHaveBeenCalled();
  });

  test('sem aviso', async () => {
    await start();
    await tap('radio', 'Sem aviso');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ name: 'Losartana', hour: 20, minute: 0, enabled: false });
    expect(lastToast()).toBe('Remédio salvo, sem aviso.');
  });

  test('sem alarme no aparelho, não oferece nem promete', async () => {
    notifications.isAlarmSupported.mockReturnValue(false);
    await start();
    expect(missing('radio', 'Alarme em tela cheia')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ name: 'Losartana', hour: 20, minute: 0, enabled: true });
    expect(lastToast()).toBe('Lembrete salvo. Aviso às 20:00, todos os dias.');
  });

  test('falta liberar a tela cheia: o texto diz', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, fullScreen: false });
    await start();
    await press('Salvar');
    expect(lastToast()).toMatch(/Falta liberar o alarme neste aparelho\.$/);
  });

  test('vários horários: a falha de um não repete os que já foram salvos', async () => {
    await start('8h');
    await press('Adicionar outro horário');
    await type('Hora, 2º horário', '20');
    await type('Minutos, 2º horário', '30');
    save().mockResolvedValueOnce().mockRejectedValueOnce(new Error('Não gravou.'));
    await press('Salvar');
    expect(seen('Só uma parte foi salva') && seen(/^Salvo: 08:00\..*Não gravou\.$/)).toBe(true);
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(rntl.screen.getByLabelText('Hora').props.value).toBe('20');
    await press('Salvar');
    expect(save().mock.calls.map(([{ hour, minute }]) => [hour, minute])).toEqual([[8, 0], [20, 30], [20, 30]]);
    expect(router.dismissTo).toHaveBeenCalled();
  });

  test('horário repetido no formulário não é salvo', async () => {
    await start('8h');
    await press('Adicionar outro horário');
    await type('Hora, 2º horário', '8');
    await type('Minutos, 2º horário', '0');
    await press('Salvar');
    expect(seen('O horário 08:00 está repetido.')).toBe(true);
    expect(save()).not.toHaveBeenCalled();
  });

  test('troca de conta no meio: os horários que faltam não vão para outra pessoa', async () => {
    await start('8h');
    await press('Adicionar outro horário');
    await type('Hora, 2º horário', '20');
    await type('Minutos, 2º horário', '00');
    const saveReminder = jest.fn(async () => { store.setState({ dataOwner: 1 }); });
    await act(async () => store.setState({ saveReminder }));
    await press('Salvar');
    expect(saveReminder).toHaveBeenCalledTimes(1);
  });

  test('o mesmo horário em outros dias da semana é outro lembrete', async () => {
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, weekdays: 0b10 } }] });
    await start('8h');
    await press('Salvar');
    expect(seen(/^Já existe um lembrete/)).toBe(true);
    await press(/^Mais opções/);
    await tap('checkbox', 'Terça');
    await press('Salvar');
    expect(save()).toHaveBeenCalledTimes(1);
  });
});

describe('editar lembrete', () => {
  beforeEach(() => { params.id = '7'; });

  test('o plano mudado em outro aparelho é avisado, e só vai o que a pessoa mexeu', async () => {
    store.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    await type('Dose (opcional)', '2 comprimidos');
    // O próprio cálculo de `since` não é uma mudança que a pessoa veja.
    await act(async () => store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, since: '2026-01-01' } }] }));
    expect(seen('Este lembrete mudou em outro aparelho')).toBe(false);
    await act(async () => store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, weekdays: 0b10, alarm: false } }] }));
    expect(seen('Este lembrete mudou em outro aparelho')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ id: 7, plan: { dose: '2 comprimidos' } });
    expect(lastToast()).toBe('Lembrete salvo. Aviso às 08:00, só segunda.');
  });

  test('o estoque mostra o que resta, e não reinicia a conta sem querer', async () => {
    const plan = { ...PLAN, stock: 30, stockAt: '2026-01-01T00:00:00.000Z', units: 2 };
    store.setState({
      reminders: [{ ...losartana, plan }],
      loadDoseMarks: jest.fn(async () => [
        { reminderKey: 'k7', status: 'taken', at: '2026-01-02T11:00:00.000Z' }, { reminderKey: 'k7', status: 'taken', at: '2025-12-31T11:00:00.000Z' },
        { reminderKey: 'k7', status: 'skipped', at: '2026-01-03T11:00:00.000Z' }, { reminderKey: 'k8', status: 'taken', at: '2026-01-03T11:00:00.000Z' },
      ]),
    });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    const field = 'Quantos comprimidos tenho (opcional)';
    expect(rntl.screen.getByLabelText(field).props.value).toBe('28');
    await type('Dose (opcional)', 'meio');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ id: 7, plan: { dose: 'meio' } });
  });

  test('limpar o estoque deixa de controlar', async () => {
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, stock: 30, stockAt: '2026-01-01T00:00:00.000Z' } }] });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    await type('Quantos comprimidos tenho (opcional)', '');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ id: 7, plan: { stock: null } });
  });

  test('um tratamento terminado pode ser corrigido, sem prometer aviso', async () => {
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, endsOn: '2026-01-10' } }] });
    await open(ReminderScreen);
    await press(/^Mais opções/);
    await type('Dose (opcional)', '1 comprimido');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ id: 7, plan: { dose: '1 comprimido' } });
    expect(lastToast()).toBe('Lembrete salvo. O último dia foi 10/01/2026: não há mais avisos.');
  });
});

describe.each([['Início', TodayDoses], ['Remédios', MedicationsScreen]])('doses em %s', (_, Screen) => {
  test('não tomei agora: o motivo é opcional', async () => {
    store.setState({ reminders: [losartana], doses: [doseOf(losartana)] });
    await open(Screen);
    await press('Não tomei agora: Losartana das 08:00');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', null);
    await press('Não tomei agora: Losartana das 08:00');
    await tap('radio', 'O médico pediu');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', 'O médico pediu');
    await press('Não tomei agora: Losartana das 08:00');
    await tap('radio', 'Outro');
    await type('Qual motivo? (opcional)', ' Viajei ');
    await press('Marcar como não tomado');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'skipped', 'Viajei');
  });

  test('mostra a dose e o motivo, e deixa desfazer ou marcar que tomou depois', async () => {
    const reminder = { ...losartana, plan: { ...PLAN, dose: '1 comprimido' } };
    store.setState({ reminders: [reminder], doses: [doseOf(reminder, { skippedAt: new Date().toISOString(), skipReason: 'Esqueci' })] });
    await open(Screen);
    expect(seen('08:00, 1 comprimido') && seen('Marcado como não tomado. Motivo: Esqueci')).toBe(true);
    await press('Tomei: Losartana das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, 'taken', null);
    await press('Desfazer: Losartana das 08:00');
    expect(store.getState().markDose).toHaveBeenLastCalledWith(7, null, null);
  });

  test('a falha ao marcar é dita e mantém a escolha', async () => {
    store.setState({ reminders: [losartana], doses: [doseOf(losartana)], markDose: jest.fn(async () => { throw new Error('Não marcou.'); }) });
    await open(Screen);
    await press('Não tomei agora: Losartana das 08:00');
    await press('Marcar como não tomado');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Não marcou.' });
    expect(by('button', 'Marcar como não tomado')).toBeTruthy();
  });
});

describe('lista de remédios', () => {
  test('o que não vale hoje ou terminou fica só na lista de avisos', async () => {
    const other = 1 << ((new Date().getDay() + 2) % 7);
    store.setState({
      reminders: [
        { ...losartana, plan: { ...PLAN, weekdays: other, dose: '1 comprimido' } },
        { ...losartana, id: 8, key: 'k8', name: 'Antibiótico', plan: { ...PLAN, endsOn: '2026-01-10' } },
      ],
    });
    await open(MedicationsScreen);
    expect(seen('Nenhum remédio para hoje.')).toBe(true);
    expect(seen(/^1 comprimido\. Só .*, às 08:00\. Alarme em tela cheia$/)).toBe(true);
    expect(seen('Todos os dias, às 08:00. Terminou em 10/01/2026')).toBe(true);
    expect(by('switch', 'Antibiótico')).toBeDisabled();
  });

  test('avisa que acaba em 7 dias ou menos e atualiza a contagem', async () => {
    const plan = { ...PLAN, stock: 7, stockAt: '2026-01-01T00:00:00.000Z' };
    const plenty = { ...losartana, id: 8, key: 'k8', name: 'Enalapril', plan: { ...plan, stock: 60 } };
    const reminder = { ...losartana, plan };
    store.setState({ reminders: [reminder, plenty], doses: [doseOf(reminder), doseOf(plenty)] });
    await open(MedicationsScreen);
    expect(seen('Acaba em 7 dias. Restam 7 comprimidos, pelo que você marcou.')).toBe(true);
    expect(seen('Restam 60 comprimidos, pelo que você marcou.')).toBe(true);
    await press('Atualizar estoque de Losartana, 08:00');
    await press('Salvar estoque');
    expect(seen('Digite um número inteiro, de 0 a 9999.')).toBe(true);
    await type('Quantos comprimidos você tem agora?', '30');
    await press('Salvar estoque');
    expect(save()).toHaveBeenCalledWith({ id: 7, plan: { stock: 30 } });
  });

  test('alarme limitado neste aparelho leva a quem resolve', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, fullScreen: false });
    store.setState({ reminders: [losartana] });
    await open(MedicationsScreen);
    await press('Ver o que falta');
    expect(router.push).toHaveBeenCalledWith('/(profile)/alertas');
  });
});

describe('conferência do alarme', () => {
  test('lista o que falta, cada um com o seu botão, e atualiza ao voltar', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, permission: false, fullScreen: false, exact: false, batteryFree: false });
    notifications.askPermission.mockResolvedValue('blocked');
    await open(AlarmCheck);
    expect(seen(/^Tudo certo/)).toBe(false);
    await press('Permitir notificações');
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
    await press('Permitir tela cheia');
    await press('Permitir alarmes');
    await press('Liberar bateria');
    expect([notifications.openFullScreenSettings, notifications.openExactAlarmSettings, notifications.requestBatteryExemption].map(call => call.mock.calls.length)).toEqual([1, 1, 1]);
    notifications.getReminderState.mockResolvedValue({ ...FREE, batteryFree: false });
    await act(async () => appState.forEach(listener => listener('active')));
    // A bateria é só recomendação: não impede o "tudo certo".
    expect(seen(/^Tudo certo/) && seen('Recomendado: bateria sem restrição')).toBe(true);
    expect(store.getState().restoreReminders).toHaveBeenCalledTimes(1);
  });

  test('testa o alarme e diz a falha', async () => {
    await open(AlarmCheck);
    await press('Testar alarme');
    expect(lastToast()).toBe('O alarme vai tocar em 5 segundos.');
    notifications.testAlarm.mockRejectedValueOnce(new Error('Não tocou.'));
    await press('Testar alarme');
    expect(showToast).toHaveBeenLastCalledWith({ type: 'error', message: 'Não tocou.' });
  });
});

describe('Alarmes e avisos', () => {
  test('muda o horário e liga o aviso de medir', async () => {
    await open(AlertsScreen);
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
    await open(AlertsScreen);
    await tap('switch', 'Medição com alarme em tela cheia');
    await tap('radio', '15 min');
    await tap('switch', 'Esconder o nome do remédio');
    expect(notifications.saveAlertSettings.mock.calls).toEqual([[{ measurementAlarm: true }], [{ snoozeMinutes: 15 }], [{ hideNames: true }]]);
  });

  test('a falha fica dita e nada muda na tela', async () => {
    notifications.saveAlertSettings.mockRejectedValue(new Error('Ative as notificações.'));
    await open(AlertsScreen);
    await tap('switch', 'Medir de manhã');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Ative as notificações.' });
    expect(by('switch', 'Medir de manhã')).not.toBeChecked();
  });

  test('sem o alarme, diz o que não existe e não mostra o que não funciona', async () => {
    notifications.isAlarmSupported.mockReturnValue(false);
    await open(AlertsScreen);
    expect(seen(/^No iPhone, o PressãoViva não tem alarme em tela cheia\./)).toBe(true);
    expect(missing('radio', '15 min') && missing('switch', 'Medição com alarme em tela cheia') && missing('button', 'Testar alarme')).toBe(true);
    expect(by('button', 'Testar notificação')).toBeTruthy();
  });
});
