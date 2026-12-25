// Corrigir doses, a tela dos últimos dias e os remédios "se necessário", com o store simulado.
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
  isAlarmSupported: () => true, remindAgain: jest.fn(), getReminderState: jest.fn(async () => ({ permission: true })), getAlertSettings: jest.fn(async () => ({ snoozeMinutes: 10 })),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const rntl = require('@testing-library/react-native');
const { act, fireEvent, render } = rntl;
const { router, params, navigation } = require('expo-router');
const { showToast } = require('@/components/ui/snackbar');
const { confirm } = require('@/lib/confirm');
const store = require('@/store/useAppStore').default;
const { NowCard } = require('@/components/home/now-card');
const { AsNeededSection } = require('@/components/medications/as-needed-section');
const { resolveTaken } = require('@/components/medications/taken-time');
const { DoseRow } = require('@/components/settings/dose-row');
const PastDosesScreen = require('../app/(remedios)/doses').default;
const AsNeededScreen = require('../app/(remedios)/se-necessario').default;

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const PLAN = { dose: null, weekdays: 127, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1, everyDays: null, cycleStart: null };
const dose = change => ({
  id: 7, key: 'k7', name: 'Losartana', hour: 8, minute: 0, enabled: true, plan: PLAN, takenAt: null, skippedAt: null, skipReason: null, left: null, ...change,
});
const button = name => rntl.screen.getByRole('button', { name });
const press = name => fireEvent.press(button(name));
const field = label => rntl.screen.getByLabelText(label);
const seen = text => rntl.screen.queryByText(text) !== null;
const missing = name => rntl.screen.queryByRole('button', { name }) === null;
const open = async element => {
  const view = await render(element);
  await act(async () => {});
  return view;
};
const show = (Component, props) => open(React.createElement(Component, props));
const typeTime = async (hour, minute, which) => {
  await fireEvent.changeText(field(`Hora, ${which}`), hour);
  await fireEvent.changeText(field(`Minutos, ${which}`), minute);
};
const markDose = () => store.getState().markDose;
const setNow = now => jest.setSystemTime(now);

