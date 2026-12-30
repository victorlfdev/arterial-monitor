// A primeira abertura pelo layout raiz, com store e serviços simulados.
jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map();
  return {
    data,
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async key => { data.delete(key); },
  };
});
jest.mock('expo-router', () => {
  const router = { navigate: jest.fn(), dismissTo: jest.fn(), push: jest.fn() };
  return { router, useRouter: () => router, useFocusEffect: effect => require('react').useEffect(effect, [effect]) };
});
jest.mock('expo-router/react-navigation', () => ({ DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, ThemeProvider: ({ children }) => children }));
jest.mock('expo-navigation-bar', () => ({ NavigationBar: () => null }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => {}), hideAsync: jest.fn(async () => {}) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/app-tabs', () => ({ AppTabs: () => require('react').createElement(require('react-native').Text, null, 'ABAS') }));
jest.mock('@/components/settings/alarm-check', () => ({ AlarmCheck: () => require('react').createElement(require('react-native').Text, null, 'CONFERÊNCIA') }));
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true), choose: jest.fn(async () => null) }));
jest.mock('@/services/google', () => ({ isGoogleSignInSupported: jest.fn(() => true) }));
jest.mock('@/services/notifications', () => ({
  configureNotifications: jest.fn(), getReminderState: jest.fn(), getAlertSettings: jest.fn(), saveAlertSettings: jest.fn(), askPermission: jest.fn(),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

jest.setTimeout(20_000); // Percorre muitas telas: com a máquina ocupada, passa dos 5 s.

const React = require('react');
const { BackHandler } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
const rntl = require('@testing-library/react-native');
const storage = require('@react-native-async-storage/async-storage').data;
const { router } = require('expo-router');
const splash = require('expo-splash-screen');
const { isGoogleSignInSupported } = require('@/services/google');
const notifications = require('@/services/notifications');
const { useAppLock } = require('@/services/app-lock');
const store = require('@/store/useAppStore').default;
const RootLayout = require('@/app/_layout').default;
const { readBirth } = require('@/components/onboarding/about-model');

const STEP_KEY = '@pressaoviva_onboarding_passo';
const ANA = { id: 'a', email: 'ana@example.com', name: 'Ana Google' };
const NOTHING = { birthDate: null, purpose: null, pregnant: null, sex: null };
const at = (enabled, hour) => ({ enabled, hour, minute: 0 });
const seen = text => rntl.screen.queryAllByText(text).length > 0;
const press = async (name, role = 'button') => { await fireEvent.press(rntl.screen.getByRole(role, { name })); await act(async () => {}); };
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const step = () => JSON.parse(storage.get(STEP_KEY)).step;

let view;
let backHandlers;
const pressBack = async () => {
  let handled;
  await act(async () => { handled = [...backHandlers].reverse().some(handler => handler()); });
  return handled;
};
const open = async () => {
  view = await render(React.createElement(RootLayout));
  await act(async () => {});
};
/** Fecha o app e abre de novo: memória nova, o mesmo armazenamento. */
const reopen = async state => {
  await view.unmount();
  useAppLock.setState({ enabled: null, locked: false, covered: false, opened: false });
  store.setState(state);
  await open();
};

beforeEach(() => {
  jest.clearAllMocks();
  storage.clear();
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    backHandlers.push(handler);
    return { remove: () => { backHandlers = backHandlers.filter(item => item !== handler); } };
  });
  isGoogleSignInSupported.mockReturnValue(true);
  let settings = { morning: at(false, 8), evening: at(false, 20), measurementAlarm: false, hideNames: false, voice: false, snoozeMinutes: 10 };
  notifications.getAlertSettings.mockImplementation(async () => settings);
  notifications.saveAlertSettings.mockImplementation(async change => (settings = { ...settings, ...change }));
  notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: true });
  useAppLock.setState({ enabled: null, locked: false, covered: false, opened: false });
  store.setState({
    account: null, accountWork: null, dataOwner: 0, onboarded: false, loadError: null, readings: [], reminders: [], doses: [],
    profile: { name: '' }, about: NOTHING,
    init: jest.fn(), signIn: jest.fn(async () => null), fetchReadings: jest.fn(async () => {}), restoreReminders: jest.fn(async () => {}),
    setName: jest.fn(async name => store.setState({ profile: { name: name.trim() } })),
    setAbout: jest.fn(async change => store.setState(state => ({ about: { ...state.about, ...change } }))),
    saveReminder: jest.fn(async reminder => store.setState(state => ({ reminders: [...state.reminders, { id: 1, key: 'k', ...reminder }] }))),
    finishOnboarding: jest.fn(async () => store.setState({ onboarded: true })),
  }, true);
});
afterEach(async () => { await view?.unmount(); view = null; });

