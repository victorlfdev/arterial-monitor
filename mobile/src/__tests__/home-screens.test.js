const mockRouter = { push: jest.fn(), dismissTo: jest.fn(), navigate: jest.fn() };
const mockNavigation = { dispatch: jest.fn() };
let mockParams = {};
let mockGuard;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useNavigation: () => mockNavigation,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: effect => require('react').useEffect(effect, [effect]),
}));
jest.mock('expo-router/react-navigation', () => ({
  useHeaderHeight: () => 0,
  usePreventRemove: (active, callback) => { mockGuard = { active, callback }; },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true) }));
jest.mock('@/services/notifications', () => ({ getReminderState: jest.fn(), askPermission: jest.fn(), isAlarmSupported: () => true, remindAgain: jest.fn(),
  getAlertSettings: jest.fn(async () => ({ snoozeMinutes: 10 })) }));
jest.mock('@/services/ocr', () => ({ isOcrAvailable: jest.fn(() => false), readMonitor: jest.fn() }));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { Linking } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const { confirm } = require('@/lib/confirm');
const { getReminderState } = require('@/services/notifications');
const { isOcrAvailable, readMonitor } = require('@/services/ocr');
const store = require('@/store/useAppStore').default;
const Home = require('@/app/(home)/index').default;
const NewReading = require('@/app/(home)/new-reading').default;
const Result = require('@/app/(home)/result').default;
const Week = require('@/app/(home)/week').default;

const h = React.createElement;
const { dayKey, addDays } = require('@/lib/dates');
const button = name => rntl.screen.getByRole('button', { name });
const press = node => fireEvent.press(node);
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const SYS = 'Máxima (sistólica), em mmHg';
const DIA = 'Mínima (diastólica), em mmHg';
let NOW;

const reading = extra => ({
  id: 1, client_id: 'a', server_id: null, systolic: 118, diastolic: 76, heart_rate: 70, medication_used: null, medication_name: null,
  symptoms: null, notes: null, arm: 'right', created_at: NOW.toISOString(), updated_at: '', synced_at: null, sync_error: null, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date(2026, 11, 22, 8, 0), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  NOW = new Date();
  mockParams = {};
  confirm.mockResolvedValue(true);
  isOcrAvailable.mockReturnValue(false);
  getReminderState.mockResolvedValue({ morning: false, evening: false, permission: true });
  store.setState({
    readings: [], medications: ['Losartana', 'Outro'], loadError: null, syncStatus: 'ok', lastSync: null, pendingCount: 0,
    reminders: [], doses: [], week: null, profile: { name: '' }, about: { birthDate: null, purpose: null, pregnant: null }, streakPauses: [], today: '2026-12-22',
    addReading: jest.fn(async input => {
      store.setState(state => ({ readings: [reading({ ...input, id: 50 }), ...state.readings] }));
      return 50;
    }),
    updateReading: jest.fn(async () => {}), markDose: jest.fn(async () => {}), togglePauseToday: jest.fn(async () => {}),
    startWeek: jest.fn(async () => {}), endWeek: jest.fn(async () => {}), fetchReadings: jest.fn(async () => {}), addMedication: jest.fn(async () => {}),
  });
});
afterEach(() => jest.useRealTimers());