beforeEach(() => {
  jest.useFakeTimers({ now: at(22, 10), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  jest.clearAllMocks();
  confirm.mockResolvedValue(true);
  delete params.id;
  store.setState({
    dataOwner: 0, today: '2026-12-22', loading: false, loadError: null, doses: [], asNeeded: [], intakes: [],
    markDose: jest.fn(async () => {}), loadPastDoses: jest.fn(async () => []), fetchReadings: jest.fn(async () => {}),
    saveAsNeeded: jest.fn(async () => {}), deleteAsNeeded: jest.fn(async () => {}),
    addIntake: jest.fn(async (medicationKey, when) => {
      store.setState(({ intakes }) => ({ intakes: [{ key: `novo${intakes.length}`, medicationKey, name: 'Dipirona', dose: null, takenAt: when.toISOString() }, ...intakes] }));
    }),
    updateIntake: jest.fn(async (key, when) => {
      store.setState(({ intakes }) => ({ intakes: intakes.map(item => (item.key === key ? { ...item, takenAt: when.toISOString() } : item)) }));
    }),
    deleteIntake: jest.fn(async key => { store.setState(({ intakes }) => ({ intakes: intakes.filter(item => item.key !== key) })); }),
  }, true);
});
afterEach(() => jest.useRealTimers());

describe('de que dia é a hora digitada', () => {
  const resolve = (day, slot, typed, now, late = 3) => resolveTaken({ day, hour: slot, minute: 0 }, { hour: typed[0], minute: typed[1] }, now, late)?.at ?? null;
  test.each([
    ['23h tomada à 0h10', '2026-12-21', 23, [0, 10], at(22, 0, 20), at(22, 0, 10)],
    ['23h tomada à 0h10, corrigida no outro dia', '2026-12-20', 23, [0, 10], at(22, 10), at(21, 0, 10)],
    ['23h adiantada para as 22h', '2026-12-21', 23, [22, 0], at(22, 10), at(21, 22)],
    ['0h da meia-noite tomada às 23h50', '2026-12-22', 0, [23, 50], at(22, 10), at(21, 23, 50)],
    ['8h tomada só à noite', '2026-12-21', 8, [21, 0], at(22, 10), at(21, 21)],
    ['20h tomada na manhã seguinte', '2026-12-21', 20, [8, 0], at(22, 10), at(22, 8)],
    ['20h tomada cedo no mesmo dia', '2026-12-22', 20, [8, 0], at(22, 21), at(22, 8)],
    ['hora que não chegou', '2026-12-22', 8, [11, 0], at(22, 10), null],
    ['23h, à 0h20, com 0h30 digitado', '2026-12-21', 23, [0, 30], at(22, 0, 20), null],
  ])('%s', (_, day, slot, typed, now, expected) => {
    expect(resolve(day, slot, typed, now)).toEqual(expected);
  });

  test('uma tomada já marcada vai para o mais perto, antes ou depois', () => {
    expect(resolve('2026-12-22', 0, [23, 40], at(22, 10), 1)).toEqual(at(21, 23, 40));
    expect(resolve('2026-12-22', 9, [8, 0], at(22, 10), 1)).toEqual(at(22, 8));
  });
});

describe('corrigir uma dose', () => {
  test('"Tomei" segue em um toque; em outra hora mostra o que vai gravar e recusa o futuro', async () => {
    await show(DoseRow, { dose: dose() });
    await press('Tomei: Losartana das 08:00');
    expect(markDose()).toHaveBeenLastCalledWith(7, 'taken', null);
    await press('Tomei em outra hora: Losartana das 08:00');
    expect(seen('Vai ficar gravado: hoje, 22/12, às 08:00.')).toBe(true);
    await typeTime('11', '30', 'Losartana das 08:00');
    expect(seen('Essa hora ainda não chegou. Digite a hora em que você já tomou.')).toBe(true);
    await press('Salvar esta hora: Losartana das 08:00');
    await typeTime('9', '', 'Losartana das 08:00');
    await press('Salvar esta hora: Losartana das 08:00');
    expect(seen('De 0 a 59.')).toBe(true);
    expect(markDose()).toHaveBeenCalledTimes(1);
    await typeTime('9', '15', 'Losartana das 08:00');
    await press('Salvar esta hora: Losartana das 08:00');
    expect(markDose()).toHaveBeenLastCalledWith(7, 'taken', null, { day: '2026-12-22', at: at(22, 9, 15) });
    expect(missing(/^Salvar esta hora/)).toBe(true);
  });

  test('de madrugada, a das 23h tomada à 0h10 é gravada no dia certo, que aparece', async () => {
    setNow(at(22, 0, 30));
    await show(DoseRow, { dose: dose({ hour: 23, takenAt: at(21, 23, 5).toISOString() }) });
    await press('Mudar a hora: Losartana das 23:00');
    expect(seen('Vai ficar gravado: ontem, 21/12, às 23:05.')).toBe(true);
    await typeTime('0', '10', 'Losartana das 23:00');
    expect(seen('Vai ficar gravado: hoje, 22/12, às 00:10.')).toBe(true);
    await press('Salvar esta hora: Losartana das 23:00');
    expect(markDose()).toHaveBeenLastCalledWith(7, 'taken', null, { day: '2026-12-21', at: at(22, 0, 10) });
  });

  test('se o dia deduzido não for o certo, a pessoa troca', async () => {
    await show(DoseRow, { dose: dose({ takenAt: at(21, 21).toISOString() }), day: '2026-12-21' });
    const which = 'Losartana das 08:00, ontem';
    await press(`Mudar a hora: ${which}`);
    await press('Foi em outro dia');
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'domingo, 20/12' }));
    expect(seen('Vai ficar gravado: domingo, 20/12, às 21:00.')).toBe(true);
    // Outra hora volta à dedução.
    await typeTime('7', '30', which);
    expect(seen('Vai ficar gravado: ontem, 21/12, às 07:30.')).toBe(true);
  });

  test('a falha é dita e mantém o que foi digitado', async () => {
    store.setState({ markDose: jest.fn(async () => { throw new Error('Não gravou.'); }) });
    await show(DoseRow, { dose: dose() });
    await press('Tomei em outra hora: Losartana das 08:00');
    await press('Salvar esta hora: Losartana das 08:00');
    expect(showToast).toHaveBeenCalledWith({ type: 'error', message: 'Não gravou.' });
    expect(field('Hora, Losartana das 08:00').props.value).toBe('08');
  });

  test('no cartão "Agora", vale para todos do horário', async () => {
    await show(NowCard, { doses: [dose(), dose({ id: 8, key: 'k8', name: 'Enalapril' })], at: at(22, 8), now: at(22, 10) });
    await press(/^Tomei em outra hora/);
    await typeTime('8', '20', 'Losartana, Enalapril, das 08:00');
    await press(/^Salvar esta hora/);
    const when = { day: '2026-12-22', at: at(22, 8, 20) };
    expect(markDose().mock.calls).toEqual([[7, 'taken', null, when], [8, 'taken', null, when]]);
  });
});

