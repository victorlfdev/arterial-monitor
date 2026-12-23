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
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true), choose: jest.fn(async () => null) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), checkHealth: jest.fn(async () => {}) }));
jest.mock('@/services/session', () => ({ readSession: jest.fn(async () => null) }));
jest.mock('@/services/google', () => ({ isGoogleSignInSupported: jest.fn(() => true) }));
jest.mock('@/services/health', () => ({
  healthAvailability: jest.fn(), isHealthConnected: jest.fn(), connectHealth: jest.fn(), disconnectHealth: jest.fn(), importReadings: jest.fn(),
}));
jest.mock('@/services/notifications', () => ({
  getReminderState: jest.fn(), setMeasurementReminder: jest.fn(async () => {}), sendTestNotification: jest.fn(async () => {}),
  askPermission: jest.fn(async () => 'blocked'),
}));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const { AppState, Linking } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
// `screen` é trocado a cada render: precisa ser lido do módulo, não desestruturado.
const rntl = require('@testing-library/react-native');
const storage = require('@react-native-async-storage/async-storage').data;
const { router, params } = require('expo-router');
const { confirm, choose } = require('@/lib/confirm');
const { showToast } = require('@/components/ui/snackbar');
const { ApiError, checkHealth } = require('@/services/api');
const { readSession } = require('@/services/session');
const { isGoogleSignInSupported } = require('@/services/google');
const health = require('@/services/health');
const notifications = require('@/services/notifications');
const useAppStore = require('@/store/useAppStore').default;
const { formatWhen } = require('@/components/settings/format');
const SettingsScreen = require('../app/(profile)/ajustes').default;
const MedicationsScreen = require('../app/(profile)/medications').default;
const ReminderScreen = require('../app/(profile)/reminder').default;

const URL_KEY = '@pressao_arterial_server_url';
const ANA = { id: 'a', email: 'ana@example.com', name: 'Ana' };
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
  choose.mockResolvedValue(null);
  checkHealth.mockResolvedValue();
  readSession.mockResolvedValue(null);
  isGoogleSignInSupported.mockReturnValue(true);
  notifications.getReminderState.mockResolvedValue({ morning: true, evening: false, permission: true });
  notifications.setMeasurementReminder.mockResolvedValue();
  health.healthAvailability.mockResolvedValue('available');
  health.isHealthConnected.mockResolvedValue(false);
  useAppStore.setState({
    account: null, dataOwner: 0, accountWork: null, signIn: jest.fn(async () => null), signOut: jest.fn(async () => {}), countUnsent: jest.fn(async () => 0),
    readings: [], medications: ['Losartana', 'Outro'], reminders: [], doses: [], loading: false, loadError: null,
    syncStatus: 'idle', syncError: null, lastSync: null, pendingCount: 0, profile: { name: '' },
    fetchReadings: jest.fn(async () => {}), setName: jest.fn(async () => {}), saveReminder: jest.fn(async () => {}),
    deleteReminder: jest.fn(async () => {}), toggleDose: jest.fn(async () => {}), restoreReminders: jest.fn(async () => {}),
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
    await press('Permitir avisos');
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
    account: ANA,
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

describe('conta', () => {
  test('sem conta, convida sem parecer erro nem oferecer sincronizar', async () => {
    await open(SettingsScreen);
    expect(seen('Dados guardados neste aparelho') && seen(/^Entrar é opcional/)).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: 'Sincronizar agora' })).toBeNull();
    expect(rntl.screen.queryByRole('button', { name: 'Sair da conta' })).toBeNull();
    await press('Entrar com Google');
    expect(useAppStore.getState().signIn).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled(); // cancelou: não é erro nem sucesso
  });

  test('a falha fica escrita na tela', async () => {
    useAppStore.setState({ signIn: jest.fn(async () => { throw new Error('O e-mail não está autorizado.'); }) });
    await open(SettingsScreen);
    await press('Entrar com Google');
    expect(seen('Você não entrou na conta') && seen('O e-mail não está autorizado.')).toBe(true);
  });

  test('a pergunta diz quantas medições vão e para qual conta', async () => {
    let ask;
    useAppStore.setState({ signIn: jest.fn(async asking => { ask = asking; return { account: ANA, guestReadings: 1 }; }) });
    await open(SettingsScreen);
    await press('Entrar com Google');
    expect(seen('Há 1 medição fora da conta')).toBe(true);
    choose.mockResolvedValue('mine');
    expect(await ask({ account: ANA, readings: 3 })).toBe('mine');
    expect(choose.mock.lastCall[0]).toMatchObject({ title: 'Estas medições são suas?', message: expect.stringMatching(/3 medições feitas sem conta[^]*para a conta ana@example\.com/) });
    await ask({ account: ANA, readings: 1 });
    expect(choose.mock.lastCall[0]).toMatchObject({ title: 'Esta medição é sua?', message: expect.stringContaining('1 medição feita sem conta') });
    await ask({ account: ANA, readings: 0 });
    expect(choose.mock.lastCall[0].message).toContain('lembretes e outros dados');
  });

  test('sair confirma, conta o que falta enviar e diz que nada é apagado', async () => {
    useAppStore.setState({ account: ANA, syncStatus: 'ok', countUnsent: jest.fn(async () => 2) });
    await open(SettingsScreen);
    expect(seen('ana@example.com')).toBe(true);
    confirm.mockResolvedValueOnce(false);
    await press('Sair da conta');
    expect(confirm.mock.lastCall[0].message).toMatch(/^2 alterações ainda não foram enviadas[^]*não são apagados[^]*ana@example\.com/);
    expect(useAppStore.getState().signOut).not.toHaveBeenCalled();
    await press('Sair da conta');
    expect(useAppStore.getState().signOut).toHaveBeenCalledTimes(1);
  });

  test('sessão vencida oferece entrar de novo', async () => {
    useAppStore.setState({ account: ANA, syncStatus: 'unauthorized' });
    await open(SettingsScreen);
    expect(seen('Entre de novo na sua conta')).toBe(true);
    await press('Entrar de novo com Google');
    expect(useAppStore.getState().signIn).toHaveBeenCalled();
  });

  test('onde o login não existe, explica em vez de mostrar um botão que falha', async () => {
    isGoogleSignInSupported.mockReturnValue(false);
    await open(SettingsScreen);
    expect(rntl.screen.queryByRole('button', { name: 'Entrar com Google' })).toBeNull();
    expect(seen(/funciona só no aplicativo para Android/)).toBe(true);
  });
});

