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
  requirePermission: jest.fn(async () => {}), requestBatteryExemption: jest.fn(async () => {}), testAlarm: jest.fn(async () => {}), remindAgain: jest.fn(),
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
const { addDays, dayKey } = require('@/lib/dates');
const { confirm } = require('@/lib/confirm');
const { AlarmCheck } = require('@/components/settings/alarm-check');
const { formatDay, maskDate, parseDate } = require('@/components/settings/reminder-model');
const { DoseRow } = require('@/components/settings/dose-row');
const { NowCard } = require('@/components/home/now-card');
const AlertsScreen = require('../app/(profile)/alertas').default;
const MedicationsScreen = require('../app/(remedios)/remedios').default;
const TimesScreen = require('../app/(profile)/horarios').default;
const ReminderScreen = require('../app/(remedios)/remedio').default;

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
  const EVENING = 'À noite, 20:00';
  const MORNING = 'De manhã, 08:00';
  /** Até a conferência, com estes horários prontos e, se houver, um digitado. */
  const start = async (times = [EVENING], typed = null) => {
    await open(ReminderScreen);
    await press('Losartana');
    await press('Continuar');
    for (const time of times) await tap('checkbox', time);
    if (typed) {
      await press('Outro horário');
      await type('Hora', typed[0]);
      await type('Minutos', typed[1]);
    }
    await press('Continuar');
  };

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
    await tap('checkbox', MORNING);
    await press('Continuar');
    // O nome que já está na lista vale como está lá.
    expect(seen('Passo 3 de 3') && seen('Losartana') && seen('Todos os dias, às 08:00 e 20:00')).toBe(true);
    expect(mockGuard.active).toBe(true);
    await act(async () => mockGuard.callback({ data: { action: 'voltar' } }));
    expect(navigation.dispatch).not.toHaveBeenCalled();
    expect(by('checkbox', EVENING)).toBeChecked();
    await press('Continuar');
    await press('Salvar');
    expect(save().mock.calls.map(([{ name, hour }]) => [name, hour])).toEqual([['Losartana', 8], ['Losartana', 20]]);
    // Depois de salvar, a tela pode sair.
    mockGuard.callback({ data: { action: 'sair' } });
    expect(navigation.dispatch).toHaveBeenCalledWith('sair');
  });

  test('o básico basta, e o texto diz o que foi salvo', async () => {
    await start();
    expect(missing('checkbox', 'Todos os dias')).toBe(true);
    await press('Salvar');
    expect(save().mock.calls).toEqual([[{ name: 'Losartana', hour: 20, minute: 0, enabled: true }]]);
    expect(lastToast()).toBe('Remédio salvo. Alarme às 20:00, todos os dias.');
    expect(router.dismissTo).toHaveBeenCalledWith('/(remedios)/remedios');
  });

  test('dose, dias, último dia, tipo de aviso e estoque', async () => {
    await start();
    const end = addDays(today(), 30);
    await press(/^Mais opções/);
    await tap('radio', 'Notificação comum');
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
    expect(lastToast()).toBe(`Remédio salvo. Aviso às 20:00, seg. e qua., até ${formatDay(end)}.`);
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
    await press(/^Mais opções/);
    await tap('radio', 'Sem aviso');
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ name: 'Losartana', hour: 20, minute: 0, enabled: false });
    expect(lastToast()).toBe('Remédio salvo, sem aviso.');
  });

  test('sem alarme no aparelho, não oferece nem promete', async () => {
    notifications.isAlarmSupported.mockReturnValue(false);
    await start();
    await press(/^Mais opções/);
    expect(missing('radio', 'Alarme em tela cheia')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ name: 'Losartana', hour: 20, minute: 0, enabled: true });
    expect(lastToast()).toBe('Remédio salvo. Aviso às 20:00, todos os dias.');
  });

  test('falta liberar a tela cheia: o texto diz', async () => {
    notifications.getReminderState.mockResolvedValue({ ...FREE, fullScreen: false });
    await start();
    await press('Salvar');
    expect(lastToast()).toMatch(/Falta liberar o alarme neste aparelho\.$/);
  });

  test('vários horários: a falha de um não repete os que já foram salvos', async () => {
    await start([MORNING], ['20', '30']);
    save().mockResolvedValueOnce().mockRejectedValueOnce(new Error('Não gravou.'));
    await press('Salvar');
    expect(seen('Só uma parte foi salva') && seen(/^Salvo: 08:00\..*Não gravou\.$/)).toBe(true);
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(seen('Todos os dias, às 20:30')).toBe(true);
    await press('Salvar');
    expect(save().mock.calls.map(([{ hour, minute }]) => [hour, minute])).toEqual([[8, 0], [20, 30], [20, 30]]);
    expect(router.dismissTo).toHaveBeenCalled();
  });

  test('horário repetido no formulário não é salvo', async () => {
    await start([MORNING], ['8', '0']);
    expect(seen('O horário 08:00 está repetido.') && seen('Passo 2 de 3')).toBe(true);
    expect(seen('O horário 08:00 está repetido.')).toBe(true);
    expect(save()).not.toHaveBeenCalled();
  });

  test('troca de conta no meio: os horários que faltam não vão para outra pessoa', async () => {
    await start([MORNING], ['20', '00']);
    const saveReminder = jest.fn(async () => { store.setState({ dataOwner: 1 }); });
    await act(async () => store.setState({ saveReminder }));
    await press('Salvar');
    expect(saveReminder).toHaveBeenCalledTimes(1);
  });

  test('o mesmo horário em outros dias da semana é outro lembrete', async () => {
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, weekdays: 0b10 } }] });
    await start([MORNING]);
    await press('Salvar');
    expect(seen('Losartana das 08:00 já está na sua lista.')).toBe(true);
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
    expect(seen('Este remédio mudou em outro aparelho')).toBe(false);
    await act(async () => store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, weekdays: 0b10, alarm: false } }] }));
    expect(seen('Este remédio mudou em outro aparelho')).toBe(true);
    await press('Salvar');
    expect(save()).toHaveBeenCalledWith({ id: 7, plan: { dose: '2 comprimidos' } });
    expect(lastToast()).toBe('Remédio salvo. Aviso às 08:00, só segunda.');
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
    const field = 'Quantos comprimidos tenho (opcional)';
    expect(rntl.screen.getByLabelText(field).props.value).toBe('28');
    await type('Dose (opcional)', 'meio');
    await press('Salvar');
    expect(save()).toHaveBeenLastCalledWith({ id: 7, plan: { dose: 'meio' } });
  });

  test('limpar o estoque deixa de controlar', async () => {
    store.setState({ reminders: [{ ...losartana, plan: { ...PLAN, stock: 30, stockAt: '2026-01-01T00:00:00.000Z' } }] });
    await open(ReminderScreen);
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
    expect(lastToast()).toBe('Remédio salvo. O último dia foi 10/01/2026: não há mais avisos.');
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

  test('avisa que acaba em 7 dias ou menos', async () => {
    const plan = { ...PLAN, stock: 7, stockAt: '2026-01-01T00:00:00.000Z' };
    const plenty = { ...losartana, id: 8, key: 'k8', name: 'Enalapril', plan: { ...plan, stock: 60 } };
    const reminder = { ...losartana, plan };
    store.setState({ reminders: [reminder, plenty], doses: [doseOf(reminder), doseOf(plenty)] });
    await open(MedicationsScreen);
    expect(rntl.screen.getAllByText('Acaba em 7 dias, pelo que você marcou.')).toHaveLength(1);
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
      expect(save()).toHaveBeenCalledWith({ id: 9, hour: 21, minute: 0 });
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
    expect(by('button', 'Ouvir um teste')).toBeTruthy();
    await open(TimesScreen);
    expect(missing('switch', 'Medição com alarme em tela cheia')).toBe(true);
  });
});
