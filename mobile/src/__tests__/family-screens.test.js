// Família, aparelhos, cópia dos dados e exclusão da conta, com os serviços simulados.
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  const router = { push: jest.fn() };
  return { router, useRouter: () => router, useFocusEffect: effect => useEffect(effect, [effect]) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/confirm', () => ({ confirm: jest.fn(async () => true), choose: jest.fn(async () => null) }));
jest.mock('@/components/ui/snackbar', () => ({ showToast: jest.fn() }));
jest.mock('@/services/google', () => ({ isGoogleSignInSupported: () => true }));
jest.mock('@/services/backup', () => ({ shareBackup: jest.fn(async () => {}), pickBackup: jest.fn() }));
jest.mock('@/services/devices', () => ({ listDevices: jest.fn(), endDevice: jest.fn(async () => {}) }));
jest.mock('@/services/family', () => ({
  listFamily: jest.fn(), inviteToFollowMe: jest.fn(async () => {}), changeShares: jest.fn(async () => {}),
  acceptInvite: jest.fn(async () => {}), removeFamilyLink: jest.fn(async () => {}), getFamilySummary: jest.fn(),
}));
jest.mock('@/services/family-watch', () => ({ isFamilyWatchSupported: jest.fn(() => true), isFamilyWatchOn: jest.fn(), setFamilyWatch: jest.fn() }));
jest.mock('@/services/notifications', () => ({ getReminderState: jest.fn(), askPermission: jest.fn(async () => 'granted') }));
jest.mock('@/components/settings/server-settings', () => ({ ServerSettings: () => null }));
jest.mock('@/store/useAppStore', () => ({ __esModule: true, default: require('zustand').create(() => ({})) }));

const React = require('react');
const rntl = require('@testing-library/react-native');
const { act, fireEvent, render } = rntl;
const { router } = require('expo-router');
const { confirm } = require('@/lib/confirm');
const { showToast } = require('@/components/ui/snackbar');
const backup = require('@/services/backup');
const devices = require('@/services/devices');
const family = require('@/services/family');
const watch = require('@/services/family-watch');
const { getReminderState } = require('@/services/notifications');
const useAppStore = require('@/store/useAppStore').default;
const { addDays, dayKey } = require('@/lib/dates');
const { AccountOverlay } = require('@/components/account-overlay');
const { BackupSection } = require('@/components/settings/backup-section');
const { FamilyRow } = require('@/components/settings/family-row');
const { SyncSection } = require('@/components/settings/sync-section');
const FamilyScreen = require('../app/(profile)/familia').default;
const DevicesScreen = require('../app/(profile)/aparelhos').default;

const ANA = { id: 'a', email: 'ana@example.com', name: 'Ana' };
const link = change => ({ id: 'v1', email: 'bia@example.com', name: 'Bia', status: 'accepted', shareNames: false, shareReadings: false, ...change });
const summary = change => ({
  person: { name: 'Bia', email: 'bia@example.com' }, updatedAt: new Date().toISOString(), lastReading: null,
  reminders: [{ key: 'k', name: null, hour: 0, minute: 0, weekdays: 127, since: null, endsOn: null }], doses: [], ...change,
});

const button = name => rntl.screen.getByRole('button', { name });
const press = name => fireEvent.press(button(name));
const toggle = name => rntl.screen.getByRole('switch', { name });
const isOn = name => toggle(name).props.accessibilityState?.checked ?? toggle(name).props['aria-checked'];
const type = (label, text) => fireEvent.changeText(rntl.screen.getByLabelText(label), text);
const seen = text => rntl.screen.queryByText(text) !== null;
const open = async Component => {
  await render(React.createElement(Component));
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  confirm.mockResolvedValue(true);
  family.listFamily.mockResolvedValue({ sharing: [], following: [] });
  family.getFamilySummary.mockResolvedValue(summary());
  watch.isFamilyWatchOn.mockResolvedValue(false);
  watch.setFamilyWatch.mockResolvedValue();
  getReminderState.mockResolvedValue({ permission: true });
  useAppStore.setState({
    account: ANA, dataOwner: 0, accountWork: null, today: dayKey(new Date()), syncStatus: 'ok', syncError: null, lastSync: null, pendingCount: 0, readings: [],
    signIn: jest.fn(async () => null), signOut: jest.fn(), countUnsent: jest.fn(async () => 0), fetchReadings: jest.fn(),
    deleteAccount: jest.fn(async () => {}), restoreFromBackup: jest.fn(async () => ({ readings: 0, items: 0 })), restoreReminders: jest.fn(),
  }, true);
});

