const { Platform } = require('react-native');
const { scaleFont } = require('../fontScale');

afterEach(() => { Platform.OS = 'ios'; });

test('no celular devolve a base: o <Text> já aplica a escala do sistema', () => {
  for (const os of ['ios', 'android']) {
    Platform.OS = os;
    expect(scaleFont(17, 1.5)).toBe(17);
  }
});

test('na web multiplica pela escala escolhida', () => {
  Platform.OS = 'web';
  expect(scaleFont(16, 1.5)).toBe(24);
});
