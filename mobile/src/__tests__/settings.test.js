// As telas de Ajustes com serviços simulados; a camada de dados tem testes próprios.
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
  const { useEffect } = require('react');
  const router = { push: jest.fn(), dismissTo: jest.fn() };
  const params = {};
  return { router, params, useRouter: () => router, useLocalSearchParams: () => params, useFocusEffect: effect => useEffect(effect, [effect]) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), pullPage: jest.fn(async () => ({})) }));
jest.mock('@/services/health', () => ({
  healthAvailability: jest.fn(), isHealthConnected: jest.fn(), connectHealth: jest.fn(), disconnectHealth: jest.fn(), importReadings: jest.fn(),
}));
jest.mock('@/services/notifications', () => ({
  getReminderState: jest.fn(), setMeasurementReminder: jest.fn(async () => {}), sendTestNotification: jest.fn(async () => {}),
  restoreMedicationReminders: jest.fn(async () => {}),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { AppState, Linking } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
// `screen` é trocado a cada render: precisa ser lido do módulo, não desestruturado.
const rntl = require('@testing-library/react-native');
const storage = require('@react-native-async-storage/async-storage').data;
const { router, params } = require('expo-router');
const { confirm } = require('@/lib/confirm');
const { showToast } = require('@/components/ui/snackbar');
const { ApiError, pullPage } = require('@/services/api');
const health = require('@/services/health');
const notifications = require('@/services/notifications');
const useAppStore = require('@/store/useAppStore').default;
const { isInsecureUrl } = require('@/components/settings/server-connection');
const { formatWhen } = require('@/components/settings/format');
const SettingsScreen = require('../app/(profile)/ajustes').default;
const MedicationsScreen = require('../app/(profile)/medications').default;
const ReminderScreen = require('../app/(profile)/reminder').default;

const URL_KEY = '@pressao_arterial_server_url';
const TOKEN_KEY = '@pressao_arterial_server_token';
const ACTIVE = 'http://192.168.0.10:3001';

const button = name => rntl.screen.getByRole('button', { name });
const press = name => fireEvent.press(button(name));
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const toggle = name => rntl.screen.getByRole('switch', { name });
const isOn = name => toggle(name).props.accessibilityState?.checked ?? toggle(name).props['aria-checked'];
const seen = text => rntl.screen.queryByText(text) !== null;
const open = async Screen => {
  await render(React.createElement(Screen));
  await act(async () => {});
};
const losartana = { id: 7, name: 'Losartana', hour: 8, minute: 0, enabled: true };

let appStateListeners;
let appStateSpy;
beforeEach(() => {
  jest.clearAllMocks();
  storage.clear();
  storage.set(URL_KEY, ACTIVE);
  delete params.id;
  appStateListeners = [];
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    appStateListeners.push(listener);
    return { remove() {} };
  });
  jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  confirm.mockResolvedValue(true);
  pullPage.mockResolvedValue({});
  notifications.getReminderState.mockResolvedValue({ morning: true, evening: false, permission: true });
  notifications.setMeasurementReminder.mockResolvedValue();
  health.healthAvailability.mockResolvedValue('available');
  health.isHealthConnected.mockResolvedValue(false);
  useAppStore.setState({
    readings: [], medications: ['Losartana', 'Outro'], reminders: [], doses: [], loading: false, loadError: null,
    syncStatus: 'ok', syncError: null, lastSync: null, pendingCount: 0, profile: { name: '' },
    fetchReadings: jest.fn(async () => {}), setName: jest.fn(async () => {}), saveReminder: jest.fn(async () => {}),
    deleteReminder: jest.fn(async () => {}), toggleDose: jest.fn(async () => {}),
  }, true);
});
afterEach(() => appStateSpy.mockRestore());

test('o nome salvo aparece mesmo se chegar depois da tela, e pode ser trocado', async () => {
  await open(SettingsScreen);
  await act(async () => useAppStore.setState({ profile: { name: 'Maria' } }));
  expect(rntl.screen.getByDisplayValue('Maria')).toBeTruthy();
  await type('Como quer ser chamado (opcional)', 'Ana');
  await press('Salvar nome');
  expect(useAppStore.getState().setName).toHaveBeenCalledWith('Ana');
});

describe('lembretes de medição', () => {
  test('mostram o que está agendado e releem ao voltar ao app', async () => {
    await open(SettingsScreen);
    expect([isOn('Medir de manhã'), isOn('Medir à noite')]).toEqual([true, false]);
    // A permissão foi retirada fora do app: agendado, mas não toca.
    notifications.getReminderState.mockResolvedValue({ morning: true, evening: false, permission: false });
    await act(async () => appStateListeners.forEach(listener => listener('active')));
    expect(isOn('Medir de manhã')).toBe(false);
    expect(seen('Os avisos estão bloqueados')).toBe(true);
  });

  test('permissão negada explica e leva aos ajustes do aparelho', async () => {
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    notifications.setMeasurementReminder.mockRejectedValue(new Error('negada'));
    await open(SettingsScreen);
    expect(seen('Os avisos estão bloqueados')).toBe(false);
    await fireEvent.press(toggle('Medir à noite'));
    expect(notifications.setMeasurementReminder).toHaveBeenCalledWith('evening', true);
    await press('Abrir ajustes do aparelho');
    expect(Linking.openSettings).toHaveBeenCalled();
  });
});

describe('app de saúde', () => {
  test.each([['unavailable', /não está disponível neste aparelho/], ['needs-update', /precisa ser instalado ou atualizado/]])('%s', async (state, text) => {
    health.healthAvailability.mockResolvedValue(state);
    await open(SettingsScreen);
    expect(seen(text)).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: /^Conectar/ })).toBeNull();
  });

  test('importa, conta e atualiza a lista; desconectar pede confirmação', async () => {
    health.isHealthConnected.mockResolvedValue(true);
    health.importReadings.mockResolvedValueOnce(1);
    await open(SettingsScreen);
    await press('Importar medições');
    expect(seen('1 medição importada.')).toBe(true);
    expect(useAppStore.getState().fetchReadings).toHaveBeenCalled();
    confirm.mockResolvedValueOnce(false);
    await press('Desconectar');
    expect(health.disconnectHealth).not.toHaveBeenCalled();
    await press('Desconectar');
    expect(health.disconnectHealth).toHaveBeenCalledTimes(1);
  });

  test('acesso negado não parece conectado', async () => {
    health.connectHealth.mockResolvedValue(false);
    await open(SettingsScreen);
    await fireEvent.press(rntl.screen.getByRole('button', { name: /^Conectar/ }));
    expect(seen(/O acesso não foi permitido/)).toBe(true);
  });
});

