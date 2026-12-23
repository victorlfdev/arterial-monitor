import Constants from 'expo-constants';
import { getServerUrl, isInsecureUrl, removeLegacyAccess } from '../constants/server';
import { UserError, toUserError } from '../lib/errors';
import type { Account } from '../types';
import { readRegistry, withAccount, withGuest, writeRegistry } from './account-files';
import { ApiError, loginWithGoogle, logout } from './api';
import { requestGoogleLogin, signOutOfGoogle } from './google';
import { activateFile, getFileAccount, summarizeFile, type FileSummary } from './localDB';
import { cancelMedicationReminders } from './notifications';
import { clearSession, readSession, saveSession, type Session } from './session';

function explain(error: unknown, email: string): UserError {
  if (!(error instanceof ApiError)) return toUserError(error, 'Não foi possível entrar. Tente de novo.');
  if (error.code === 'not_allowed') {
    return new UserError(`O e-mail ${email} não está autorizado neste servidor. Peça a quem cuida do servidor para autorizar, ou entre com outra conta.`);
  }
  if (error.kind === 'offline') {
    return new UserError('Sem conexão com o servidor. Confira a internet e tente de novo. Suas medições continuam neste aparelho.');
  }
  if (error.status === 404) return new UserError('Este servidor é antigo e não aceita contas. Avise quem cuida dele.');
  if (error.status === 429) return new UserError('Foram muitas tentativas. Espere alguns minutos e tente de novo.');
  return new UserError(error.message, { cause: error });
}

/** Google e servidor confirmam quem é a pessoa. Nada muda no aparelho. null se ela cancelar. */
export async function authenticate(onGoogleDone: () => void): Promise<Session | null> {
  const url = await getServerUrl();
  if (isInsecureUrl(url)) {
    throw new UserError('O endereço do servidor não é seguro: começa com http:// e está na internet. Use um endereço https:// em Servidor (avançado).');
  }
  const google = await requestGoogleLogin();
  if (!google) return null;
  onGoogleDone();
  try {
    const device = Constants.deviceName?.trim().slice(0, 80);
    return { url, ...await loginWithGoogle(url, google.idToken, device || undefined) };
  } catch (error) {
    await signOutOfGoogle(); // Permite escolher outra conta na próxima tentativa.
    throw explain(error, google.email);
  }
}

/** O que a pessoa precisa saber antes de entrar: se a conta já tem arquivo aqui e o que há no do visitante. */
export async function previewLogin(account: Account): Promise<{ known: boolean; guest: FileSummary }> {
  const registry = await readRegistry();
  return { known: !!registry.accounts[account.id], guest: await summarizeFile(registry.guest) };
}

/**
 * Passa a usar os dados da conta. Chame dentro de `exclusively`. Devolve se o arquivo em uso mudou.
 * A sessão é gravada antes do registro: se o app fechar entre as duas, ela não combina com o
 * arquivo em uso, nada sincroniza e `recoverSession` a descarta.
 */
export async function enterAccount(session: Session, claimGuest: boolean): Promise<boolean> {
  const registry = await readRegistry();
  const previous = await readSession().catch(() => null);
  const next = withAccount(registry, session.account, claimGuest);
  const changed = next.active !== registry.active;
  // Os ids dos lembretes se repetem entre arquivos: os da outra pessoa precisam sair antes.
  if (changed) await cancelMedicationReminders();
  await activateFile(next, async () => {
    await saveSession(session);
    try {
      await writeRegistry(next);
    } catch (error) {
      await (previous ? saveSession(previous) : clearSession()).catch(() => {});
      throw error;
    }
  });
  if (previous && previous.token !== session.token) revoke(previous);
  return changed;
}

/** Volta aos dados do visitante. Chame dentro de `exclusively`. O arquivo da conta fica no aparelho. */
export async function leaveAccount(): Promise<Session | null> {
  const session = await readSession().catch(() => null);
  const next = withGuest(await readRegistry());
  await cancelMedicationReminders();
  await activateFile(next, () => writeRegistry(next));
  // Se falhar, a sessão que sobrou não vale para o visitante e sai na próxima abertura.
  await clearSession().catch(() => {});
  return session;
}

/** Em segundo plano: sem rede, a pessoa sai do mesmo jeito. */
function revoke(session: Session): void {
  logout(session).catch(() => {});
}

/** Esquece um login que não será usado: aqui, no servidor e no Google. */
export async function forgetLogin(session: Session | null): Promise<void> {
  if (session) revoke(session);
  await signOutOfGoogle();
}

/** Ao abrir o app: descarta o que sobrou de uma versão antiga ou de uma troca de conta interrompida. */
export async function recoverSession(): Promise<void> {
  await removeLegacyAccess().catch(() => {});
  try {
    const session = await readSession();
    if (!session || session.account.id === (await getFileAccount())?.id) return;
    await clearSession();
    revoke(session);
  } catch {
    // Sem certeza, nada é apagado: o sync só roda se conta e arquivo coincidirem.
  }
}