test('enquanto não se sabe, nem as abas nem a primeira abertura aparecem; quem já usava vai direto', async () => {
  store.setState({ onboarded: null });
  await open();
  expect(seen('ABAS') || seen('Boas-vindas ao PressãoViva')).toBe(false);
  expect(splash.hideAsync).not.toHaveBeenCalled();
  await act(async () => store.setState({ onboarded: true }));
  expect(seen('ABAS')).toBe(true);
  expect(splash.hideAsync).toHaveBeenCalled();
  expect(storage.has(STEP_KEY)).toBe(false);
});

test('banco que não abriu: o app mostra o erro em vez de esperar para sempre', async () => {
  store.setState({ onboarded: null, loadError: 'Não abriu.' });
  await open();
  expect(seen('ABAS')).toBe(true);
});

test('sem conta, do começo ao fim', async () => {
  await open();
  expect(seen('ABAS')).toBe(false);
  await press('Usar sem conta');
  expect(rntl.screen.getByLabelText('Passo 1 de 6')).toBeTruthy();

  await press('Continuar');
  expect(seen('Digite como quer ser chamado.')).toBe(true);
  await type('Como quer ser chamado', ' Ana ');
  await type('Data de nascimento (opcional)', '05031950');
  expect(seen('Está grávida? (opcional)')).toBe(false);
  await press('Feminino', 'radio');
  await press('Sim', 'radio');
  await press('Continuar');
  expect(store.getState().setName).toHaveBeenCalledTimes(1);
  expect(store.getState().setAbout).toHaveBeenCalledWith({ birthDate: '1950-03-05', pregnant: true, sex: 'female' });

  expect(rntl.screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await press('Preparar uma consulta', 'radio');
  await press('Continuar');

  await type('Horário da manhã', '07:30');
  await press('Medir à noite', 'switch');
  await press('Ligar lembretes');
  expect(notifications.saveAlertSettings).toHaveBeenCalledWith({ morning: { enabled: true, hour: 7, minute: 30 }, evening: at(false, 20) });

  await press('Salvar remédio');
  expect(seen('Digite o nome do remédio.')).toBe(true);
  await type('Nome do remédio', 'Losartana');
  await press('08:00', 'radio');
  await press('Salvar remédio');
  expect(store.getState().saveReminder).toHaveBeenCalledWith({ name: 'Losartana', hour: 8, minute: 0, enabled: true });

  expect(seen('CONFERÊNCIA')).toBe(true);
  await press('Continuar');
  expect(rntl.screen.getByLabelText('Passo 6 de 6')).toBeTruthy();
  expect(router.navigate).not.toHaveBeenCalled();
  await press('Começar a semana guiada');
  expect(store.getState().finishOnboarding).toHaveBeenCalledTimes(1);
  expect(seen('ABAS')).toBe(true);
  expect(router.navigate).toHaveBeenCalledWith('/week');
  expect(storage.has(STEP_KEY)).toBe(false);
});

test('tudo "Agora não": sem avisos, não há o que conferir, e nada é gravado além do nome', async () => {
  await open();
  await press('Usar sem conta');
  await type('Como quer ser chamado', 'Ana');
  await press('Continuar');
  await press('Agora não');
  await press('Agora não');
  await press('Agora não');
  expect(seen('Como medir direito')).toBe(true);
  expect(notifications.saveAlertSettings).not.toHaveBeenCalled();
  expect(store.getState().setAbout).not.toHaveBeenCalled();
  await press('Ver o dia de hoje');
  expect(router.dismissTo).toHaveBeenCalledWith('/');
  expect(router.navigate).not.toHaveBeenCalled();
});

test.each([['medication', 'Ver o dia de hoje', null], ['pressure', 'Medir agora', '/new-reading']])('objetivo %s termina em "%s"', async (purpose, title, href) => {
  storage.set(STEP_KEY, JSON.stringify({ step: 'howto', skip: [] }));
  store.setState({ about: { ...NOTHING, purpose } });
  await open();
  await press(title);
  if (href) expect(router.navigate).toHaveBeenCalledWith(href);
  else expect(router.dismissTo).toHaveBeenCalledWith('/');
});

describe('com conta', () => {
  const signedIn = data => jest.fn(async () => {
    store.setState({ account: ANA, dataOwner: 1 });
    store.setState({ fetchReadings: jest.fn(async () => store.setState(data)) });
    return { account: ANA, guestReadings: 0 };
  });

  test('conta nova: o nome do Google vem pronto', async () => {
    store.setState({ signIn: signedIn({}) });
    await open();
    await press('Entrar com Google');
    expect(rntl.screen.getByLabelText('Como quer ser chamado').props.value).toBe('Ana Google');
    await press('Continuar');
    expect(store.getState().setName).toHaveBeenCalledWith('Ana Google');
  });

  test('conta já usada: pula o que ela respondeu e não cadastra o remédio de novo', async () => {
    store.setState({
      signIn: signedIn({
        profile: { name: 'Ana' }, about: { birthDate: '1950-03-05', purpose: 'medication', pregnant: null, sex: null },
        reminders: [{ id: 4, key: 'k4', name: 'Losartana', hour: 8, minute: 0, enabled: true }],
      }),
    });
    await open();
    await press('Entrar com Google');
    expect(seen('Lembretes para medir')).toBe(true);
    await press('Agora não');
    expect(seen('Losartana')).toBe(true);
    expect(rntl.screen.queryByLabelText('Nome do remédio')).toBeNull();
    await press('Continuar');
    expect(seen('CONFERÊNCIA')).toBe(true);
    // Voltar também pula o que foi pulado.
    expect([await pressBack(), await pressBack(), await pressBack()]).toEqual([true, true, true]);
    expect(seen('Você entrou como ana@example.com.')).toBe(true);
    await press('Continuar');
    expect(seen('Lembretes para medir')).toBe(true);
  });

  test('cancelar ou falhar mantém nas boas-vindas, com o motivo', async () => {
    await open();
    await press('Entrar com Google');
    expect(seen('Boas-vindas ao PressãoViva')).toBe(true);
    await act(async () => store.setState({ signIn: jest.fn(async () => { throw new Error('O e-mail não está autorizado.'); }) }));
    await press('Entrar com Google');
    expect(seen('O e-mail não está autorizado.')).toBe(true);
    expect(rntl.screen.getByRole('button', { name: 'Usar sem conta' })).toBeTruthy();
  });

  test('onde não há login, começa sem oferecer o que falharia', async () => {
    isGoogleSignInSupported.mockReturnValue(false);
    await open();
    expect(rntl.screen.queryByRole('button', { name: 'Entrar com Google' })).toBeNull();
    await press('Começar');
    expect(step()).toBe('about');
  });
});

test('voltar: pelo botão da tela e do Android; na primeira tela, o Android sai do app', async () => {
  await open();
  expect(await pressBack()).toBe(false);
  await press('Usar sem conta');
  await type('Como quer ser chamado', 'Ana');
  await press('Continuar');
  expect(await pressBack()).toBe(true);
  expect(rntl.screen.getByLabelText('Como quer ser chamado').props.value).toBe('Ana');
  await press('Voltar ao passo anterior');
  expect(seen('Boas-vindas ao PressãoViva')).toBe(true);
});

test('fechar no meio: continua de onde parou, mesmo já tendo nome, sem repetir o remédio', async () => {
  storage.set(STEP_KEY, JSON.stringify({ step: 'medication', skip: [] }));
  await open();
  await type('Nome do remédio', 'Losartana');
  await type('Horário', '08:00');
  const save = rntl.screen.getByRole('button', { name: 'Salvar remédio' });
  await act(async () => { fireEvent.press(save); fireEvent.press(save); });
  expect(store.getState().saveReminder).toHaveBeenCalledTimes(1);
  expect(step()).toBe('alerts');

  // Com dados gravados, o store dá a pessoa como veterana.
  await reopen({ onboarded: true });
  expect(seen('ABAS')).toBe(false);
  expect(seen('CONFERÊNCIA')).toBe(true);
  await press('Voltar ao passo anterior');
  expect(seen('Losartana')).toBe(true);
  expect(rntl.screen.queryByRole('button', { name: 'Salvar remédio' })).toBeNull();
});

test('avisos recusados: explica, e dá para guardar o remédio sem aviso', async () => {
  storage.set(STEP_KEY, JSON.stringify({ step: 'measure', skip: [] }));
  notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
  notifications.saveAlertSettings.mockRejectedValue(new Error('negada'));
  const saveReminder = jest.fn(async reminder => {
    if (reminder.enabled) throw new Error('negada');
    store.setState({ reminders: [{ id: 1, ...reminder }] });
  });
  store.setState({ saveReminder });
  await open();
  await press('Ligar lembretes');
  expect(seen('Os avisos estão bloqueados')).toBe(true);
  await press('Agora não');
  await type('Nome do remédio', 'Losartana');
  await type('Horário', '08:00');
  await press('Salvar remédio');
  expect(seen('Os avisos estão bloqueados')).toBe(true);
  await press('Salvar sem aviso');
  expect(saveReminder).toHaveBeenLastCalledWith({ name: 'Losartana', hour: 8, minute: 0, enabled: false });
  expect(seen('Como medir direito')).toBe(true);
});

test('data de nascimento: de 0 a 120 anos, em branco também vale', () => {
  const now = new Date(2026, 11, 24);
  expect(readBirth('', now)).toEqual({ day: null, error: null });
  expect(readBirth('5/3/1950', now)).toEqual({ day: '1950-03-05', error: null });
  expect(readBirth('24/12/2026', now).day).toBe('2026-12-24');
  for (const wrong of ['25/12/2026', '01/01/1900', '29/02/2025', '05/03/50', 'ontem']) expect(readBirth(wrong, now).error).toBeTruthy();
});