describe('servidor', () => {
  const openServer = async () => {
    await open(SettingsScreen);
    await fireEvent.press(rntl.screen.getByRole('button', { name: /^Servidor \(avançado\)/ }));
  };
  const edit = async () => {
    await openServer();
    await press('Alterar servidor');
  };

  test('cancelar restaura o valor em uso', async () => {
    await edit();
    await type('Endereço do servidor', 'http://outro:3001');
    await press('Cancelar');
    expect(seen(ACTIVE)).toBe(true);
    await press('Alterar servidor');
    expect(rntl.screen.getByLabelText('Endereço do servidor').props.value).toBe(ACTIVE);
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
  });

  test('testa por /health; se falhar não grava, explica e deixa salvar mesmo assim', async () => {
    checkHealth.mockRejectedValue(new ApiError('protocol', ''));
    await edit();
    await type('Endereço do servidor', 'https://novo.exemplo/');
    await press('Testar e salvar');
    expect(checkHealth).toHaveBeenCalledWith('https://novo.exemplo');
    expect(seen(/não parece ser um servidor do PressãoViva/)).toBe(true);
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
    await press('Salvar mesmo assim');
    expect(storage.get(URL_KEY)).toBe('https://novo.exemplo');
  });

  test('com conta, mostra o endereço da sessão e pede para sair antes de trocar', async () => {
    useAppStore.setState({ account: ANA, syncStatus: 'ok' });
    readSession.mockResolvedValue({ url: 'https://da-sessao.exemplo' });
    await openServer();
    expect(seen('https://da-sessao.exemplo') && seen('Para trocar de servidor, saia da conta antes.')).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: 'Alterar servidor' })).toBeNull();
  });

  test.each(['cancelar', 'entrar em uma conta'])('%s durante um teste demorado impede a troca', async how => {
    let answer;
    checkHealth.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    await edit();
    await type('Endereço do servidor', 'https://novo.exemplo');
    await press('Testar e salvar');
    if (how === 'cancelar') await press('Cancelar');
    else await act(async () => useAppStore.setState({ account: ANA }));
    await act(async () => answer());
    expect(storage.get(URL_KEY)).toBe(ACTIVE);
  });

  test('restaurar o endereço padrão', async () => {
    await openServer();
    await press('Restaurar endereço padrão');
    expect(storage.has(URL_KEY)).toBe(false);
  });

  test('avisa que não dá para entrar por http na internet', async () => {
    storage.set(URL_KEY, 'http://exemplo.com');
    await openServer();
    expect(seen('Conexão sem criptografia')).toBe(true);
  });
});

