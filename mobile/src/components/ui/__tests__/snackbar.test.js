jest.mock('@/theme', () => ({
  useAppColors: () => ({ systemGreen: '#008000', systemRed: '#cc0000', systemBlue: '#0000cc', secondarySystemBackground: '#ffffff' }),
  spacing: { xs: 4, sm: 8, md: 12 }, radius: { md: 10 },
}));
jest.mock('@/theme/fontScale', () => ({ useFontScale: () => 1, scaleFont: value => value }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24 }) }));
jest.mock('../Icon', () => ({ Icon: () => null }));

const React = require('react');
const { create, act } = require('react-test-renderer');
const { SnackbarProvider, showToast } = require('../snackbar');

test('the first toast can appear and disappear without changing hook order', async () => {
  jest.useFakeTimers();
  let tree;
  await act(async () => { tree = create(React.createElement(SnackbarProvider)); });
  expect(tree.toJSON()).toBeNull();
  await act(async () => { showToast({ message: 'Medição salva' }); });
  expect(JSON.stringify(tree.toJSON())).toContain('Medição salva');
  await act(async () => { jest.advanceTimersByTime(3500); });
  expect(tree.toJSON()).toBeNull();
  await act(async () => tree.unmount());
  jest.useRealTimers();
});
