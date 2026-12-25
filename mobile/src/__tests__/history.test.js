const mockRouter = { push: jest.fn(), dismissTo: jest.fn() };
const mockConfirm = jest.fn();
const mockToast = jest.fn();
const mockShare = jest.fn();
const mockWeeks = jest.fn(async () => []);
let mockParams = {};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams, useFocusEffect: effect => require('react').useEffect(effect, [effect]) }));
jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/confirm', () => ({ confirm: (...args) => mockConfirm(...args) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: (...args) => mockToast(...args) }));
jest.mock('@/services/report', () => ({ shareReport: (...args) => mockShare(...args) }));
jest.mock('@/services/localDB', () => ({ getWeeks: () => mockWeeks() }));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { act, fireEvent, render, waitFor } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const useAppStore = require('@/store/useAppStore').default;
const { dayKey } = require('@/lib/dates');
const { historySections, noFilters } = require('@/components/history/history-data');
const HistoryScreen = require('../app/(graficos)/historico').default;
const ReadingScreen = require('../app/(graficos)/medicao').default;
const ReportScreen = require('../app/(graficos)/report').default;

const h = React.createElement;
const now = new Date(2026, 11, 22, 21);
const reading = (id, daysAgo, systolic, diastolic, extra = {}) => ({
  id, client_id: `c${id}`, server_id: id, systolic, diastolic, heart_rate: null, medication_used: null, medication_name: null, symptoms: null,
  notes: null, arm: null, created_at: new Date(2026, 11, 22 - daysAgo, 8).toISOString(), updated_at: '', synced_at: '', sync_error: null, ...extra,
});
const some = [reading(1, 0, 118, 76), reading(2, 1, 146, 92, { medication_used: 1 }), reading(3, 2, 131, 82, { medication_used: 0 }), reading(4, 60, 150, 95)];

beforeEach(() => {
  jest.useFakeTimers({ now, doNotFake: ['setImmediate', 'setTimeout', 'queueMicrotask', 'nextTick'] });
  jest.clearAllMocks();
  mockWeeks.mockResolvedValue([]);
  useAppStore.setState({
    readings: some, loading: false, loadError: null, today: dayKey(now), syncStatus: 'ok', lastSync: null, pendingCount: 0,
    medications: ['Outro'], dataOwner: 0, reminders: [], doses: [], asNeeded: [], intakes: [], loadIntakes: jest.fn(async () => []), about: { birthDate: null, purpose: null, pregnant: null }, loadDoseMarks: jest.fn(async () => []), week: null, profile: { name: 'Maria' }, fetchReadings: jest.fn(async () => {}), deleteReading: jest.fn(async () => {}),
  });
});
afterEach(() => jest.useRealTimers());
const text = value => rntl.screen.queryByText(value);
const press = name => fireEvent.press(rntl.screen.getAllByRole('button', { name })[0]);

