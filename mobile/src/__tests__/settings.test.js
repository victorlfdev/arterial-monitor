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
  return { router, params, useRouter: () => router, useNavigation: () => ({ dispatch: jest.fn() }), useLocalSearchParams: () => params, useFocusEffect: effect => useEffect(effect, [effect]) };
});
jest.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => {} }));
jest.mock('@/services/family', () => ({ listFamily: jest.fn(async () => ({ sharing: [], following: [] })) }));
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
  getReminderState: jest.fn(), saveAlertSettings: jest.fn(async () => {}),
  getAlertSettings: jest.fn(async () => ({ morning: { enabled: true, hour: 8, minute: 0 }, evening: { enabled: false, hour: 20, minute: 0 } })), isAlarmSupported: jest.fn(() => false),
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
const MoreScreen = require('../app/(profile)/mais-opcoes').default;
const AccountScreen = require('../app/(profile)/conta').default;
const HealthScreen = require('../app/(profile)/saude').default;
const AboutYouScreen = require('../app/(profile)/voce').default;
const MedicationsScreen = require('../app/(remedios)/remedios').default;
const ReminderScreen = require('../app/(remedios)/remedio').default;

const URL_KEY = '@pressao_arterial_server_url';
const ANA = { id: 'a', email: 'ana@example.com', name: 'Ana' };
const ACTIVE = 'http://192.168.0.10:3001';

const button = name => rntl.screen.getByRole('button', { name });
const press = name => fireEvent.press(button(name));
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const link = name => fireEvent.press(rntl.screen.getByRole('link', { name }));
const seen = text => rntl.screen.queryByText(text) !== null;
const open = async Screen => {
  await render(React.createElement(Screen));
  await act(async () => {});
};
const losartana = { id: 7, name: 'Losartana', hour: 8, minute: 0, enabled: true, key: 'k7', plan: { dose: null, weekdays: 127, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1, everyDays: null, cycleStart: null } };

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
  notifications.saveAlertSettings.mockResolvedValue();
  health.healthAvailability.mockResolvedValue('available');
  health.isHealthConnected.mockResolvedValue(false);
  useAppStore.setState({
    account: null, dataOwner: 0, accountWork: null, signIn: jest.fn(async () => null), signOut: jest.fn(async () => {}), countUnsent: jest.fn(async () => 0),
    readings: [], medications: ['Losartana', 'Outro'], reminders: [], doses: [], asNeeded: [], intakes: [], loading: false, loadError: null,
    syncStatus: 'idle', syncError: null, lastSync: null, pendingCount: 0, profile: { name: '' }, about: { birthDate: null, purpose: null, pregnant: null, sex: null }, setAbout: jest.fn(async () => {}),
    fetchReadings: jest.fn(async () => {}), setName: jest.fn(async () => {}), saveTreatment: jest.fn(async () => {}),
    deleteTreatment: jest.fn(async () => {}), markDose: jest.fn(async () => {}), loadDoseMarks: jest.fn(async () => []), restoreReminders: jest.fn(async () => {}),
  }, true);
});
afterEach(() => appStateSpy.mockRestore());

test('o nome salvo aparece mesmo se chegar depois da tela, e pode ser trocado', async () => {
  await open(AboutYouScreen);
  await act(async () => useAppStore.setState({ profile: { name: 'Maria' } }));
  expect(rntl.screen.getByDisplayValue('Maria')).toBeTruthy();
  await type('Como quer ser chamado (opcional)', 'Ana');
  await press('Salvar seus dados');
  expect(useAppStore.getState().setName).toHaveBeenCalledWith('Ana');
});

test('a gravidez só é perguntada quando faz sentido, e "Masculino" apaga uma resposta anterior', async () => {
  const question = 'Está grávida? (opcional)';
  const choose = name => fireEvent.press(rntl.screen.getByRole('radio', { name }));
  await open(AboutYouScreen);
  expect(seen(question)).toBe(false);
  await choose('Prefiro não dizer');
  expect(seen(question)).toBe(true);
  await choose('Masculino');
  expect(seen(question)).toBe(false);
  await act(async () => useAppStore.setState({ about: { birthDate: null, purpose: null, pregnant: true, sex: null } }));
  expect(seen(question)).toBe(false);
  await press('Salvar seus dados');
  expect(useAppStore.getState().setAbout).toHaveBeenCalledWith({ pregnant: null, sex: 'male' });
  // Quem já tinha informado a gravidez antes de existir o campo ainda a vê.
  expect(seen(question)).toBe(true);
});

