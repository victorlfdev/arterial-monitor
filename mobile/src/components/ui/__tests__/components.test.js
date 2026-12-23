// Contrato mínimo das dependências de dados, que têm testes próprios.
jest.mock('@/lib/bpClassification', () => ({
  classifyPressure: systolic => (systolic >= 140 ? { key: 'stage1', label: 'Estágio 1', tone: 'high' } : { key: 'normal', label: 'Normal', tone: 'normal' }),
}));
jest.mock('@/store/useAppStore', () => {
  const state = { account: { id: 'a', email: 'ana@example.com', name: null }, syncStatus: 'idle', lastSync: null, pendingCount: 0, fetchReadings: jest.fn(async () => {}) };
  return { __esModule: true, default: Object.assign(selector => selector(state), { state }) };
});

const React = require('react');
const { StyleSheet, Text } = require('react-native');
const { fireEvent, render } = require('@testing-library/react-native');
// `screen` é trocado a cada render: precisa ser lido do módulo, não desestruturado.
const rntl = require('@testing-library/react-native');
const useAppStore = require('@/store/useAppStore').default;
const { lightColors } = require('@/theme');
const { Badge } = require('../badge');
const { Banner } = require('../banner');
const { Button } = require('../button');
const { Chip } = require('../chip');
const { EmptyState } = require('../empty-state');
const { ErrorState } = require('../error-state');
const { GradientButton } = require('../gradient-button');
const { Icon, iconNames } = require('../Icon');
const { Field } = require('../input');
const { ProgressBar } = require('../progress-bar');
const { ReadingCard } = require('../reading-card');
const { Section } = require('../section');
const { SwitchRow } = require('../switch-row');
const { SyncStatus } = require('../sync-status');
const { WeekStrip } = require('../week-strip');

const h = React.createElement;
const style = node => StyleSheet.flatten(node.props.style);

test.each(iconNames)('o ícone %s desenha um símbolo de verdade', async name => {
  await render(h(Icon, { name }));
  const glyph = rntl.screen.toJSON().children.join('');
  expect(glyph).not.toBe('?');
  expect(glyph).not.toBe('');
});

