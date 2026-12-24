import { UserError, toUserError } from '../lib/errors';
import type { Account } from '../types';
import { ApiError, type Connection } from './api';
import { getDataVersion } from './data-gate';
import { getFileAccount } from './localDB';
import { readSession, type Session } from './session';

const SIGN_IN_AGAIN = 'Entre de novo na sua conta para continuar.';

/** A sessão, só se for da conta dona dos dados na tela. Lança uma explicação se não houver. */
export async function requireSession(): Promise<Session> {
  const owner = await getFileAccount();
  if (!owner) throw new UserError('Entre na sua conta para usar isto.');
  const session = await readSession().catch(() => null);
  if (session?.account.id !== owner.id) throw new UserError(SIGN_IN_AGAIN);
  return session;
}

/** Erros do servidor em palavras. Os que ele já explica em português passam como estão. */
export function explainServerError(error: unknown, message: string): UserError {
  if (!(error instanceof ApiError)) return toUserError(error, message);
  if (error.kind === 'offline') return new UserError('Sem conexão com o servidor. Confira a internet e tente de novo.', { cause: error });
  if (error.kind === 'unauthorized') return new UserError(SIGN_IN_AGAIN, { cause: error });
  if (error.status === 404 && /^(Endereço não encontrado|Not found|O servidor respondeu)/.test(error.message)) {
    return new UserError('Este servidor é antigo e ainda não faz isto. Peça a quem cuida dele para atualizar.', { cause: error });
  }
  if (error.status === 429) return new UserError('O servidor está ocupado. Tente de novo em alguns minutos.', { cause: error });
  return new UserError(error.message, { cause: error });
}

/** Um pedido à conta em uso, feito por uma tela. Não segura a troca de conta: se ela acontecer no meio, a resposta não vale mais. */
export async function withServer<T>(message: string, task: (connection: Connection, account: Account) => Promise<T>): Promise<T> {
  const version = getDataVersion();
  try {
    const { url, token, account } = await requireSession();
    const result = await task({ url, token }, account);
    if (version !== getDataVersion()) throw new UserError('A conta mudou no meio do caminho. Tente de novo.');
    return result;
  } catch (error) {
    throw explainServerError(error, message);
  }
}