describe('família', () => {
  test('sem conta: a linha não pergunta ao servidor, e a tela explica e deixa entrar', async () => {
    useAppStore.setState({ account: null });
    await open(FamilyRow);
    expect(rntl.screen.getByRole('link', { name: /^Família\. Quem acompanha você/ })).toBeTruthy();
    await open(FamilyScreen);
    await press('Entrar com Google');
    expect(useAppStore.getState().signIn).toHaveBeenCalled();
    expect(family.listFamily).not.toHaveBeenCalled();
  });

  test('Ajustes conta os convites e abre a tela', async () => {
    family.listFamily.mockResolvedValue({ sharing: [], following: [link({ status: 'pending' })] });
    await open(FamilyRow);
    await fireEvent.press(rntl.screen.getByRole('link', { name: /Você tem 1 convite para responder/ }));
    expect(router.push).toHaveBeenCalledWith('/(profile)/familia');
  });

  test('convidar: tudo desligado por padrão, e só depois de concordar com o que será visto', async () => {
    await open(FamilyScreen);
    await press('Convidar alguém');
    expect([isOn('Mostrar o nome dos remédios'), isOn('Mostrar os valores da última medição')]).toEqual([false, false]);
    await press('Convidar');
    expect(seen('Digite o e-mail da pessoa.')).toBe(true);
    await type('E-mail da conta Google da pessoa', ' Bia@example.com ');
    await fireEvent.press(toggle('Mostrar o nome dos remédios'));
    // Já convidada em outro aparelho, com mais permissões: vale o que a pessoa acabou de concordar.
    family.inviteToFollowMe.mockResolvedValueOnce(link({ shareNames: true, shareReadings: true }));
    confirm.mockResolvedValueOnce(false);
    await press('Convidar');
    expect(confirm.mock.lastCall[0].message).toMatch(/bia@example\.com vai ver.*doses.*quando foi sua última medição\. Também vai ver o nome dos remédios\./);
    expect(confirm.mock.lastCall[0].message).toMatch(/os remédios que você toma só se necessário nunca são mostrados/);
    expect(family.inviteToFollowMe).not.toHaveBeenCalled();
    await press('Convidar');
    expect(family.inviteToFollowMe).toHaveBeenCalledWith('bia@example.com', { shareNames: true, shareReadings: false });
    expect(family.changeShares).toHaveBeenCalledWith(link().id, { shareNames: true, shareReadings: false });
    expect(family.listFamily).toHaveBeenCalledTimes(2);
  });

  test('o motivo da recusa fica no campo', async () => {
    family.inviteToFollowMe.mockRejectedValueOnce(new Error('Este e-mail não está autorizado neste servidor.'));
    await open(FamilyScreen);
    await press('Convidar alguém');
    await type('E-mail da conta Google da pessoa', 'bia@example.com');
    await press('Convidar');
    expect(seen('Este e-mail não está autorizado neste servidor.')).toBe(true);
  });

  test('muda o que mostra e para de compartilhar', async () => {
    family.listFamily.mockResolvedValue({ sharing: [link()], following: [] });
    await open(FamilyScreen);
    await fireEvent.press(toggle('Mostrar os valores da última medição'));
    expect(family.changeShares).toHaveBeenCalledWith('v1', { shareReadings: true });
    confirm.mockResolvedValueOnce(false);
    await press('Parar de compartilhar com Bia');
    expect(family.removeFamilyLink).not.toHaveBeenCalled();
    await press('Parar de compartilhar com Bia');
    expect(family.removeFamilyLink).toHaveBeenCalledWith('v1');
  });

  test('aceita e recusa convites, sem pedir o resumo antes de aceitar', async () => {
    family.listFamily.mockResolvedValue({ sharing: [], following: [link({ status: 'pending' })] });
    await open(FamilyScreen);
    expect(family.getFamilySummary).not.toHaveBeenCalled();
    await press('Aceitar o convite de Bia');
    expect(family.acceptInvite).toHaveBeenCalledWith('v1');
    await press('Recusar o convite de Bia');
    expect(family.removeFamilyLink).toHaveBeenCalledWith('v1');
  });

  test('resumo: hoje, última medição e quando atualizou, sem dizer que não tomou', async () => {
    family.listFamily.mockResolvedValue({ sharing: [], following: [link()] });
    const at = new Date().toISOString();
    family.getFamilySummary.mockResolvedValue(summary({ lastReading: { createdAt: at, systolic: null, diastolic: null } }));
    await open(FamilyScreen);
    expect(seen('00:00, Remédio') && seen('Sem marcação') && seen(/^Atualizado hoje às/)).toBe(true);
    expect(seen(/não quer dizer que a pessoa não tomou/) && seen(/^Mediu hoje às .* não são compartilhados/)).toBe(true);
    family.getFamilySummary.mockResolvedValue(summary({
      doses: [{ reminderKey: 'k', day: dayKey(new Date()), status: 'taken', at }], lastReading: { createdAt: at, systolic: 128, diastolic: 82 },
    }));
    await press('Atualizar os dados de Bia');
    expect(seen(/^Marcou que tomou, hoje às/) && seen(/^128\/82 mmHg, hoje/)).toBe(true);
    // Uma falha mantém o que já se sabia, com o aviso.
    family.getFamilySummary.mockRejectedValue(new Error('Sem conexão com o servidor.'));
    await press('Atualizar os dados de Bia');
    expect(seen(/^Sem conexão com o servidor\. O que está abaixo pode ter mudado/) && seen(/^128\/82/)).toBe(true);
  });

  test('resumo respeita o ciclo e diz que os se necessário não são compartilhados', async () => {
    family.listFamily.mockResolvedValue({ sharing: [], following: [link()] });
    const cycle = days => [{ ...summary().reminders[0], everyDays: 2, cycleStart: addDays(dayKey(new Date()), days) }];
    family.getFamilySummary.mockResolvedValue(summary({ reminders: cycle(-1) }));
    await open(FamilyScreen);
    expect(seen('Nenhuma dose prevista para hoje.') && seen(/só se necessário não são compartilhados nem contam nesta data/)).toBe(true);
    family.getFamilySummary.mockResolvedValue(summary({ reminders: cycle(-2) }));
    await press('Atualizar os dados de Bia');
    expect(seen('00:00, Remédio')).toBe(true);
  });

  test('avisar neste aparelho: diz os limites, liga, e explica a permissão negada', async () => {
    const name = 'Avisar neste aparelho se uma dose ficar sem marcação';
    family.listFamily.mockResolvedValue({ sharing: [], following: [link()] });
    getReminderState.mockResolvedValue({ permission: false });
    watch.setFamilyWatch.mockRejectedValueOnce(new Error('Ative as notificações.'));
    await open(FamilyScreen);
    expect(seen(/pode atrasar ou não chegar\. Não é um serviço de emergência/)).toBe(true);
    await fireEvent.press(toggle(name));
    expect(isOn(name)).toBe(false);
    expect(seen('Os avisos estão bloqueados')).toBe(true);
    getReminderState.mockResolvedValue({ permission: true });
    await fireEvent.press(toggle(name));
    expect(watch.setFamilyWatch).toHaveBeenLastCalledWith(true);
    expect(isOn(name)).toBe(true);
    expect(seen('Os avisos estão bloqueados')).toBe(false);
  });

  test('servidor antigo: mostra a explicação e deixa tentar de novo', async () => {
    family.listFamily.mockRejectedValueOnce(new Error('Este servidor é antigo e ainda não faz isto.'));
    await open(FamilyScreen);
    expect(seen(/servidor é antigo/)).toBe(true);
    expect(seen('Quem me acompanha')).toBe(false);
    await press('Tentar de novo');
    expect(seen('Quem me acompanha') && !seen(/servidor é antigo/)).toBe(true);
  });
});