describe('lista', () => {
  test('agrupa por dia, com nomes em português', () => {
    const readings = [...some.slice(0, 3), reading(5, 366, 120, 80)];
    expect(historySections(readings, noFilters, dayKey(now)).map(section => section.title))
      .toEqual(['Hoje', 'Ontem', 'dom., 20 de dezembro', 'dom., 21 de dezembro de 2025']);
  });

  test('filtra e ordena sem mexer na lista original', () => {
    const before = [...some];
    const ids = filters => historySections(some, { ...noFilters, ...filters }, dayKey(now)).flatMap(section => section.data.map(item => item.id));
    expect(ids({ tone: 'high' })).toEqual([2, 4]);
    expect(ids({ medication: 'with' })).toEqual([2]);
    expect(ids({ medication: 'without' })).toEqual([3]);
    expect(ids({ order: 'pressure' })).toEqual([4, 2, 3, 1]);
    expect(some).toEqual(before);
  });

  test('resumo do período e histórico inteiro ficam distintos', async () => {
    await render(h(HistoryScreen));
    expect(text('Média de 7 dias: 132/83, em 3 medições')).toBeTruthy();
    expect(text(/4 medições em todo o histórico, não só no período/)).toBeTruthy();
    expect(text(/referência para a média das medidas feitas em casa é 130\/80/)).toBeTruthy();
    await fireEvent.press(rntl.screen.getByRole('radio', { name: '90 dias' }));
    expect(text('Média de 90 dias: 136/86, em 4 medições')).toBeTruthy();
  });

  test('conta os filtros, distingue o vazio e limpa', async () => {
    await render(h(HistoryScreen));
    await press(/Filtrar e ordenar/);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Normal' }));
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Com remédio' }));
    expect(text('2 filtros ativos')).toBeTruthy();
    expect(text('Nada com esses filtros')).toBeTruthy();
    await press('Limpar filtros');
    expect(text(/filtros? ativos?$/)).toBeNull();
    expect(text('Hoje')).toBeTruthy();
  });

  test('sem medições convida a registrar; com erro, oferece tentar de novo', async () => {
    useAppStore.setState({ readings: [] });
    await render(h(HistoryScreen));
    await press('Registrar medição');
    expect(mockRouter.push).toHaveBeenCalledWith('/new-reading');
    await act(() => useAppStore.setState({ loadError: 'Falhou.' }));
    await press('Tentar de novo');
    expect(useAppStore.getState().fetchReadings).toHaveBeenCalled();
  });

  test('tocar em uma medição abre, e ali se edita ou exclui, só depois de confirmar', async () => {
    const { deleteReading } = useAppStore.getState();
    await render(h(HistoryScreen));
    await press(/^Pressão 118 por 76/);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/medicao', params: { id: '1' } });
    mockParams = { id: '1' };
    await render(h(ReadingScreen));
    await press('Editar');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/new-reading', params: { id: '1', from: 'history' } });
    mockConfirm.mockResolvedValueOnce(false);
    await press('Excluir');
    expect(deleteReading).not.toHaveBeenCalled();
    mockConfirm.mockResolvedValue(true);
    deleteReading.mockRejectedValueOnce(new Error('Não foi possível excluir.'));
    await press('Excluir');
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ message: 'Não foi possível excluir.', type: 'error' }));
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    await press('Excluir');
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ message: 'Medição excluída.', type: 'success' }));
    expect(deleteReading).toHaveBeenLastCalledWith(1);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/historico');
  });

  test('conquistas e semana de medição continuam ao alcance', async () => {
    await render(h(HistoryScreen));
    await fireEvent.press(rntl.screen.getByRole('link', { name: /^Conquistas/ }));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/conquistas');
    await fireEvent.press(rntl.screen.getByRole('link', { name: /^Semana de medição/ }));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/week');
  });

  test('5 mil medições não desenham 5 mil cartões', async () => {
    useAppStore.setState({ readings: Array.from({ length: 5000 }, (_, index) => reading(index + 1, Math.floor(index / 3), 130, 80)) });
    await render(h(HistoryScreen));
    expect(rntl.screen.getAllByRole('button', { name: /^Pressão/ }).length).toBeLessThan(60);
  });
});

