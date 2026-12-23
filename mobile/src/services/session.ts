import type { Account } from '../types';

const STORAGE_KEY = 'pressaoviva_sessao';

/** Guardada inteira em um só valor: o token só pode ir ao endereço que o criou. */
export interface Session {
  url: string;
  token: string;
  account: Account;
}

/** null na web e em builds sem o módulo nativo. */
async function importStore() {
  try {
    const store = await import('expo-secure-store');
    return await store.isAvailableAsync() ? store : null;
  } catch {
    return null;
  }
}
let store: ReturnType<typeof importStore> | undefined;
const load = () => (store ??= importStore());

function isValid(value: unknown): value is Session {
  const session = value as Session | null;
  return !!session && [session.url, session.token, session.account?.id, session.account?.email]
    .every(text => typeof text === 'string' && text !== '');
}

/** null = não há sessão. Rejeita se o cofre do aparelho não puder ser lido, para ninguém concluir que a pessoa saiu. */
export async function readSession(): Promise<Session | null> {
  const saved = await (await load())?.getItemAsync(STORAGE_KEY);
  if (!saved) return null;
  try {
    const session: unknown = JSON.parse(saved);
    return isValid(session) ? session : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: Session): Promise<void> {
  const available = await load();
  if (!available) throw new Error('SecureStore indisponível');
  await available.setItemAsync(STORAGE_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  await (await load())?.deleteItemAsync(STORAGE_KEY);
}