test('aparelhos: diz qual é este e encerra só os outros', async () => {
  const session = { createdAt: '2026-01-02T12:00:00Z', lastUsedAt: '2026-02-03T12:00:00Z', current: false };
  devices.listDevices.mockResolvedValue([{ ...session, id: '1', deviceName: 'Meu celular', current: true }, { ...session, id: '2', deviceName: null }]);
  await open(DevicesScreen);
  expect(seen('✓ Este aparelho') && seen(/^Usado por último em 03\/02\/2026/)).toBe(true);
  expect(rntl.screen.getAllByRole('button', { name: /^Encerrar sessão/ })).toHaveLength(1);
  await press('Encerrar sessão em Aparelho sem nome');
  expect(devices.endDevice).toHaveBeenCalledWith('2');
  expect(devices.listDevices).toHaveBeenCalledTimes(2);
});

describe('cópia dos dados', () => {
  test('exportar avisa que não tem senha; a falha fica na tela', async () => {
    backup.shareBackup.mockRejectedValueOnce(new Error('Não foi possível gerar a cópia.'));
    await open(BackupSection);
    expect(seen(/não tem senha e contém dados da sua saúde/)).toBe(true);
    await press('Exportar cópia');
    expect(seen('Não foi possível gerar a cópia.')).toBe(true);
  });

  test('restaurar confirma que nada é apagado e conta o que entrou', async () => {
    const { restoreFromBackup } = useAppStore.getState();
    await open(BackupSection);
    backup.pickBackup.mockResolvedValueOnce(null);
    await press('Restaurar de um arquivo');
    expect(confirm).not.toHaveBeenCalled();
    backup.pickBackup.mockResolvedValue('{}');
    confirm.mockResolvedValueOnce(false);
    await press('Restaurar de um arquivo');
    expect(confirm.mock.lastCall[0].message).toMatch(/à conta ana@example\.com\. Nada é apagado/);
    expect(restoreFromBackup).not.toHaveBeenCalled();
    restoreFromBackup.mockResolvedValueOnce({ readings: 1, items: 3 });
    await press('Restaurar de um arquivo');
    expect(seen('Entrou 1 medição e 3 outros registros, como lembretes e doses. Nada foi apagado.')).toBe(true);
    await press('Restaurar de um arquivo');
    expect(seen('Nada novo para acrescentar')).toBe(true);
  });
});