describe('remédios', () => {
  test('marca a dose de hoje e desliga o aviso', async () => {
    useAppStore.setState({ reminders: [losartana], doses: [{ ...losartana, takenAt: null }] });
    await open(MedicationsScreen);
    await fireEvent.press(rntl.screen.getByRole('checkbox', { name: 'Tomei Losartana, 08:00' }));
    expect(useAppStore.getState().toggleDose).toHaveBeenCalledWith(7);
    await fireEvent.press(toggle('Losartana'));
    expect(useAppStore.getState().saveReminder).toHaveBeenCalledWith({ id: 7, enabled: false });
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

  test('um lembrete aberto antes de trocar de conta não vira o de outra pessoa', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    await act(async () => useAppStore.setState({ dataOwner: 1, reminders: [{ ...losartana, name: 'Remédio da Bia' }] }));
    expect(seen('Lembrete não encontrado')).toBe(true);
  });

  test('mudado em outro aparelho com o formulário aberto: avisa, mostra o novo e salva só o que a pessoa mexeu', async () => {
    params.id = '7';
    useAppStore.setState({ account: ANA, reminders: [losartana] });
    await open(ReminderScreen);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: 'Outro' }));
    await type('Nome do remédio', 'Losartana 50');
    await act(async () => useAppStore.setState({ reminders: [{ ...losartana, hour: 9 }] }));
    expect(seen('Este lembrete mudou em outro aparelho')).toBe(true);
    expect(rntl.screen.getByLabelText('Hora').props.value).toBe('09');
    await press('Salvar');
    expect(useAppStore.getState().saveReminder).toHaveBeenCalledWith({ id: 7, name: 'Losartana 50' });
  });

  test('excluído em outro aparelho com o formulário aberto: explica, sem gravar em outro item', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana, { ...losartana, id: 8, name: 'Outro' }] });
    await open(ReminderScreen);
    await act(async () => useAppStore.setState({ reminders: [{ ...losartana, id: 8, name: 'Outro' }] }));
    expect(seen('Lembrete não encontrado')).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });

  test('salvo sem permissão neste aparelho não promete aviso', async () => {
    params.id = '7';
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    useAppStore.setState({ account: ANA, reminders: [losartana] });
    await open(ReminderScreen);
    await fireEvent.press(rntl.screen.getByRole('radio', { name: '12h' }));
    await press('Salvar');
    expect(useAppStore.getState().saveReminder).toHaveBeenCalledWith({ id: 7, hour: 12, minute: 0 });
    expect(showToast).toHaveBeenCalledWith({ message: 'Lembrete salvo, mas os avisos estão bloqueados neste aparelho.' });
  });

  test('celular novo sem permissão: a tela avisa, e permitir agenda o que faltava', async () => {
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    useAppStore.setState({ account: ANA, reminders: [losartana], doses: [{ ...losartana, takenAt: null }] });
    await open(MedicationsScreen);
    expect(seen('Os avisos estão bloqueados') && seen(/vale em todos os aparelhos em que você usa esta conta/)).toBe(true);
    notifications.askPermission.mockResolvedValueOnce('granted');
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: true });
    await press('Permitir avisos');
    await act(async () => {});
    expect(Linking.openSettings).not.toHaveBeenCalled();
    expect(useAppStore.getState().restoreReminders).toHaveBeenCalled();
    expect(seen('Os avisos estão bloqueados')).toBe(false);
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

describe('avisos na hora exata', () => {
  const { Platform } = require('react-native');
  const { OS, Version } = Platform;
  const on = version => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    Object.defineProperty(Platform, 'Version', { configurable: true, get: () => version });
  };
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => OS });
    Object.defineProperty(Platform, 'Version', { configurable: true, get: () => Version });
  });

  test.each([[32, true], [33, false], [36, false]])('Android API %i: pedir para permitir alarmes = %s', async (version, asks) => {
    on(version);
    notifications.getReminderState.mockResolvedValue({ morning: true, evening: false, permission: true });
    await open(SettingsScreen);
    expect(seen('Avisos na hora certa')).toBe(asks);
  });

  test('o app declara a permissão que o Android 13 ou mais novo concede sozinho', () => {
    const { permissions } = require('../../app.json').expo.android;
    expect(permissions).toEqual(expect.arrayContaining(['android.permission.USE_EXACT_ALARM', 'android.permission.SCHEDULE_EXACT_ALARM']));
  });
});