test('Ajustes resume quem é a pessoa sem mostrar gravidez nem idade', async () => {
  useAppStore.setState({ profile: { name: 'Maria' }, about: { birthDate: '1990-05-01', purpose: 'medication', pregnant: true } });
  await open(SettingsScreen);
  await link('Meus dados. Maria');
  expect(router.push).toHaveBeenCalledWith('/(profile)/voce');
  expect(seen(/gravidez|1990|anos/i)).toBe(false);
});

describe('Ajustes', () => {
  test('poucos destinos, com o que é técnico em Mais opções', async () => {
    notifications.getAlertSettings.mockResolvedValueOnce({ morning: { enabled: true, hour: 7, minute: 30 }, evening: { enabled: true, hour: 21, minute: 0 } });
    await open(SettingsScreen);
    expect(rntl.screen.getAllByRole('link').map(node => node.props.accessibilityLabel.split('.')[0]))
      .toEqual(['Meus dados', 'Horários de medir', 'Família', 'Como medir direito', 'Mais opções']);
    await link('Horários de medir. 07:30 e 21:00');
    expect(router.push).toHaveBeenLastCalledWith('/(profile)/horarios');
    await link(/^Mais opções/);
    expect(router.push).toHaveBeenLastCalledWith('/(profile)/mais-opcoes');
    await open(MoreScreen);
    await link('Conta e sincronização. Você usa o app sem conta');
    expect(router.push).toHaveBeenLastCalledWith('/(profile)/conta');
  });

  test('permissão retirada fora do app aparece ao voltar', async () => {
    await open(SettingsScreen);
    expect(seen('08:00')).toBe(true);
    notifications.getReminderState.mockResolvedValue({ morning: true, evening: false, permission: false });
    await act(async () => appStateListeners.forEach(listener => listener('active')));
    expect(seen('Avisos bloqueados neste aparelho')).toBe(true);
  });

  test.each([
    ['sessão vencida', { syncStatus: 'unauthorized' }, 'Entre de novo na sua conta'],
    ['medição recusada', { readings: [{ id: 5, sync_error: 'Data inválida.' }] }, 'Corrija 1 medição para enviar'],
  ])('%s aparece no caminho até onde se resolve', async (_, state, message) => {
    useAppStore.setState({ account: ANA, ...state });
    await open(SettingsScreen);
    expect(rntl.screen.getByRole('link', { name: `Mais opções. ${message}` })).toBeTruthy();
    await open(MoreScreen);
    expect(rntl.screen.getByRole('link', { name: `Conta e sincronização. ${message}` })).toBeTruthy();
  });
});