describe('Hoje', () => {
  const dose = (id, name, hour, extra) => ({
    id, key: `k${id}`, name, hour, minute: 0, enabled: true, takenAt: null, skippedAt: null, skipReason: null, left: null,
    plan: { dose: null, weekdays: 127, since: null, endsOn: null }, ...extra,
  });
  /** Os rótulos dos botões, na ordem da tela. */
  const order = () => rntl.screen.getAllByRole('button').map(node => node.props.accessibilityLabel);

  test('primeira vez: um único convite para medir', async () => {
    await render(h(Home));
    expect(rntl.screen.getByText('Bom dia')).toBeTruthy();
    expect(order()).toEqual(['Medir a pressão']);
    await press(button('Medir a pressão'));
    expect(mockRouter.push).toHaveBeenCalledWith('/new-reading');
  });

  test('avisos ligados sem permissão neste aparelho: a tela diz', async () => {
    getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    store.setState({ doses: [dose(3, 'Losartana', 8)] });
    await render(h(Home));
    await act(async () => {});
    expect(rntl.screen.getByText('Os avisos estão bloqueados')).toBeTruthy();
    await act(async () => store.setState({ doses: [dose(3, 'Losartana', 8, { enabled: false })] }));
    expect(rntl.screen.queryByText('Os avisos estão bloqueados')).toBeNull();
  });

  test('na hora do remédio: ele primeiro, com a última medição e medir logo abaixo', async () => {
    store.setState({
      readings: [reading()], profile: { name: 'Ana' },
      doses: [dose(3, 'Losartana', 8), dose(4, 'Anlodipino', 20), dose(5, 'Hidroclorotiazida', 7, { takenAt: NOW.toISOString() })],
    });
    await render(h(Home));
    await act(async () => {});
    expect(rntl.screen.getByText('Bom dia, Ana') && rntl.screen.getByText('Agora, às 08:00')).toBeTruthy();
    expect(order()).toEqual([
      'Tomei: Losartana das 08:00', 'Lembrar em 10 min', 'Não tomei: Losartana das 08:00',
      'Última medição: pressão 118 por 76. Normal. Hoje, às 08:00', 'Medir a pressão', 'Ver todos: Outros remédios de hoje',
      'Tomei: Anlodipino das 20:00', 'Desfazer: Hidroclorotiazida das 07:00',
    ]);
    await press(button('Tomei: Losartana das 08:00'));
    expect(store.getState().markDose).toHaveBeenCalledWith(3, 'taken', null);
    await press(button(/^Última medição/));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/result', params: { id: '1' } });
  });

  test('nada para agora: medir, a última medição e os remédios do dia', async () => {
    store.setState({ readings: [reading()], doses: [dose(4, 'Anlodipino', 20)] });
    await render(h(Home));
    expect(order()).toEqual(['Medir a pressão', expect.stringMatching(/^Última medição/), 'Ver todos: Remédios de hoje', 'Tomei: Anlodipino das 20:00']);
    expect(rntl.screen.getByText('Dias medidos nesta semana')).toBeTruthy();
  });

  test('chega a hora com a tela aberta: o cartão aparece', async () => {
    store.setState({ doses: [dose(4, 'Anlodipino', 9)] });
    await render(h(Home));
    expect(rntl.screen.queryByText('Agora, às 09:00')).toBeNull();
    await act(async () => { jest.advanceTimersByTime(61 * 60_000); });
    expect(rntl.screen.getByText('Agora, às 09:00')).toBeTruthy();
  });

  test('quem usa para a consulta vê a semana de medição', async () => {
    await render(h(Home));
    expect(rntl.screen.queryByText('Semana de medição')).toBeNull();
    await act(async () => store.setState({ about: { birthDate: null, pregnant: null, purpose: 'appointment' } }));
    await press(button('Ver como funciona'));
    expect(mockRouter.push).toHaveBeenCalledWith('/week');
  });

  test('no tablet deitado cabe tudo em duas colunas, com as mesmas coisas', async () => {
    const size = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 1280, height: 800, scale: 1, fontScale: 1.15 });
    store.setState({ readings: [reading()], doses: [dose(3, 'Losartana', 8), dose(4, 'Anlodipino', 20)] });
    await render(h(Home));
    await act(async () => {});
    expect(order().map(name => name.split(':')[0])).toEqual(['Tomei', 'Lembrar em 10 min', 'Não tomei', 'Ver todos', 'Tomei', 'Medir a pressão', 'Última medição']);
    size.mockRestore();
  });

  test('falha ao abrir o banco oferece tentar de novo', async () => {
    store.setState({ medications: [], loadError: 'Não abriu.' });
    await render(h(Home));
    await press(button('Tentar de novo'));
    expect(store.getState().fetchReadings).toHaveBeenCalled();
  });
});