test('medição recusada mostra o motivo e abre a edição', async () => {
  useAppStore.setState({
    readings: [
      { id: 5, systolic: 130, diastolic: 85, created_at: '2026-01-02T10:00:00Z', sync_error: 'Data inválida.' },
      { id: 6, systolic: 120, diastolic: 80, created_at: '2026-01-02T11:00:00Z', sync_error: null },
    ],
  });
  await open(SettingsScreen);
  expect(seen(/recusou 1 medição\./)).toBe(true);
  await fireEvent.press(rntl.screen.getByRole('link', { name: /^130\/85.*Data inválida\./ }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/(home)/new-reading', params: { id: '5' } }, { withAnchor: true });
});

describe('servidor', () => {
  const openServer = async () => {
    await open(SettingsScreen);
    await fireEvent.press(rntl.screen.getByRole('button', { name: /^Servidor \(avançado\)/ }));
    await press('Alterar servidor');
  };

  test('cancelar restaura o valor em uso', async () => {
    await openServer();
    await type('Endereço do servidor', 'http://outro:3001');
    await press('Cancelar');
    expect(seen(ACTIVE)).toBe(true);
    await press('Alterar servidor');
    expect(rntl.screen.getByLabelText('Endereço do servidor').props.value).toBe(ACTIVE);
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
  });

  test('o código fica escondido até a pessoa pedir', async () => {
    await openServer();
    expect(rntl.screen.getByLabelText('Código de acesso').props.secureTextEntry).toBe(true);
    await press('Mostrar código');
    expect(rntl.screen.getByLabelText('Código de acesso').props.secureTextEntry).toBe(false);
  });

  test('teste que falha não grava nada e explica; dá para salvar mesmo assim', async () => {
    pullPage.mockRejectedValue(new ApiError('unauthorized', '', { status: 401 }));
    await openServer();
    await type('Código de acesso', 'errado');
    await press('Testar e salvar');
    expect(seen(/não aceitou o código de acesso/)).toBe(true);
    expect(storage.has(TOKEN_KEY)).toBe(false);
    await press('Salvar mesmo assim');
    expect(storage.get(TOKEN_KEY)).toBe('errado');
    // O endereço é o mesmo: não há troca a confirmar.
    expect(confirm).not.toHaveBeenCalled();
  });

  test('trocar de endereço exige confirmação', async () => {
    useAppStore.setState({ readings: [{ id: 1, sync_error: null }, { id: 2, sync_error: null }] });
    await openServer();
    await type('Endereço do servidor', 'https://novo.exemplo');
    confirm.mockResolvedValueOnce(false);
    await press('Testar e salvar');
    expect(confirm.mock.lastCall[0].message).toContain('As 2 medições deste aparelho serão enviadas para https://novo.exemplo');
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
    await press('Testar e salvar');
    expect(storage.get(URL_KEY)).toBe('https://novo.exemplo');
    expect(useAppStore.getState().fetchReadings).toHaveBeenCalled();
  });

  test('cancelar durante um teste demorado impede a troca', async () => {
    let answer;
    pullPage.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    await openServer();
    await type('Endereço do servidor', 'https://novo.exemplo');
    await press('Testar e salvar');
    await press('Cancelar');
    await act(async () => answer({}));
    expect(confirm).not.toHaveBeenCalled();
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
  });

  test('restaurar o padrão apaga também o código, que era do outro servidor', async () => {
    storage.set(TOKEN_KEY, 'segredo');
    await open(SettingsScreen);
    await fireEvent.press(rntl.screen.getByRole('button', { name: /^Servidor \(avançado\)/ }));
    await press('Restaurar endereço padrão');
    expect(confirm).toHaveBeenCalled();
    expect([storage.has(URL_KEY), storage.has(TOKEN_KEY)]).toEqual([false, false]);
  });

  test.each([
    ['http://exemplo.com', true], ['http://8.8.8.8:3001', true], ['http://172.32.0.1', true], ['http://100.128.0.1', true], ['http://[2001:db8::1]', true],
    ['https://exemplo.com', false], ['http://192.168.0.2', false], ['http://10.0.0.2', false], ['http://172.16.0.1', false],
    ['http://100.64.0.1:3001', false], ['http://casa.tail1234.ts.net', false], ['http://localhost:3001', false], ['http://[fd7a:115c::1]', false],
  ])('aviso de http em %s: %s', (url, expected) => expect(isInsecureUrl(url)).toBe(expected));
});

describe('remédios', () => {
  test('marca a dose de hoje e desliga o aviso', async () => {
    useAppStore.setState({ reminders: [losartana], doses: [{ ...losartana, takenAt: null }] });
    await open(MedicationsScreen);
    await fireEvent.press(rntl.screen.getByRole('checkbox', { name: 'Tomei Losartana, 08:00' }));
    expect(useAppStore.getState().toggleDose).toHaveBeenCalledWith(7);
    await fireEvent.press(toggle('Losartana'));
    expect(useAppStore.getState().saveReminder).toHaveBeenCalledWith({ ...losartana, enabled: false });
  });

  test('valida nome e horário e cria com o atalho', async () => {
    await open(ReminderScreen);
    await press('Salvar');
    expect(seen('Escolha o remédio.')).toBe(true);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Outro' }));
    await type('Nome do remédio', '  Metformina ');
    await type('Hora', '24');
    await type('Minutos', '60');
    await press('Salvar');
    expect(seen('De 0 a 23.') && seen('De 0 a 59.')).toBe(true);
    expect(useAppStore.getState().saveReminder).not.toHaveBeenCalled();
    await fireEvent.press(rntl.screen.getByRole('radio', { name: '20h' }));
    await press('Salvar');
    expect(useAppStore.getState().saveReminder).toHaveBeenCalledWith({ name: 'Metformina', hour: 20, minute: 0, enabled: true });
    expect(router.dismissTo).toHaveBeenCalledWith('/(profile)/medications');
  });

  test('não repete o mesmo remédio no mesmo horário', async () => {
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Losartana' }));
    await fireEvent.press(rntl.screen.getByRole('radio', { name: '8h' }));
    await press('Salvar');
    expect(seen('Já existe um lembrete de Losartana às 08:00.')).toBe(true);
    expect(useAppStore.getState().saveReminder).not.toHaveBeenCalled();
  });

  test('sem permissão, oferece salvar sem aviso', async () => {
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    const saveReminder = jest.fn(async reminder => { if (reminder.enabled) throw new Error('negada'); });
    useAppStore.setState({ saveReminder });
    await open(ReminderScreen);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Losartana' }));
    await fireEvent.press(rntl.screen.getByRole('radio', { name: '12h' }));
    await press('Salvar');
    expect(router.dismissTo).not.toHaveBeenCalled();
    await press('Salvar sem aviso');
    expect(saveReminder).toHaveBeenLastCalledWith({ name: 'Losartana', hour: 12, minute: 0, enabled: false });
    expect(router.dismissTo).toHaveBeenCalled();
  });

  test('editar preenche o formulário; excluir só com confirmação', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    expect(rntl.screen.getByLabelText('Hora').props.value).toBe('08');
    confirm.mockResolvedValueOnce(false);
    await press('Excluir lembrete');
    expect(useAppStore.getState().deleteReminder).not.toHaveBeenCalled();
    await press('Excluir lembrete');
    expect(useAppStore.getState().deleteReminder).toHaveBeenCalledWith(7);
    expect(showToast).toHaveBeenCalledWith({ message: 'Lembrete excluído.' });
  });
});

test('datas legíveis', () => {
  const at = (days, hour) => { const date = new Date(); date.setDate(date.getDate() - days); date.setHours(hour, 5, 0, 0); return date.toISOString(); };
  expect(formatWhen(at(0, 14))).toBe('hoje às 14:05');
  expect(formatWhen(at(1, 8))).toBe('ontem às 08:05');
  expect(formatWhen('2020-03-04T12:00:00Z')).toMatch(/^em 04\/03\/2020 às /);
  expect(formatWhen(null)).toBeNull();
});