describe('relatório', () => {
  test('mostra a prévia e compartilha com o nome do perfil', async () => {
    let finish;
    mockShare.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await render(h(ReportScreen));
    expect(text('De 16/12/2026 a 22/12/2026')).toBeTruthy();
    expect(rntl.screen.getAllByText('132/83')).toHaveLength(2);
    expect(text(/só vai para quem você escolher/)).toBeTruthy();
    await press('Compartilhar PDF');
    expect(mockShare).toHaveBeenCalledWith({ days: 7, name: 'Maria', includeDoses: true });
    expect(text('Preparando o PDF…')).toBeTruthy();
    await act(async () => finish());
    expect(text('Compartilhar PDF')).toBeTruthy();
  });

  test('mostra as doses marcadas e deixa não incluir', async () => {
    const plan = { dose: '1 comprimido', weekdays: 127, since: '2026-12-01', endsOn: null };
    useAppStore.setState({
      about: { birthDate: '1960-01-01', purpose: null, pregnant: true },
      reminders: [{ id: 1, key: 'k', name: 'Losartana', hour: 8, minute: 0, enabled: true, plan }],
      loadDoseMarks: jest.fn(async () => [
        { reminderKey: 'k', day: '2026-12-20', name: 'Losartana', status: 'taken', at: '2026-12-20T11:00:00Z', reason: null },
        { reminderKey: 'k', day: '2026-12-21', name: 'Losartana', status: 'skipped', at: '2026-12-21T11:00:00Z', reason: 'Acabou o remédio' },
      ]),
    });
    await render(h(ReportScreen));
    await waitFor(() => expect(text('Losartana, 08:00: marcou 1 de 7 doses, pulou 1 (1 por acabou o remédio), 5 sem marcação.')).toBeTruthy());
    expect(text('Losartana, 1 comprimido, às 08:00. Todos os dias.') && text('66 anos') && text(/está grávida/)).toBeTruthy();
    await fireEvent.press(rntl.screen.getByRole('switch', { name: 'Incluir as doses de remédio' }));
    expect(text(/marcou 1 de 7 doses/)).toBeNull();
    await press('Compartilhar PDF');
    expect(mockShare).toHaveBeenCalledWith({ days: 7, name: 'Maria', includeDoses: false });
  });

  test('os remédios se necessário entram na prévia com o período inteiro, e saem com as doses', async () => {
    const intake = (key, day, hour) => ({ key, medicationKey: 'n', name: 'Dipirona', dose: '1 comprimido', takenAt: new Date(2026, 11, day, hour, 20).toISOString() });
    useAppStore.setState({
      asNeeded: [{ key: 'n', name: 'Dipirona', dose: '1 comprimido', minHours: 6 }, { key: 'm', name: 'Paracetamol', dose: null, minHours: null }],
      loadIntakes: jest.fn(async () => [intake('a', 21, 14), intake('b', 20, 9), intake('c', 1, 9)]),
      reminders: [6, 14, 22].map((hour, id) => ({ id, key: `k${id}`, name: 'Amoxicilina', hour, minute: 0, enabled: true, plan: { dose: null, weekdays: 127, since: null, endsOn: null, everyDays: 2, cycleStart: '2026-12-01' } })),
    });
    await render(h(ReportScreen));
    await waitFor(() => expect(text('Dipirona, 1 comprimido: marcou 2 vezes (20/12 às 09:20 e 21/12 às 14:20).')).toBeTruthy());
    expect(text('Paracetamol: nenhuma vez marcada.') && text('Amoxicilina, às 06:00, 14:00 e 22:00. Dia sim, dia não.')).toBeTruthy();
    await fireEvent.press(rntl.screen.getByRole('switch', { name: 'Incluir as doses de remédio' }));
    expect(text(/^Dipirona/)).toBeNull();
    // Trocou de conta: as tomadas da outra não ficam na tela enquanto as novas são lidas.
    await fireEvent.press(rntl.screen.getByRole('switch', { name: 'Incluir as doses de remédio' }));
    await act(async () => useAppStore.setState({ dataOwner: 1, asNeeded: [], loadIntakes: jest.fn(() => new Promise(() => {})) }));
    expect(text(/^Dipirona/)).toBeNull();
  });

  test('a tomada marcada em outra aba, com o relatório aberto, entra na prévia', async () => {
    const opened = Date.now();
    useAppStore.setState({ asNeeded: [{ key: 'n', name: 'Dipirona', dose: null, minHours: null }] });
    await render(h(ReportScreen));
    await waitFor(() => expect(text('Dipirona: nenhuma vez marcada.')).toBeTruthy());
    const taken = { key: 'a', medicationKey: 'n', name: 'Dipirona', dose: null, takenAt: new Date(opened + 10 * 60_000).toISOString() };
    jest.setSystemTime(opened + 10 * 60_000);
    await act(async () => useAppStore.setState({ intakes: [taken], loadIntakes: jest.fn(async () => [taken]) }));
    await waitFor(() => expect(text(/^Dipirona: marcou 1 vez/)).toBeTruthy());
  });

  test('mostra o erro e deixa tentar de novo', async () => {
    mockShare.mockRejectedValue(new Error('Não foi possível gerar o relatório. Tente de novo.'));
    await render(h(ReportScreen));
    await press('Compartilhar PDF');
    await waitFor(() => expect(text(/Não foi possível gerar/)).toBeTruthy());
    expect(text('Compartilhar PDF')).toBeTruthy();
  });

  test('oferece a semana guiada mais recente, mesmo encerrada', async () => {
    const week = { id: 2, started_on: '2026-12-14', ended_on: '2026-12-20' };
    mockWeeks.mockResolvedValue([week, { id: 1, started_on: '2026-10-01', ended_on: '2026-10-07' }]);
    await render(h(ReportScreen));
    await waitFor(() => expect(text('Semana guiada, 14/12 a 20/12')).toBeTruthy());
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Semana guiada, 14/12 a 20/12' }));
    expect(text('Semana guiada, de 14/12/2026 a 20/12/2026')).toBeTruthy();
    await press('Compartilhar PDF');
    expect(mockShare).toHaveBeenCalledWith({ week, name: 'Maria', includeDoses: true });
  });

  test('período sem medições não oferece arquivo', async () => {
    useAppStore.setState({ readings: [some[3]] });
    await render(h(ReportScreen));
    expect(text('Sem medições neste período')).toBeTruthy();
    expect(text('Compartilhar PDF')).toBeNull();
  });
});
