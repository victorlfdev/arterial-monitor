import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Account } from '../types';
import { createClientId } from './client-id';

const STORAGE_KEY = '@pressao_arterial_arquivos';
const FIRST_FILE = 'bp-monitor.db';

/** De quem é cada arquivo SQLite deste aparelho. Fica em um único valor: ou muda tudo, ou nada. */
export interface Registry {
  /** Arquivo em uso: o do visitante ou o de uma conta. */
  active: string;
  /** Dados de quem usa o app sem entrar. */
  guest: string;
  /** Por id da conta. */
  accounts: Record<string, { file: string; email: string; name: string | null }>;
}

function isValid(value: unknown): value is Registry {
  const registry = value as Registry | null;
  if (!registry || typeof registry !== 'object' || !registry.accounts || typeof registry.accounts !== 'object') return false;
  const files = [registry.guest, ...Object.values(registry.accounts).map(entry => entry?.file)];
  return files.every(file => typeof file === 'string' && /^bp-monitor[\w-]*\.db$/.test(file)) &&
    new Set(files).size === files.length && files.includes(registry.active);
}

/** Falha de leitura é erro, não registro vazio: abrir outro arquivo faria as medições parecerem perdidas. */
export async function readRegistry(): Promise<Registry> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  try {
    const registry: unknown = saved && JSON.parse(saved);
    if (isValid(registry)) return registry;
  } catch {
    // Ilegível: recomeça. O próprio arquivo guarda de quem é (veja localDB).
  }
  return { active: FIRST_FILE, guest: FIRST_FILE, accounts: {} };
}

export async function writeRegistry(registry: Registry): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(registry));
}

/** Conta dona do arquivo em uso; null para o visitante. */
export function activeAccount(registry: Registry): Account | null {
  const entry = Object.entries(registry.accounts).find(([, { file }]) => file === registry.active);
  return entry ? { id: entry[0], email: entry[1].email, name: entry[1].name } : null;
}

const newFile = () => `bp-monitor-${createClientId()}.db`;

/**
 * Registro com a conta em uso. `claimGuest` entrega a ela o arquivo do visitante, que ganha
 * outro; só vale para conta sem arquivo. Nunca muda o dono do arquivo de uma conta.
 */
export function withAccount(registry: Registry, { id, email, name }: Account, claimGuest: boolean): Registry {
  const known = registry.accounts[id];
  const claimed = !known && claimGuest;
  const file = known?.file ?? (claimed ? registry.guest : newFile());
  return {
    active: file,
    guest: claimed ? newFile() : registry.guest,
    accounts: { ...registry.accounts, [id]: { file, email, name } },
  };
}

export function withGuest(registry: Registry): Registry {
  return { ...registry, active: registry.guest };
}

/** Registro sem a conta. Se ela estava em uso, o visitante assume. */
export function withoutAccount(registry: Registry, id: string): Registry {
  const { [id]: removed, ...accounts } = registry.accounts;
  return { ...registry, accounts, active: removed?.file === registry.active ? registry.guest : registry.active };
}