describe('Nova medição', () => {
  test('salva uma vez só, com o braço da última medição, e vai ao resultado', async () => {
    store.setState({ readings: [reading()] });
    await render(h(NewReading));
    expect(mockGuard.active).toBe(false);
    await type(SYS, '128');
    await type(DIA, '82');
    expect(mockGuard.active).toBe(true);
    expect(rntl.screen.getByRole('radio', { name: 'Direito', checked: true })).toBeTruthy();
    const save = button('Salvar');
    await act(async () => { fireEvent.press(save); fireEvent.press(save); });
    expect(store.getState().addReading).toHaveBeenCalledTimes(1);
    expect(store.getState().addReading).toHaveBeenCalledWith(expect.objectContaining({ systolic: 128, diastolic: 82, arm: 'right', medication_used: null }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/result', params: { id: '50', mode: 'new' } });
    // Desligar a proteção ao sair fecha o app no Android: ela continua, mas deixa passar.
    expect(mockGuard.active).toBe(true);
    const action = { type: 'POP_TO' };
    mockGuard.callback({ data: { action } });
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
    expect(confirm).not.toHaveBeenCalled();
  });

  test('erro aparece no campo e nada é gravado', async () => {
    await render(h(NewReading));
    await type(SYS, '14');
    await type(DIA, '9');
    await press(button('Salvar'));
    expect(rntl.screen.getByText('Digite o número completo, como 140.')).toBeTruthy();
    expect(store.getState().addReading).not.toHaveBeenCalled();
  });

  test('valor raro pede conferência, sem impedir', async () => {
    await render(h(NewReading));
    await type(SYS, '255');
    await type(DIA, '110');
    confirm.mockResolvedValueOnce(false);
    await press(button('Salvar'));
    expect(store.getState().addReading).not.toHaveBeenCalled();
    await press(button('Salvar'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(store.getState().addReading).toHaveBeenCalledTimes(1);
  });

  test('falha ao gravar mantém o formulário e mostra o motivo', async () => {
    store.setState({ addReading: jest.fn(async () => { throw new Error('Não foi possível salvar a medição.'); }) });
    await render(h(NewReading));
    await type(SYS, '128');
    await type(DIA, '82');
    await press(button('Salvar'));
    expect(rntl.screen.getByText('Não foi possível salvar a medição.')).toBeTruthy();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    expect(mockGuard.active).toBe(true);
    expect(button('Salvar').props.accessibilityState.disabled).toBe(false);
  });

  test('sair com alterações pergunta antes', async () => {
    await render(h(NewReading));
    await type(SYS, '1');
    const action = { type: 'GO_BACK' };
    confirm.mockResolvedValueOnce(false);
    await act(async () => mockGuard.callback({ data: { action } }));
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    await act(async () => mockGuard.callback({ data: { action } }));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
  });

  test('remédio começa sem resposta e pode ser desmarcado; sintoma grave alerta', async () => {
    await render(h(NewReading));
    await type(SYS, '150');
    await type(DIA, '95');
    await press(button('Mais detalhes'));
    const yes = () => rntl.screen.getByRole('radio', { name: 'Sim' });
    expect(yes().props['aria-checked'] ?? yes().props.accessibilityState.checked).toBe(false);
    await press(yes());
    await press(rntl.screen.getByRole('radio', { name: 'Losartana' }));
    await press(yes());
    expect(rntl.screen.queryByText('Qual remédio?')).toBeNull();
    await press(rntl.screen.getByRole('checkbox', { name: 'Dor no peito' }));
    expect(button('Ligar 192')).toBeTruthy();
    await press(button('Salvar'));
    expect(store.getState().addReading).toHaveBeenCalledWith(expect.objectContaining({ medication_used: null, medication_name: null, symptoms: 'Dor no peito' }));
  });

  test('editar carrega pelo id e só avisa de saída se algo mudou', async () => {
    mockParams = { id: '9' };
    store.setState({ readings: [reading({ id: 9, symptoms: 'Tontura, zumbido' })] });
    await render(h(NewReading));
    expect(rntl.screen.getByLabelText(SYS).props.value).toBe('118');
    expect(rntl.screen.getByLabelText('Outros sintomas').props.value).toBe('zumbido');
    expect(mockGuard.active).toBe(false);
    await type('Observações', 'depois do café');
    await press(button('Salvar'));
    expect(store.getState().updateReading).toHaveBeenCalledWith(9, { notes: 'depois do café' });
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/result', params: { id: '9', mode: 'edited' } });
  });

  test('trocar de conta com o formulário aberto não edita a medição de mesmo id da outra pessoa', async () => {
    mockParams = { id: '9' };
    store.setState({ dataOwner: 0, readings: [reading({ id: 9 })] });
    await render(h(NewReading));
    await act(async () => store.setState({ dataOwner: 1, readings: [reading({ id: 9, systolic: 170 })] }));
    expect(rntl.screen.getByText('Medição não encontrada')).toBeTruthy();
    expect(rntl.screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });

  test('o que foi digitado e não salvo não passa para a próxima conta', async () => {
    store.setState({ dataOwner: 0 });
    await render(h(NewReading));
    await type(SYS, '150');
    await act(async () => store.setState({ dataOwner: 1 }));
    expect(rntl.screen.getByLabelText(SYS).props.value).toBe('');
  });

  test('câmera preenche, deixa vazio o que não leu e nunca salva sozinha', async () => {
    isOcrAvailable.mockReturnValue(true);
    readMonitor.mockResolvedValue({ systolic: 131, diastolic: 84, heartRate: null, confident: false });
    await render(h(NewReading));
    await press(button('Ler visor com a câmera'));
    expect(readMonitor).toHaveBeenCalledWith('camera');
    expect(rntl.screen.getByLabelText(SYS).props.value).toBe('131');
    expect(rntl.screen.getByLabelText('Pulso, se o aparelho mostrar, em bpm').props.value).toBe('');
    expect(rntl.screen.getByText('Confira os números antes de salvar')).toBeTruthy();
    expect(store.getState().addReading).not.toHaveBeenCalled();
  });
});

describe('Resultado', () => {
  const open = (extra, mode = 'new') => {
    mockParams = { id: '1', mode };
    store.setState({ readings: [reading(extra)] });
    return render(h(Result));
  };

  test('urgente: 192 e medir de novo, sem meta', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('sem telefone'));
    await open({ systolic: 185, diastolic: 100 });
    expect(button('Medir de novo')).toBeTruthy();
    expect(rntl.screen.queryByText(/nesta semana/)).toBeNull();
    await press(button('Ligar 192'));
    expect(openURL).toHaveBeenCalledWith('tel:192');
    expect(rntl.screen.getByText(/Disque 192/)).toBeTruthy();
  });

  test('na gravidez, 160/100 já é urgente e as faixas trazem a ressalva', async () => {
    store.setState({ about: { birthDate: null, purpose: null, pregnant: true } });
    await open({ systolic: 160, diastolic: 100 });
    expect(rntl.screen.getByText('Procure atendimento agora')).toBeTruthy();
    expect(button('Ligar 192')).toBeTruthy();
    expect(rntl.screen.getByText(/^Na gravidez, os limites são outros/)).toBeTruthy();
  });

  test('comum: progresso da semana e concluir', async () => {
    await open();
    expect(rntl.screen.getByText('1 de 5 dias nesta semana')).toBeTruthy();
    expect(rntl.screen.queryByText('Ligar 192')).toBeNull();
    await press(button('Concluir'));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });

  test('sintoma grave com pressão alta: um só botão de 192', async () => {
    await open({ systolic: 185, diastolic: 100, symptoms: 'Falta de ar' });
    expect(rntl.screen.getByText('Procure ajuda agora')).toBeTruthy();
    expect(rntl.screen.getAllByRole('button', { name: 'Ligar 192' })).toHaveLength(1);
  });

  test('na semana guiada, leva à próxima medida', async () => {
    store.setState({ week: { id: 1, started_on: '2026-12-22', ended_on: null } });
    await open();
    expect(rntl.screen.getByText('Faltam 2 medidas de manhã. Espere 1 minuto antes de medir.')).toBeTruthy();
    await press(button('Fazer a próxima medida'));
    expect(mockRouter.push).toHaveBeenCalledWith('/new-reading');
  });

  test('id inexistente tem saída', async () => {
    mockParams = { id: 'abc' };
    await render(h(Result));
    expect(rntl.screen.getByText('Medição não encontrada')).toBeTruthy();
    await press(button('Voltar ao início'));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('Semana guiada', () => {
  const fullDays = (start, count) => Array.from({ length: count }, (_, day) => [7, 20].flatMap(hour => [0, 1, 2].map(minute => {
    const [y, m, d] = addDays(start, day).split('-').map(Number);
    return reading({ id: day * 100 + hour * 3 + minute, created_at: new Date(y, m - 1, d, hour, minute).toISOString() });
  }))).flat();

  test('explica e começa', async () => {
    await render(h(Week));
    expect(rntl.screen.getByText(/3 medidas de manhã e 3 à noite, por 4 a 6 dias/)).toBeTruthy();
    await press(button('Começar a semana'));
    expect(store.getState().startWeek).toHaveBeenCalled();
  });

  test('a média só aparece com 4 dias completos', async () => {
    const start = addDays(dayKey(NOW), -4);
    store.setState({ week: { id: 1, started_on: start, ended_on: null }, readings: fullDays(start, 3) });
    const view = await render(h(Week));
    expect(rntl.screen.getByText('3 de 4 dias completos')).toBeTruthy();
    expect(rntl.screen.queryByText('Sua média na semana')).toBeNull();
    await act(async () => store.setState({ readings: fullDays(start, 4) }));
    await view.rerender(h(Week));
    expect(rntl.screen.getByText('118/76')).toBeTruthy();
    expect(rntl.screen.getByText(/Média abaixo da referência residencial \(130\/80\), em 24 medidas/)).toBeTruthy();
    await press(button('Abrir relatório para o médico'));
    expect(mockRouter.push).toHaveBeenCalledWith('/(graficos)/report');
  });

  test('encerrar pede confirmação', async () => {
    store.setState({ week: { id: 1, started_on: dayKey(NOW), ended_on: null } });
    await render(h(Week));
    confirm.mockResolvedValueOnce(false);
    await press(button('Encerrar esta semana'));
    expect(store.getState().endWeek).not.toHaveBeenCalled();
    await press(button('Encerrar esta semana'));
    expect(store.getState().endWeek).toHaveBeenCalledTimes(1);
  });

  test('prazo vencido sem o mínimo: sem média, oferece recomeçar', async () => {
    const start = addDays(dayKey(NOW), -10);
    store.setState({ week: { id: 1, started_on: start, ended_on: null }, readings: fullDays(start, 2) });
    await render(h(Week));
    expect(rntl.screen.getByText('A semana terminou')).toBeTruthy();
    expect(rntl.screen.queryByText('Sua média na semana')).toBeNull();
    await press(button('Começar uma nova semana'));
    expect(store.getState().startWeek).toHaveBeenCalledTimes(1);
  });
});
