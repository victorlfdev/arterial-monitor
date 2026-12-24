jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map();
  return {
    data,
    getItem: jest.fn(async key => data.get(key) ?? null),
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async key => { data.delete(key); },
  };
});
jest.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0, SECRET: 1 }, getEnrolledLevelAsync: jest.fn(), authenticateAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));

const React = require('react');
const { AppState, Linking, Text } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const asyncStorage = require('@react-native-async-storage/async-storage');
const auth = require('expo-local-authentication');
const { loadAppLock, useAppLock, watchAppLock } = require('@/services/app-lock');
const { LockGate } = require('@/components/lock/lock-gate');
const { PrivacySection } = require('@/components/settings/privacy-section');

const KEY = '@pressaoviva_bloqueio';
const storage = asyncStorage.data;
const h = React.createElement;
const CANCELLED = { success: false, error: 'user_cancel' };
const seen = text => rntl.screen.queryByText(text) !== null;
const press = async (name, role = 'button') => { await fireEvent.press(rntl.screen.getByRole(role, { name })); await act(async () => {}); };
const state = () => useAppLock.getState();

let listeners;
let mounts;
let unwatch;
const go = status => act(async () => [...listeners].forEach(listener => listener(status)));
function Content() {
  React.useEffect(() => { mounts += 1; }, []);
  return h(Text, null, 'MEDIÇÕES');
}
const open = async (child = h(Content)) => {
  await loadAppLock();
  unwatch = watchAppLock();
  await render(h(LockGate, null, child));
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date(2026, 11, 24, 8), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  storage.clear();
  listeners = [];
  mounts = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => { listeners = listeners.filter(item => item !== listener); } };
  });
  auth.getEnrolledLevelAsync.mockResolvedValue(1);
  auth.authenticateAsync.mockResolvedValue({ success: true });
  useAppLock.setState({ enabled: null, locked: false, covered: false, opened: false });
});
afterEach(() => { unwatch?.(); jest.useRealTimers(); });

test('desligado: abre direto e não pede nada', async () => {
  await open();
  await go('background');
  jest.advanceTimersByTime(3_600_000);
  await go('active');
  expect(seen('MEDIÇÕES')).toBe(true);
  expect(auth.authenticateAsync).not.toHaveBeenCalled();
});

test('ao abrir: o conteúdo nem é montado até desbloquear, e o 192 funciona', async () => {
  storage.set(KEY, '1');
  auth.authenticateAsync.mockResolvedValue(CANCELLED);
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await open();
  expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  expect(mounts).toBe(0);
  await press('Ligar 192');
  expect(openURL).toHaveBeenCalledWith('tel:192');
  // A tela de senha do sistema também gera estes eventos: não pode virar um ciclo de pedidos.
  await go('background');
  await go('active');
  expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  auth.authenticateAsync.mockResolvedValue({ success: true });
  await press('Desbloquear');
  expect(mounts).toBe(1);
});

test('fora do app: some na hora; volta sem pedir até 1 minuto e bloqueia depois, sem perder a tela', async () => {
  storage.set(KEY, '1');
  await open();
  const hidden = () => rntl.screen.getByTestId('app-content', { includeHiddenElements: true }).props.importantForAccessibility === 'no-hide-descendants';
  await go('background');
  expect(hidden()).toBe(true);
  jest.advanceTimersByTime(60_000);
  await go('active');
  expect(hidden()).toBe(false);
  expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);

  await go('background');
  jest.advanceTimersByTime(60_001);
  auth.authenticateAsync.mockResolvedValue(CANCELLED);
  await go('active');
  expect(hidden() && seen('PressãoViva bloqueado')).toBe(true);
  auth.authenticateAsync.mockResolvedValue({ success: true });
  await press('Desbloquear');
  expect(hidden() || seen('PressãoViva bloqueado')).toBe(false);
  expect(mounts).toBe(1);
});

test('demorar na tela de senha do sistema não bloqueia de novo', async () => {
  storage.set(KEY, '1');
  let answer;
  auth.authenticateAsync.mockReturnValue(new Promise(resolve => { answer = resolve; }));
  await open();
  await go('background');
  jest.advanceTimersByTime(120_000);
  await act(async () => answer({ success: true }));
  await go('active');
  expect(state()).toMatchObject({ locked: false, covered: false });
});

test('sem bloqueio de tela no aparelho: explica, libera e desliga', async () => {
  storage.set(KEY, '1');
  auth.getEnrolledLevelAsync.mockResolvedValue(0);
  await open();
  expect(seen('O bloqueio do app foi desligado')).toBe(true);
  expect(mounts).toBe(0);
  await press('Abrir o PressãoViva');
  expect(mounts).toBe(1);
  expect(state().enabled).toBe(false);
  expect(storage.has(KEY)).toBe(false);
});

test('falha ao pedir não libera; muitas tentativas explica', async () => {
  storage.set(KEY, '1');
  auth.authenticateAsync.mockRejectedValue(new Error('sem atividade'));
  await open();
  expect(seen('Não foi possível desbloquear. Tente de novo.')).toBe(true);
  auth.authenticateAsync.mockResolvedValue({ success: false, error: 'lockout' });
  await press('Desbloquear');
  expect(seen(/Foram muitas tentativas/)).toBe(true);
  expect(mounts).toBe(0);
});

test('armazenamento ilegível: na dúvida, bloqueia', async () => {
  asyncStorage.getItem.mockRejectedValueOnce(new Error('disco'));
  await loadAppLock();
  expect(state()).toMatchObject({ enabled: true, locked: true });
});

describe('ligar e desligar', () => {
  const label = 'Pedir desbloqueio para abrir o app';

  test('exige bloqueio de tela no aparelho e uma confirmação', async () => {
    await open(h(PrivacySection));
    auth.getEnrolledLevelAsync.mockResolvedValue(0);
    await press(label, 'switch');
    expect(seen(/Este aparelho não tem bloqueio de tela/)).toBe(true);
    auth.getEnrolledLevelAsync.mockResolvedValue(1);
    auth.authenticateAsync.mockResolvedValueOnce(CANCELLED);
    await press(label, 'switch');
    expect(state().enabled).toBe(false);
    await press(label, 'switch');
    expect(state().enabled).toBe(true);
    expect(storage.get(KEY)).toBe('1');
    expect(seen('PressãoViva bloqueado')).toBe(false);
  });

  test('desligar também pede confirmação', async () => {
    storage.set(KEY, '1');
    await open(h(PrivacySection));
    auth.authenticateAsync.mockResolvedValueOnce(CANCELLED);
    await press(label, 'switch');
    expect(storage.get(KEY)).toBe('1');
    await press(label, 'switch');
    expect(storage.has(KEY)).toBe(false);
  });
});
