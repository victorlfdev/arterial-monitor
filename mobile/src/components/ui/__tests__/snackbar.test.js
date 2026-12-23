jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24 }) }));

const React = require('react');
const { AccessibilityInfo } = require('react-native');
const { act, fireEvent, render } = require('@testing-library/react-native');
// `screen` é trocado a cada render: precisa ser lido do módulo, não desestruturado.
const rntl = require('@testing-library/react-native');
const { SnackbarProvider, showToast } = require('../snackbar');

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await render(React.createElement(SnackbarProvider));
});

afterEach(async () => {
  await act(async () => { jest.runAllTimers(); });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('o aviso fica 5 segundos, em até 4 linhas, numa região viva sempre montada', async () => {
  expect(rntl.screen.getByTestId('snackbar-region').props.accessibilityLiveRegion).toBe('polite');
  await act(async () => { showToast({ message: 'Medição salva' }); });
  expect(rntl.screen.getByText('Medição salva').props.numberOfLines).toBe(4);
  await act(async () => { jest.advanceTimersByTime(4900); });
  expect(rntl.screen.getByText('Medição salva')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(rntl.screen.queryByText('Medição salva')).toBeNull();
  expect(rntl.screen.getByTestId('snackbar-region')).toBeTruthy();
});

test('no iOS o aviso é falado', async () => {
  await act(async () => { showToast({ message: 'Medição excluída', type: 'info' }); });
  expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Medição excluída');
});

test('a ação executa uma vez e fecha o aviso', async () => {
  const onAction = jest.fn();
  await act(async () => { showToast({ message: 'Medição excluída', actionLabel: 'Desfazer', onAction }); });
  await fireEvent.press(rntl.screen.getByRole('button', { name: 'Desfazer' }));
  expect(onAction).toHaveBeenCalledTimes(1);
  expect(rntl.screen.queryByText('Medição excluída')).toBeNull();
});
