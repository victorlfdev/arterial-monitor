const mockToast = jest.fn();
jest.mock('@/components/ui/snackbar', () => ({ showToast: (...args) => mockToast(...args) }));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { fireEvent, render, waitFor } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const useAppStore = require('@/store/useAppStore').default;
const { achievements } = require('@/lib/achievements');
const { nextGoals, streakMessage, weekMessage } = require('@/components/history/goals');
const { weeklyGoal } = require('@/lib/readingStats');
const AchievementsScreen = require('../app/(conquistas)/conquistas').default;

const now = new Date(2026, 11, 22, 21); // terça-feira
const on = (...daysAgo) => daysAgo.map(days => ({ id: days, systolic: 190, diastolic: 115, created_at: new Date(2026, 11, 22 - days, 8).toISOString() }));
const text = value => rntl.screen.queryByText(value);

beforeEach(() => {
  jest.useFakeTimers({ now, doNotFake: ['setImmediate', 'setTimeout', 'queueMicrotask', 'nextTick'] });
  jest.clearAllMocks();
  useAppStore.setState({
    readings: on(1, 2, 3, 4), streakPauses: [], weeksCompleted: 0, dosesTaken: 0, today: '2026-12-22', loading: false, loadError: null,
    togglePauseToday: jest.fn(async () => {}), fetchReadings: jest.fn(async () => {}),
  });
});
afterEach(() => jest.useRealTimers());

test('meta de dias seguidos conta a sequência atual, não o recorde', () => {
  const all = achievements({ readings: on(10, 11, 12, 13, 14), pauses: [], weeksCompleted: 0, dosesTaken: 29, today: now });
  const goals = nextGoals(all, 0);
  expect(goals.find(goal => goal.id === 'streak-7')).toMatchObject({ current: 0, remaining: 'Faltam 7 dias seguidos' });
  expect(goals[0]).toMatchObject({ id: 'doses-30', remaining: 'Falta 1 dose' });
  expect(goals.some(goal => goal.id === 'weekly-goal')).toBe(false);
});

test('mensagens não culpam nem prometem o impossível', () => {
  expect(weekMessage(weeklyGoal(on(0, 1), now))).toBe('Faltam 3 dias até domingo.');
  expect(weekMessage(weeklyGoal([], new Date(2026, 11, 26, 21)))).toMatch(/tudo bem/);
  expect(streakMessage({ current: 0, longest: 6, measuredToday: false, pausedToday: false })).toMatch(/^Recomece quando puder/);
});

test('mostra semana, sequência, próximas metas e conquistadas', async () => {
  await render(React.createElement(AchievementsScreen));
  expect(text('1 de 5 dias com medição')).toBeTruthy();
  expect(text('4 dias seguidos')).toBeTruthy();
  expect(text('Meça hoje para chegar a 5 dias.')).toBeTruthy();
  expect(text('4 de 7. Faltam 3 dias seguidos')).toBeTruthy();
  expect(rntl.screen.getByLabelText(/^Conquistada: 3 dias seguidos/)).toBeTruthy();
  expect(text(/%/)).toBeNull();
});

test('pausar explica o efeito e mostra a falha', async () => {
  const { togglePauseToday } = useAppStore.getState();
  await render(React.createElement(AchievementsScreen));
  expect(text(/Pausar não quebra a sequência/)).toBeTruthy();
  togglePauseToday.mockRejectedValueOnce(new Error('Não foi possível alterar a pausa. Tente de novo.'));
  await fireEvent.press(rntl.screen.getByRole('button', { name: 'Pausar hoje' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' })));
  await rntl.act(() => useAppStore.setState({ streakPauses: ['2026-12-22'] }));
  expect(rntl.screen.getByRole('button', { name: 'Retirar a pausa' })).toBeTruthy();
  await rntl.act(() => useAppStore.setState({ readings: on(0, 1), streakPauses: [] }));
  expect(rntl.screen.queryByRole('button', { name: /pausa/i })).toBeNull();
});