describe('doses dos últimos dias', () => {
  const list = [
    dose({ day: '2026-12-22', takenAt: at(22, 8, 5).toISOString() }), dose({ day: '2026-12-21' }),
    dose({ day: '2026-12-20', skippedAt: at(20, 9).toISOString(), skipReason: 'Esqueci' }),
  ];

  test('agrupa por dia, com o dia nos rótulos, e um dia passado mostra a hora antes de gravar', async () => {
    store.setState({ loadPastDoses: jest.fn(async () => list) });
    await show(PastDosesScreen);
    expect(rntl.screen.getAllByRole('header').map(node => node.props.children)).toEqual(['Hoje', 'Ontem', 'Domingo, 20 de dezembro']);
    expect(field('Losartana das 08:00, domingo, 20 de dezembro. Marcado como não tomado. Motivo: Esqueci')).toBeTruthy();
    await press('Tomei: Losartana das 08:00, ontem');
    expect(markDose()).not.toHaveBeenCalled();
    expect(seen('Vai ficar gravado: ontem, 21/12, às 08:00.')).toBe(true);
    await press('Salvar esta hora: Losartana das 08:00, ontem');
    expect(markDose()).toHaveBeenLastCalledWith(7, 'taken', null, { day: '2026-12-21', at: at(21, 8) });
    await press('Não tomei: Losartana das 08:00, ontem');
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Esqueci' }));
    await press('Marcar como não tomado');
    expect(markDose()).toHaveBeenLastCalledWith(7, 'skipped', 'Esqueci', { day: '2026-12-21', at: undefined });
    await press('Desfazer: Losartana das 08:00, domingo, 20 de dezembro');
    expect(markDose()).toHaveBeenLastCalledWith(7, null, null, { day: '2026-12-20', at: undefined });
  });

  test('relê depois de uma marcação; vazio e erro têm saída', async () => {
    const loadPastDoses = jest.fn(async () => []);
    store.setState({ loadPastDoses });
    await show(PastDosesScreen);
    expect(seen('Nenhuma dose por aqui')).toBe(true);
    loadPastDoses.mockResolvedValue(list);
    await act(async () => store.setState({ doses: [] }));
    expect(seen('Ontem')).toBe(true);
    loadPastDoses.mockRejectedValueOnce(new Error('Não leu.'));
    await act(async () => store.setState({ doses: [] }));
    expect(seen('Não leu.') && seen('Ontem')).toBe(true);
    await press('Tentar de novo');
    expect(seen('Não leu.')).toBe(false);
  });

  test('na troca de conta, as doses da outra pessoa saem na hora', async () => {
    store.setState({ loadPastDoses: jest.fn(async () => list) });
    await show(PastDosesScreen);
    await act(async () => store.setState({ dataOwner: 1, loading: true, loadPastDoses: jest.fn(async () => []) }));
    expect(seen('Ontem')).toBe(false);
    expect(field('Carregando as doses')).toBeTruthy();
    await act(async () => store.setState({ loading: false }));
    expect(seen('Nenhuma dose por aqui')).toBe(true);
  });
});