describe('app de saúde', () => {
  test.each([['unavailable', /não está disponível neste aparelho/], ['needs-update', /precisa ser instalado ou atualizado/]])('%s', async (state, text) => {
    health.healthAvailability.mockResolvedValue(state);
    await open(HealthScreen);
    expect(seen(text)).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: /^Conectar/ })).toBeNull();
  });

  test('importa, conta e atualiza a lista; desconectar pede confirmação', async () => {
    health.isHealthConnected.mockResolvedValue(true);
    health.importReadings.mockResolvedValueOnce(1);
    await open(HealthScreen);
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
    await open(HealthScreen);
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
  await open(AccountScreen);
  expect(seen(/recusou 1 medição\./)).toBe(true);
  await fireEvent.press(rntl.screen.getByRole('link', { name: /^130\/85.*Data inválida\./ }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/(home)/new-reading', params: { id: '5' } }, { withAnchor: true });
});

describe('conta', () => {
  test('sem conta, convida sem parecer erro nem oferecer sincronizar', async () => {
    await open(AccountScreen);
    expect(seen('Dados guardados neste aparelho') && seen(/^Entrar é opcional/)).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: 'Sincronizar agora' })).toBeNull();
    expect(rntl.screen.queryByRole('button', { name: 'Sair da conta' })).toBeNull();
    await press('Entrar com Google');
    expect(useAppStore.getState().signIn).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled(); // cancelou: não é erro nem sucesso
  });

  test('a falha fica escrita na tela', async () => {
    useAppStore.setState({ signIn: jest.fn(async () => { throw new Error('O e-mail não está autorizado.'); }) });
    await open(AccountScreen);
    await press('Entrar com Google');
    expect(seen('Você não entrou na conta') && seen('O e-mail não está autorizado.')).toBe(true);
  });

  test('a pergunta diz quantas medições vão e para qual conta', async () => {
    let ask;
    useAppStore.setState({ signIn: jest.fn(async asking => { ask = asking; return { account: ANA, guestReadings: 1 }; }) });
    await open(AccountScreen);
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
    await open(AccountScreen);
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
    await open(AccountScreen);
    expect(seen('Entre de novo na sua conta')).toBe(true);
    await press('Entrar de novo com Google');
    expect(useAppStore.getState().signIn).toHaveBeenCalled();
  });

  test('onde o login não existe, explica em vez de mostrar um botão que falha', async () => {
    isGoogleSignInSupported.mockReturnValue(false);
    await open(AccountScreen);
    expect(rntl.screen.queryByRole('button', { name: 'Entrar com Google' })).toBeNull();
    expect(seen(/funciona só no aplicativo para Android/)).toBe(true);
  });
});

