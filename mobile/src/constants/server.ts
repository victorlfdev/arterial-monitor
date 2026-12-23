import AsyncStorage from '@react-native-async-storage/async-storage';

const SERVER_URL_STORAGE_KEY = '@pressao_arterial_server_url';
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

/** Restos da versão sem contas: o código de acesso não serve mais e não deve ficar guardado. */
export async function removeLegacyAccess(): Promise<void> {
  await AsyncStorage.removeItem('@pressao_arterial_server_token');
  await AsyncStorage.removeItem('@pressao_arterial_last_sync');
}

/**
 * Endereços em que http:// não sai da rede da pessoa: este aparelho, a rede
 * local e o Tailscale (100.64.0.0/10, fd7a:… e *.ts.net).
 */
function isPrivateHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (name.includes(':')) return name === '::1' || /^f[cd][0-9a-f]{2}:/.test(name) || /^fe[89ab][0-9a-f]:/.test(name);
  const parts = name.split('.').map(Number);
  if (parts.length === 4 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)) {
    const [a, b] = parts;
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return !name.includes('.') || /\.(local|lan|home\.arpa|internal|ts\.net)$/.test(name);
}

/** true se as medições viajariam pela internet sem criptografia. */
export function isInsecureUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && !isPrivateHost(hostname);
  } catch {
    return false;
  }
}
