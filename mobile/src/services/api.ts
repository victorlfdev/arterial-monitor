import type { Account } from '../types';
import type { PushResult, RemoteReading, SyncFields } from './localDB';

export interface Connection {
  url: string;
  token: string | null;
  /** Interrompe as requisições em curso. */
  signal?: AbortSignal;
}

export type ApiErrorKind = 'offline' | 'unauthorized' | 'http' | 'protocol';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly code: string | null;
  readonly databaseId: string | null;
  readonly retryAfterMs: number | null;

  constructor(kind: ApiErrorKind, message: string, details: { status?: number; code?: string; databaseId?: string; retryAfterMs?: number | null; cause?: unknown } = {}) {
    super(message, { cause: details.cause });
    this.name = 'ApiError';
    this.kind = kind;
    this.status = details.status ?? 0;
    this.code = details.code ?? null;
    this.databaseId = details.databaseId ?? null;
    this.retryAfterMs = details.retryAfterMs ?? null;
  }
}

const TIMEOUT_MS = 15_000;

/** Retry-After vem em segundos ou como data HTTP. */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const milliseconds = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : null;
}

type Json = Record<string, unknown>;

async function request(connection: Connection, path: string, body?: unknown): Promise<Json> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, TIMEOUT_MS);
  if (connection.signal?.aborted) abort();
  connection.signal?.addEventListener('abort', abort);
  try {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${connection.url}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(connection.token ? { Authorization: `Bearer ${connection.token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      text = await response.text();
    } catch (cause) {
      throw new ApiError('offline', 'Sem conexão com o servidor. Suas medições estão salvas neste aparelho.', { cause });
    }
    let data: Json | null = null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') data = parsed as Json;
    } catch {
      // Página de login de Wi-Fi, proxy etc.: tratado abaixo.
    }
    if (response.status === 401) {
      throw new ApiError('unauthorized', typeof data?.error === 'string' ? data.error : 'Entre de novo na sua conta.', {
        status: 401, code: typeof data?.code === 'string' ? data.code : undefined,
      });
    }
    if (!response.ok) {
      throw new ApiError('http', typeof data?.error === 'string' ? data.error : `O servidor respondeu com erro ${response.status}.`, {
        status: response.status,
        code: typeof data?.code === 'string' ? data.code : undefined,
        databaseId: typeof data?.database_id === 'string' ? data.database_id : undefined,
        retryAfterMs: parseRetryAfter(response.headers.get('Retry-After')),
      });
    }
    if (!data || data.success === false) throw new ApiError('protocol', 'Resposta inesperada do servidor. Confira o endereço nos Ajustes.');
    return data;
  } finally {
    clearTimeout(timeout);
    connection.signal?.removeEventListener('abort', abort);
  }
}

function invalidResponse(): never {
  throw new ApiError('protocol', 'O servidor enviou dados que o app não reconhece. Nada foi alterado neste aparelho.');
}

function checkRemoteReading(value: unknown): RemoteReading {
  const row = value as RemoteReading | null;
  const valid = row && typeof row === 'object' && Number.isSafeInteger(row.id) && Number.isSafeInteger(row.revision) &&
    typeof row.client_id === 'string' && row.client_id !== '' &&
    Number.isFinite(row.systolic) && Number.isFinite(row.diastolic) &&
    typeof row.created_at === 'string' && typeof row.updated_at === 'string';
  return valid ? row : invalidResponse();
}

/** Troca o ID token do Google por uma sessão deste servidor. */
export async function loginWithGoogle(url: string, idToken: string, deviceName?: string): Promise<{ token: string; account: Account }> {
  const data = await request({ url, token: null }, '/api/auth/google', { id_token: idToken, ...(deviceName ? { device_name: deviceName } : {}) });
  const account = data.account as Account | null;
  if (typeof data.token !== 'string' || !/^[\x21-\x7e]+$/.test(data.token) || !account || typeof account !== 'object' ||
      typeof account.id !== 'string' || !account.id || typeof account.email !== 'string' || !account.email) return invalidResponse();
  return { token: data.token, account: { id: account.id, email: account.email, name: typeof account.name === 'string' ? account.name : null } };
}

/** Encerra só a sessão deste token. */
export async function logout({ url, token }: Connection): Promise<void> {
  await request({ url, token }, '/api/auth/logout', {});
}

/** Confere se há um servidor do app no endereço. Não precisa de conta. */
export async function checkHealth(url: string): Promise<void> {
  const { status } = await request({ url, token: null }, '/health');
  if (typeof status !== 'string') invalidResponse();
}

export interface PullPage {
  databaseId: string;
  latestRevision: number;
  rows: RemoteReading[];
  next: number;
  hasMore: boolean;
}

export async function pullPage(connection: Connection, after: number, limit = 500): Promise<PullPage> {
  const data = await request(connection, `/api/sync?after=${after}&limit=${limit}`);
  if (typeof data.database_id !== 'string' || !data.database_id || !Array.isArray(data.data) ||
      !Number.isSafeInteger(data.latest_revision) || !Number.isSafeInteger(data.next)) return invalidResponse();
  return {
    databaseId: data.database_id,
    latestRevision: data.latest_revision as number,
    rows: data.data.map(checkRemoteReading),
    next: data.next as number,
    hasMore: data.has_more === true,
  };
}

export type SyncChange =
  | { op: 'upsert'; client_id: string; base_revision: number | null; restore?: boolean; reading: SyncFields }
  | { op: 'delete'; client_id: string; base_revision: number | null };

/** Envia até 100 alterações. As respostas vêm na mesma ordem. */
export async function pushChanges(connection: Connection, databaseId: string, changes: SyncChange[]): Promise<PushResult[]> {
  const data = await request(connection, '/api/sync', { database_id: databaseId, changes });
  const results = data.results;
  if (!Array.isArray(results) || results.length !== changes.length) return invalidResponse();
  return results.map((result: PushResult, index) => {
    const change = changes[index];
    if (result?.client_id !== change.client_id) return invalidResponse();
    if (result.status === 'invalid' || (result.status === 'ok' && change.op === 'delete')) return result;
    if (!['ok', 'conflict', 'deleted'].includes(result.status)) return invalidResponse();
    if (checkRemoteReading(result.reading).client_id !== change.client_id) return invalidResponse();
    return result;
  });
}

export async function getMedications(connection: Connection): Promise<string[]> {
  const { data } = await request(connection, '/api/medications');
  if (!Array.isArray(data)) return invalidResponse();
  return data.map((item: { name?: unknown }) => item?.name).filter((name): name is string => typeof name === 'string' && name !== '');
}

export async function createMedication(connection: Connection, name: string): Promise<void> {
  try {
    await request(connection, '/api/medications', { name });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error; // 409: o nome já existe lá.
  }
}