describe('servidor', () => {
  const openServer = async () => {
    await open(AccountScreen);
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
  const choose = async (name, time) => {
    await press(name);
    await press('Continuar');
    await fireEvent.press(rntl.screen.getByRole('checkbox', { name: time }));
    await press('Continuar');
  };

  test('valida o horário digitado, em cada passo', async () => {
    await open(ReminderScreen);
    await type('Escreva o nome', '  Metformina ');
    await press('Continuar');
    await press('Outro horário');
    await type('Hora', '24');
    await type('Minutos', '60');
    await press('Continuar');
    expect(seen('De 0 a 23.') && seen('De 0 a 59.')).toBe(true);
    await type('Hora', '21');
    await type('Minutos', '5');
    await press('Continuar');
    await press('Salvar');
    expect(useAppStore.getState().saveTreatment).toHaveBeenCalledWith({ reminders: [], name: 'Metformina', enabled: true, times: [{ hour: 21, minute: 5 }] });
    expect(router.dismissTo).toHaveBeenCalledWith('/(remedios)/remedios');
  });

  test('não repete o mesmo remédio no mesmo horário', async () => {
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    await choose('Losartana', 'De manhã, 08:00');
    await press('Salvar');
    expect(seen('Losartana das 08:00 já está na sua lista.')).toBe(true);
    expect(useAppStore.getState().saveTreatment).not.toHaveBeenCalled();
  });

  test('sem permissão, oferece salvar sem aviso', async () => {
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    const saveTreatment = jest.fn(async treatment => { if (treatment.enabled) throw new Error('negada'); });
    useAppStore.setState({ saveTreatment });
    await open(ReminderScreen);
    await choose('Losartana', 'No almoço, 12:00');
    await press('Salvar');
    expect(router.dismissTo).not.toHaveBeenCalled();
    await press('Salvar sem aviso');
    expect(saveTreatment).toHaveBeenLastCalledWith({ reminders: [], name: 'Losartana', enabled: false, times: [{ hour: 12, minute: 0 }] });
    expect(router.dismissTo).toHaveBeenCalled();
  });

  test('um lembrete aberto antes de trocar de conta não vira o de outra pessoa', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    await act(async () => useAppStore.setState({ dataOwner: 1, reminders: [{ ...losartana, name: 'Remédio da Bia' }] }));
    expect(seen('Remédio não encontrado')).toBe(true);
  });

  test('mudado em outro aparelho com o formulário aberto: avisa, mostra o novo e salva só o que a pessoa mexeu', async () => {
    params.id = '7';
    useAppStore.setState({ account: ANA, reminders: [losartana] });
    await open(ReminderScreen);
    await type('Nome do remédio', 'Losartana 50');
    await act(async () => useAppStore.setState({ reminders: [{ ...losartana, hour: 9 }] }));
    expect(seen('Este remédio mudou em outro aparelho')).toBe(true);
    expect(rntl.screen.getByLabelText('Hora').props.value).toBe('09');
    await press('Salvar');
    expect(useAppStore.getState().saveTreatment).toHaveBeenCalledWith({ reminders: [7], name: 'Losartana 50' });
  });

  test('excluído em outro aparelho com o formulário aberto: explica, sem gravar em outro item', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana, { ...losartana, id: 8, key: 'k8', name: 'Outro' }] });
    await open(ReminderScreen);
    await act(async () => useAppStore.setState({ reminders: [{ ...losartana, id: 8, key: 'k8', name: 'Outro' }] }));
    expect(seen('Remédio não encontrado')).toBe(true);
    expect(rntl.screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });

  test('salvo sem permissão neste aparelho não promete aviso', async () => {
    params.id = '7';
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    useAppStore.setState({ account: ANA, reminders: [losartana] });
    await open(ReminderScreen);
    await type('Hora', '12');
    await press('Salvar');
    expect(useAppStore.getState().saveTreatment).toHaveBeenCalledWith({ reminders: [7], times: [{ id: 7, hour: 12, minute: 0 }] });
    expect(showToast).toHaveBeenCalledWith({ message: 'Remédio salvo, mas os avisos estão bloqueados neste aparelho.' });
  });

  test('celular novo sem permissão: a lista avisa, e permitir agenda o que faltava', async () => {
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: false });
    useAppStore.setState({ account: ANA, reminders: [losartana], doses: [{ ...losartana, takenAt: null }] });
    await open(MedicationsScreen);
    expect(seen('Sem isso, nenhum aviso aparece neste aparelho.')).toBe(true);
    notifications.askPermission.mockResolvedValueOnce('granted');
    notifications.getReminderState.mockResolvedValue({ morning: false, evening: false, permission: true });
    await press('Permitir notificações');
    await act(async () => {});
    expect(Linking.openSettings).not.toHaveBeenCalled();
    expect(useAppStore.getState().restoreReminders).toHaveBeenCalled();
    expect(seen('Os avisos estão funcionando')).toBe(true);
  });

  test('editar preenche o formulário; excluir só com confirmação', async () => {
    params.id = '7';
    useAppStore.setState({ reminders: [losartana] });
    await open(ReminderScreen);
    expect(rntl.screen.getByLabelText('Hora').props.value).toBe('08');
    confirm.mockResolvedValueOnce(false);
    await press('Excluir Losartana');
    expect(useAppStore.getState().deleteTreatment).not.toHaveBeenCalled();
    await press('Excluir Losartana');
    expect(useAppStore.getState().deleteTreatment).toHaveBeenCalledWith([7]);
    expect(showToast).toHaveBeenCalledWith({ message: 'Remédio excluído.' });
  });
});

test('datas legíveis', () => {
  const at = (days, hour) => { const date = new Date(); date.setDate(date.getDate() - days); date.setHours(hour, 5, 0, 0); return date.toISOString(); };
  expect(formatWhen(at(0, 14))).toBe('hoje às 14:05');
  expect(formatWhen(at(1, 8))).toBe('ontem às 08:05');
  expect(formatWhen('2020-03-04T12:00:00Z')).toMatch(/^em 04\/03\/2020 às /);
  expect(formatWhen(null)).toBeNull();
});

test('o app declara a permissão que o Android 13 ou mais novo concede sozinho', () => {
  const { permissions } = require('../../app.json').expo.android;
  expect(permissions).toEqual(expect.arrayContaining(['android.permission.USE_EXACT_ALARM', 'android.permission.SCHEDULE_EXACT_ALARM']));
});
