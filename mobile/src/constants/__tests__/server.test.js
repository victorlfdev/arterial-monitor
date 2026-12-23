jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn(),
}));
const storage = require('@react-native-async-storage/async-storage');
const { getServerUrl, setServerUrl, resetServerUrl, normalizeServerUrl, isInsecureUrl, DEFAULT_SERVER_URL } = require('../server');
const originalEnv = process.env.EXPO_PUBLIC_SERVER_URL;
beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.EXPO_PUBLIC_SERVER_URL;
});
afterAll(() => {
  if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_SERVER_URL;
  else process.env.EXPO_PUBLIC_SERVER_URL = originalEnv;
});

test('uses the default when no server is configured', async () => {
  expect(await getServerUrl()).toBe(DEFAULT_SERVER_URL);
});
test('preserves the HTTPS scheme of an environment URL', async () => {
  process.env.EXPO_PUBLIC_SERVER_URL = 'https://example.com/';
  expect(await getServerUrl()).toBe('https://example.com');
});
test('saved settings override build defaults and reset returns the effective default', async () => {
  process.env.EXPO_PUBLIC_SERVER_URL = 'https://build.example';
  storage.getItem.mockResolvedValue('http://saved.example:3001');
  expect(await getServerUrl()).toBe('http://saved.example:3001');
  expect(await resetServerUrl()).toBe('https://build.example');
  expect(storage.removeItem).toHaveBeenCalled();
});
test('normalizes hostnames, whitespace, trailing slashes and path prefixes', async () => {
  expect(await setServerUrl(' localhost:3001/ ')).toBe('http://localhost:3001');
  expect(normalizeServerUrl('https://example.com/bp/')).toBe('https://example.com/bp');
});
test.each(['ftp://example.com', 'https://user:password@example.com', 'https://example.com?x=1', 'https://example.com#hash', ''])('rejects an invalid server URL: %s', value => {
  expect(() => normalizeServerUrl(value)).toThrow();
});

test.each([
  ['http://exemplo.com', true], ['http://8.8.8.8:3001', true], ['http://172.32.0.1', true], ['http://100.128.0.1', true], ['http://[2001:db8::1]', true],
  ['https://exemplo.com', false], ['http://192.168.0.2', false], ['http://10.0.0.2', false], ['http://172.16.0.1', false],
  ['http://100.64.0.1:3001', false], ['http://casa.tail1234.ts.net', false], ['http://localhost:3001', false], ['http://[fd7a:115c::1]', false],
])('http sem proteção em %s: %s', (url, expected) => expect(isInsecureUrl(url)).toBe(expected));