describe('se necessário', () => {
  const dipirona = { key: 'n', name: 'Dipirona', dose: '1 comprimido', minHours: 6 };
  const intake = (key, when) => ({ key, medicationKey: 'n', name: 'Dipirona', dose: null, takenAt: when.toISOString() });

  test('vazio é só uma linha para adicionar', async () => {
    await show(AsNeededSection);
    expect(seen('Se necessário')).toBe(false);
    await fireEvent.press(rntl.screen.getByRole('link', { name: /^Adicionar remédio se necessário/ }));
    expect(router.push).toHaveBeenCalledWith('/(remedios)/se-necessario');
  });

  test('marca agora, com a última e quantas hoje, e desfaz', async () => {
    store.setState({ asNeeded: [dipirona], intakes: [intake('b', at(22, 3)), intake('a', at(21, 14, 20))] });
    await show(AsNeededSection);
    expect(button('Dipirona. 1 comprimido. Intervalo anotado: 6 horas. Última: hoje, às 03:00. Hoje: 1 vez')).toBeTruthy();
    await press('Tomei agora: Dipirona');
    // 7 horas depois: nada a perguntar.
    expect(confirm).not.toHaveBeenCalled();
    expect(store.getState().addIntake).toHaveBeenCalledWith('n', at(22, 10));
    expect(seen('Última: hoje, às 10:00') && seen('Hoje: 2 vezes')).toBe(true);
    const toast = showToast.mock.lastCall[0];
    expect(toast).toMatchObject({ message: 'Marcado: Dipirona, agora.', actionLabel: 'Desfazer' });
    await act(async () => toast.onAction());
    expect(store.getState().deleteIntake).toHaveBeenCalledWith('novo2');
    expect(seen('Última: hoje, às 03:00')).toBe(true);
  });

  test('antes do intervalo anotado, pergunta com os fatos e não impede', async () => {
    store.setState({ asNeeded: [dipirona], intakes: [intake('a', at(22, 7))] });
    await show(AsNeededSection);
    confirm.mockResolvedValueOnce(false);
    await press('Tomei agora: Dipirona');
    expect(confirm.mock.lastCall[0].message).toBe('Você anotou um intervalo de 6 horas. A última foi há 3 horas.');
    expect(store.getState().addIntake).not.toHaveBeenCalled();
    await press('Tomei agora: Dipirona');
    expect(store.getState().addIntake).toHaveBeenCalledTimes(1);
  });

  test('o desfazer não alcança a conta seguinte', async () => {
    store.setState({ asNeeded: [dipirona] });
    await show(AsNeededSection);
    await press('Tomei agora: Dipirona');
    await act(async () => store.setState({ dataOwner: 1 }));
    await act(async () => showToast.mock.lastCall[0].onAction());
    expect(store.getState().deleteIntake).not.toHaveBeenCalled();
  });

  test('corrige a hora na mesma marcação, ou apaga', async () => {
    store.setState({ asNeeded: [dipirona], intakes: [intake('b', at(22, 9)), intake('a', at(21, 14, 20))] });
    await show(AsNeededSection);
    await press(/^Corrigir o que marquei/);
    await press('Mudar a hora: Dipirona, hoje, às 09:00');
    await typeTime('8', '30', 'Dipirona, hoje, às 09:00');
    await press(/^Salvar esta hora/);
    const { addIntake, updateIntake, deleteIntake } = store.getState();
    expect(updateIntake).toHaveBeenCalledWith('b', at(22, 8, 30));
    expect(addIntake).not.toHaveBeenCalled();
    expect(deleteIntake).not.toHaveBeenCalled();
    await press('Apagar: Dipirona, ontem, às 14:20');
    expect(deleteIntake).toHaveBeenLastCalledWith('a');
  });

  test('cadastra: nome obrigatório, intervalo de 1 a 72 e o resto opcional', async () => {
    await show(AsNeededScreen);
    await press('Salvar');
    expect(seen('Digite o nome do remédio.')).toBe(true);
    await fireEvent.changeText(field('Nome do remédio'), 'Dipirona');
    await fireEvent.changeText(field('Intervalo mínimo da receita, em horas (opcional)'), '73');
    await press('Salvar');
    expect(seen(/de 1 a 72/)).toBe(true);
    expect(mockGuard.active).toBe(true);
    await fireEvent.changeText(field('Intervalo mínimo da receita, em horas (opcional)'), '');
    await press('Salvar');
    expect(store.getState().saveAsNeeded).toHaveBeenCalledWith({ key: undefined, name: 'Dipirona', dose: null, minHours: null });
    expect(router.dismissTo).toHaveBeenCalledWith('/(remedios)/remedios');
    mockGuard.callback({ data: { action: 'sair' } });
    expect(navigation.dispatch).toHaveBeenCalledWith('sair');
  });

  test('edita, exclui só depois de confirmar, e não mostra o de outra conta', async () => {
    params.id = 'n';
    store.setState({ asNeeded: [dipirona], deleteAsNeeded: jest.fn(async () => { store.setState({ asNeeded: [] }); }) });
    await show(AsNeededScreen);
    expect(field('Intervalo mínimo da receita, em horas (opcional)').props.value).toBe('6');
    await fireEvent.changeText(field('Dose (opcional)'), '2 comprimidos');
    // O que mudou em outro aparelho e não foi tocado aqui é mantido.
    await act(async () => store.setState({ asNeeded: [{ ...dipirona, minHours: 8 }] }));
    await press('Salvar');
    expect(store.getState().saveAsNeeded).toHaveBeenCalledWith({ key: 'n', name: 'Dipirona', dose: '2 comprimidos', minHours: 8 });
    confirm.mockResolvedValueOnce(false);
    await press('Excluir remédio');
    expect(store.getState().deleteAsNeeded).not.toHaveBeenCalled();
    await press('Excluir remédio');
    expect(store.getState().deleteAsNeeded).toHaveBeenCalledWith('n');
    expect(seen('Remédio não encontrado')).toBe(false);
    await act(async () => store.setState({ dataOwner: 1, asNeeded: [dipirona] }));
    expect(seen('Remédio não encontrado')).toBe(true);
  });
});

