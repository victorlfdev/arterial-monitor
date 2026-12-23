import AsyncStorage from '@react-native-async-storage/async-storage';

const SERVER_URL_STORAGE_KEY = '@pressao_arterial_server_url';
const SERVER_TOKEN_STORAGE_KEY = '@pressao_arterial_server_token';
export const DEFAULT_SERVER_URL = 'http://100.109.39.19:3001';

export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim();
  let url: URL | null = null;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    // Tratado abaixo, com a mesma mensagem dos demais endereços inválidos.
  }
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use uma URL HTTP ou HTTPS válida para o servidor.');
  }
  return url.toString().replace(/\/+$/, '');
}

export function defaultServerUrl(): string {
  return normalizeServerUrl(process.env.EXPO_PUBLIC_SERVER_URL || DEFAULT_SERVER_URL);
}

export async function getServerUrl(): Promise<string> {
  const savedUrl = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
  return savedUrl ? normalizeServerUrl(savedUrl) : defaultServerUrl();
}

export async function setServerUrl(url: string): Promise<string> {
  const normalizedUrl = normalizeServerUrl(url);
  await AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, normalizedUrl);
  return normalizedUrl;
}

export async function resetServerUrl(): Promise<string> {
  await AsyncStorage.removeItem(SERVER_URL_STORAGE_KEY);
  return defaultServerUrl();
}

/** Senha de acesso (Bearer) do servidor, quando ele exige uma. */
export async function getServerToken(): Promise<string | null> {
  return (await AsyncStorage.getItem(SERVER_TOKEN_STORAGE_KEY)) || null;
}

export async function setServerToken(token: string | null): Promise<void> {
  const trimmed = token?.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(SERVER_TOKEN_STORAGE_KEY);
    return;
  }
  // Um caractere fora do ASCII visível faria o fetch falhar com um erro incompreensível.
  if (!/^[\x21-\x7e]+$/.test(trimmed)) throw new Error('O token não pode ter espaços nem acentos.');
  await AsyncStorage.setItem(SERVER_TOKEN_STORAGE_KEY, trimmed);
}
