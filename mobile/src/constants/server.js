import AsyncStorage from '@react-native-async-storage/async-storage';

const SERVER_URL_STORAGE_KEY = '@pressao_arterial_server_url';
const DEFAULT_SERVER_URL = 'http://100.109.39.19:3001';

export async function getServerUrl() {
  const savedUrl = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
  return normalizeServerUrl(savedUrl || process.env.EXPO_PUBLIC_SERVER_URL || DEFAULT_SERVER_URL);
}

export function normalizeServerUrl(value) {
  const trimmed = value.trim();
  const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use uma URL HTTP ou HTTPS válida para o servidor.');
  }
  return url.toString().replace(/\/+$/, '');
}

export async function setServerUrl(url) {
  const normalizedUrl = normalizeServerUrl(url);
  await AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, normalizedUrl);
  return normalizedUrl;
}

export async function resetServerUrl() {
  await AsyncStorage.removeItem(SERVER_URL_STORAGE_KEY);
  return normalizeServerUrl(process.env.EXPO_PUBLIC_SERVER_URL || DEFAULT_SERVER_URL);
}

export { DEFAULT_SERVER_URL };