describe.each([['Button', Button], ['GradientButton', GradientButton]])('%s', (_, Component) => {
  test('tem rótulo, alvo de 48 ou mais e responde ao toque', async () => {
    const onPress = jest.fn();
    await render(h(Component, { title: 'Salvar', onPress, accessibilityHint: 'Guarda a medição' }));
    const button = rntl.screen.getByRole('button', { name: 'Salvar' });
    expect(style(button).minHeight).toBeGreaterThanOrEqual(48);
    expect(button.props.accessibilityHint).toBe('Guarda a medição');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test.each([['loading', { disabled: true, busy: true }], ['disabled', { disabled: true, busy: false }]])('%s bloqueia o toque e mantém o rótulo', async (prop, state) => {
    const onPress = jest.fn();
    await render(h(Component, { title: 'Salvar', onPress, [prop]: true }));
    const button = rntl.screen.getByRole('button', { name: 'Salvar' });
    expect(button.props.accessibilityState).toEqual(state);
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});

test('Chip informa o estado e mostra ✓ além da cor', async () => {
  const onPress = jest.fn();
  const view = await render(h(Chip, { label: 'Braço direito', selected: false, onPress, role: 'checkbox' }));
  const before = JSON.stringify(view.toJSON());
  await fireEvent.press(rntl.screen.getByRole('checkbox', { name: 'Braço direito', checked: false }));
  expect(onPress).toHaveBeenCalledTimes(1);
  await view.rerender(h(Chip, { label: 'Braço direito', selected: true, onPress, role: 'checkbox' }));
  expect(rntl.screen.getByRole('checkbox', { checked: true })).toBeTruthy();
  expect(JSON.stringify(view.toJSON()).match(/"type":"Text"/g).length).toBe(before.match(/"type":"Text"/g).length + 1);
});

test('Field liga rótulo, unidade e erro ao campo', async () => {
  const onChangeText = jest.fn();
  const ref = React.createRef();
  await render(h(Field, { label: 'Sistólica', unit: 'mmHg', value: '', onChangeText, error: 'Use um número entre 20 e 500.', hint: 'escondida', ref, large: true }));
  const input = rntl.screen.getByLabelText('Sistólica, em mmHg');
  expect(input.props.accessibilityHint).toBe('Use um número entre 20 e 500.');
  expect(rntl.screen.getByText('Use um número entre 20 e 500.')).toBeTruthy();
  expect(rntl.screen.queryByText('escondida')).toBeNull();
  await fireEvent.changeText(input, '128');
  expect(onChangeText).toHaveBeenCalledWith('128');
  expect(ref.current).toBeTruthy();
});

test('SwitchRow alterna pela linha inteira', async () => {
  const onValueChange = jest.fn();
  await render(h(SwitchRow, { label: 'Lembrete da manhã', description: 'Às 07:00', value: true, onValueChange }));
  await fireEvent.press(rntl.screen.getByRole('switch', { name: 'Lembrete da manhã', checked: true }));
  expect(onValueChange).toHaveBeenCalledWith(false);
});

test('ProgressBar tem preenchimento visível e limita o valor', async () => {
  const view = await render(h(ProgressBar, { progress: 0.6, label: '3 de 5 dias' }));
  expect(style(rntl.screen.getByTestId('progress-fill'))).toMatchObject({ width: '60%', backgroundColor: lightColors.tealStrong });
  expect(rntl.screen.getByRole('progressbar', { name: '3 de 5 dias' }).props).toMatchObject({ 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 60 });
  await view.rerender(h(ProgressBar, { progress: 7, label: 'Pronto' }));
  expect(rntl.screen.getByRole('progressbar').props['aria-valuenow']).toBe(100);
});

test.each(['normal', 'elevated', 'high'])('Badge %s usa o texto legível, nunca a cor viva', async tone => {
  await render(h(Badge, { label: 'Classe', tone }));
  expect(style(rntl.screen.getByText('Classe')).color).toBe(lightColors.pressure[tone].text);
});

const reading = {
  id: 1, client_id: 'a', server_id: null, systolic: 142, diastolic: 88, heart_rate: 72, medication_used: null, medication_name: null,
  symptoms: 'Tontura', notes: null, arm: 'left', created_at: new Date(2026, 7, 12, 7, 30).toISOString(), updated_at: '', synced_at: null, sync_error: 'valor recusado',
};

test('ReadingCard mostra a pressão em 32px neutros, data absoluta e o erro de envio', async () => {
  const onEdit = jest.fn();
  const onDelete = jest.fn();
  await render(h(ReadingCard, { reading, onEdit, onDelete }));
  expect(style(rntl.screen.getByText('142/88'))).toMatchObject({ fontSize: 32, color: lightColors.label });
  expect(rntl.screen.getByText('12/08/2026 às 07:30')).toBeTruthy();
  expect(rntl.screen.getByText('Não sincronizada: valor recusado')).toBeTruthy();
  expect(rntl.screen.queryByText('Sem remédio')).toBeNull();
  expect(rntl.screen.getByLabelText(/^Pressão 142 por 88 milímetros de mercúrio\. Estágio 1\. 12 de agosto de 2026 às 07:30\. .*Tontura/)).toBeTruthy();
  await fireEvent.press(rntl.screen.getByRole('button', { name: /^Editar medição de 12 de agosto/ }));
  await fireEvent.press(rntl.screen.getByRole('button', { name: /^Excluir medição de 12 de agosto/ }));
  expect(onEdit).toHaveBeenCalledTimes(1);
  expect(onDelete).toHaveBeenCalledTimes(1);
});

test('WeekStrip descreve cada dia em palavras', async () => {
  const day = (offset, extra) => ({ day: `2026-08-${10 + offset}`, date: new Date(2026, 7, 10 + offset, 12), morning: false, evening: false, any: false, isToday: false, isFuture: false, ...extra });
  await render(h(WeekStrip, { days: [day(0, { any: true, morning: true, evening: true }), day(1), day(2, { isToday: true }), day(3, { isFuture: true })] }));
  expect(rntl.screen.getByLabelText('segunda-feira, 10 de agosto: medição feita (manhã e noite)')).toBeTruthy();
  expect(rntl.screen.getByLabelText('terça-feira, 11 de agosto: sem medição')).toBeTruthy();
  expect(rntl.screen.getByLabelText('Hoje, quarta-feira, 12 de agosto: sem medição até agora')).toBeTruthy();
  expect(rntl.screen.getByText('Hoje')).toBeTruthy();
  expect(rntl.screen.getByLabelText('quinta-feira, 13 de agosto: ainda vai chegar')).toBeTruthy();
});

test('Section, EmptyState e ErrorState têm título e ação', async () => {
  const onPress = jest.fn();
  await render(h(React.Fragment, null,
    h(Section, { title: 'Esta semana', action: { label: 'Ver tudo', onPress } }, h(Text, null, 'conteúdo')),
    h(EmptyState, { icon: 'heart', title: 'Nada ainda', message: 'Meça a pressão.', action: { label: 'Medir', onPress } }),
    h(ErrorState, { message: 'Falhou ao ler.', onRetry: onPress })));
  expect(rntl.screen.getByRole('header', { name: 'Esta semana' })).toBeTruthy();
  for (const name of ['Ver tudo: Esta semana', 'Medir', 'Tentar de novo']) await fireEvent.press(rntl.screen.getByRole('button', { name }));
  expect(onPress).toHaveBeenCalledTimes(3);
});

test('Banner urgente é um alerta e aceita uma ação', async () => {
  await render(h(Banner, { tone: 'urgent', title: 'Pressão muito alta', message: 'Ligue 192.' }, h(Text, null, 'ação')));
  expect(rntl.screen.getByRole('alert').props.accessibilityLiveRegion).toBe('assertive');
  expect(rntl.screen.getByText('ação')).toBeTruthy();
});

test('SyncStatus sem conta não fala em envio; com sessão vencida, manda entrar de novo', async () => {
  const { account } = useAppStore.state;
  Object.assign(useAppStore.state, { account: null, syncStatus: 'idle', pendingCount: 2 });
  const view = await render(h(SyncStatus));
  expect(rntl.screen.getByText('Dados guardados neste aparelho')).toBeTruthy();
  expect(rntl.screen.queryByText(/envio/)).toBeNull();
  Object.assign(useAppStore.state, { account, syncStatus: 'unauthorized' });
  await view.rerender(h(SyncStatus, { key: 'vencida' }));
  expect(rntl.screen.getByText('Entre de novo na sua conta')).toBeTruthy();
});

test('SyncStatus explica a falta de conexão e deixa tentar de novo', async () => {
  Object.assign(useAppStore.state, { syncStatus: 'offline', pendingCount: 2 });
  const view = await render(h(SyncStatus));
  expect(rntl.screen.getByText('Sem conexão com o servidor')).toBeTruthy();
  expect(rntl.screen.getByText('2 alterações esperam envio.')).toBeTruthy();
  await fireEvent.press(rntl.screen.getByRole('button', { name: 'Tentar sincronizar de novo' }));
  expect(useAppStore.state.fetchReadings).toHaveBeenCalledTimes(1);
  Object.assign(useAppStore.state, { syncStatus: 'ok', pendingCount: 0, lastSync: new Date().toISOString() });
  await view.rerender(h(SyncStatus, { key: 'ok' }));
  expect(rntl.screen.getByText(/^Sincronizado hoje às \d\d:\d\d$/)).toBeTruthy();
});