describe('excluir conta', () => {
  const start = async () => {
    await open(SyncSection);
    await fireEvent.press(rntl.screen.getByRole('button', { name: /^Excluir conta\./ }));
  };

  test('sem conta, não aparece; nem os aparelhos', async () => {
    useAppStore.setState({ account: null, syncStatus: 'idle' });
    await open(SyncSection);
    expect(rntl.screen.queryByRole('button', { name: /^Excluir conta/ })).toBeNull();
    expect(rntl.screen.queryByRole('link', { name: /^Aparelhos conectados/ })).toBeNull();
  });

  test('explica, oferece a cópia e só exclui com o e-mail certo e a confirmação', async () => {
    const { deleteAccount } = useAppStore.getState();
    await start();
    expect(seen(/cópias antigas do servidor, até quem cuida dele apagar/) && seen(/outros aparelhos/)).toBe(true);
    await press('Exportar uma cópia antes');
    expect(backup.shareBackup).toHaveBeenCalled();
    await type('Para confirmar, digite o e-mail da conta', 'outra@example.com');
    await press('Excluir minha conta');
    expect(seen(/^O e-mail não é igual/)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    await type('Para confirmar, digite o e-mail da conta', ' Ana@Example.com ');
    confirm.mockResolvedValueOnce(false);
    await press('Excluir minha conta');
    expect(deleteAccount).not.toHaveBeenCalled();
    await press('Excluir minha conta');
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'Conta excluída.' });
  });

  test('a falha fica na tela; com a sessão vencida, pede para entrar antes', async () => {
    useAppStore.setState({ deleteAccount: jest.fn(async () => { throw new Error('Não deu para confirmar a exclusão.'); }) });
    await start();
    await type('Para confirmar, digite o e-mail da conta', 'ana@example.com');
    await press('Excluir minha conta');
    expect(seen('Não deu para confirmar a exclusão.')).toBe(true);
    await act(async () => useAppStore.setState({ syncStatus: 'unauthorized' }));
    expect(rntl.screen.queryByRole('button', { name: 'Excluir minha conta' })).toBeNull();
  });

  test('a tela fica coberta enquanto exclui', async () => {
    useAppStore.setState({ accountWork: 'deleting' });
    await open(AccountOverlay);
    expect(seen('Excluindo a conta…')).toBe(true);
  });
});
