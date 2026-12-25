import { isRealDay } from '../lib/age';
import type { Account, DeviceSession, Family, FamilyLink, FamilyReminder, FamilySummary } from '../types';
import { ITEM_KINDS, type ItemData, type ItemKind, type ItemPushResult, type RemoteItem } from './local-items';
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

async function request(
  connection: Connection, path: string, body?: unknown, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = body === undefined ? 'GET' : 'POST',
): Promise<Json> {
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
        method,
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
      throw new ApiError('offline', 'Sem conexão com o servidor. Seus dados estão salvos neste aparelho.', { cause });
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
    if (!data || data.success === false) throw new ApiError('protocol', 'Resposta inesperada do servidor. Confira o endereço em Ajustes, Mais opções, Conta.');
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

export interface Page<T> {
  databaseId: string;
  latestRevision: number;
  rows: T[];
  next: number;
  hasMore: boolean;
}

async function requestPage(connection: Connection, route: 'sync' | 'items', after: number, limit: number): Promise<Page<unknown>> {
  const data = await request(connection, `/api/${route}?after=${after}&limit=${limit}`);
  if (typeof data.database_id !== 'string' || !data.database_id || !Array.isArray(data.data) ||
      !Number.isSafeInteger(data.latest_revision) || !Number.isSafeInteger(data.next)) return invalidResponse();
  return {
    databaseId: data.database_id,
    latestRevision: data.latest_revision as number,
    rows: data.data,
    next: data.next as number,
    hasMore: data.has_more === true,
  };
}

export async function pullPage(connection: Connection, after: number, limit = 500): Promise<Page<RemoteReading>> {
  const page = await requestPage(connection, 'sync', after, limit);
  return { ...page, rows: page.rows.map(checkRemoteReading) };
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

const UUID = '[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}';
const DAY = '\\d{4}-\\d{2}-\\d{2}';
const isUpTo = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;
/** Os limites do servidor: acima deles o item nunca subiria. */
const isText = (value: unknown, max: number) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const isInstant = (value: unknown) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
const orNull = (value: unknown, check: (value: unknown) => boolean) => value === null || check(value);
const markKey = new RegExp(`^${UUID}\\|${DAY}$`);
const uuidKey = new RegExp(`^${UUID}$`);
const isBetween = (value: unknown, min: number, max: number) => isUpTo(value, max) && (value as number) >= min;

const ITEM_RULES: Record<ItemKind, { key: RegExp; isData: (data: ItemData) => boolean }> = {
  profile: { key: /^profile$/, isData: data => typeof data.name === 'string' && data.name.length <= 80 },
  reminder: {
    key: uuidKey,
    isData: data => isText(data.name, 100) && isUpTo(data.hour, 23) && isUpTo(data.minute, 59) && typeof data.enabled === 'boolean',
  },
  dose: {
    key: markKey,
    isData: data => isText(data.name, 100) && isInstant(data.taken_at),
  },
  week: { key: uuidKey, isData: data => isRealDay(data.started_on) && orNull(data.ended_on, isRealDay) },
  pause: { key: new RegExp(`^${DAY}$`), isData: () => true },
  about: {
    key: /^about$/,
    isData: data => orNull(data.birth_date, isRealDay) && orNull(data.pregnant, value => typeof value === 'boolean')
      && orNull(data.purpose, value => ['pressure', 'medication', 'appointment'].includes(value as string)),
  },
  sex: { key: /^sex$/, isData: data => ['female', 'male', 'undisclosed'].includes(data.sex as string) },
  plan: {
    key: uuidKey,
    isData: data => orNull(data.dose, value => isText(value, 60)) && isUpTo(data.weekdays, 127) && data.weekdays !== 0
      && orNull(data.since, isRealDay) && orNull(data.ends_on, isRealDay) && typeof data.alarm === 'boolean'
      && orNull(data.stock, value => isUpTo(value, 9999)) && orNull(data.stock_at, isInstant) && (data.stock === null) === (data.stock_at === null)
      && isUpTo(data.units, 20) && data.units !== 0,
  },
  skip: {
    key: markKey,
    isData: data => isText(data.name, 100) && orNull(data.reason, value => isText(value, 200)) && isInstant(data.skipped_at),
  },
  cycle: { key: uuidKey, isData: data => isBetween(data.every_days, 2, 90) && isRealDay(data.start) },
  as_needed: {
    key: uuidKey,
    isData: data => isText(data.name, 100) && orNull(data.dose, value => isText(value, 60)) && orNull(data.min_hours, value => isBetween(value, 1, 72)),
  },
  intake: {
    key: uuidKey,
    isData: data => typeof data.medication_key === 'string' && uuidKey.test(data.medication_key) && isText(data.name, 100)
      && orNull(data.dose, value => isText(value, 60)) && isInstant(data.taken_at),
  },
};

/** O item está completo e dentro dos limites, venha do servidor ou de uma cópia de segurança? */
export function isValidItem(kind: unknown, key: unknown, data: unknown): boolean {
  const rules = (ITEM_KINDS as readonly unknown[]).includes(kind) ? ITEM_RULES[kind as ItemKind] : null;
  return !!rules && typeof key === 'string' && rules.key.test(key) && (!key.includes('|') || isRealDay(key.slice(key.indexOf('|') + 1)))
    && !!data && typeof data === 'object' && rules.isData(data as ItemData);
}

/** Um aviso com nome ou hora errados é pior do que nenhum: o que não for reconhecido não entra. */
function checkRemoteItem(value: unknown): RemoteItem {
  const item = value as (RemoteItem & { deleted?: unknown }) | null;
  const rules = item && ITEM_RULES[item.kind];
  const valid = rules && typeof item.key === 'string' && rules.key.test(item.key) && Number.isSafeInteger(item.revision) &&
    typeof item.updated_at === 'string' && (item.deleted === true || isValidItem(item.kind, item.key, item.data));
  if (!valid) return invalidResponse();
  return { kind: item.kind, key: item.key, data: item.deleted ? null : item.data, updated_at: item.updated_at, revision: item.revision };
}

export async function pullItemsPage(connection: Connection, after: number, limit = 500): Promise<Page<RemoteItem>> {
  const page = await requestPage(connection, 'items', after, limit);
  // Tipos de uma versão mais nova do app não atrapalham os que esta conhece.
  const known = page.rows.filter(row => {
    const kind = (row as { kind?: unknown } | null)?.kind;
    return typeof kind !== 'string' || (ITEM_KINDS as readonly string[]).includes(kind);
  });
  return { ...page, rows: known.map(checkRemoteItem) };
}

export type ItemChange = { op: 'upsert'; kind: ItemKind; key: string; data: ItemData } | { op: 'delete'; kind: ItemKind; key: string };

/** Envia até 100 itens. As respostas vêm na mesma ordem. */
export async function pushItems(connection: Connection, databaseId: string, changes: ItemChange[]): Promise<ItemPushResult[]> {
  const { results } = await request(connection, '/api/items', { database_id: databaseId, changes });
  if (!Array.isArray(results) || results.length !== changes.length) return invalidResponse();
  return results.map((result: { kind: string; key: string; status: string; error?: string; item?: unknown } | null, index): ItemPushResult => {
    const { op, kind, key } = changes[index];
    if (result?.kind !== kind || result.key !== key) return invalidResponse();
    if (result.status === 'invalid') return { kind, key, status: 'invalid', error: result.error };
    if (result.status !== 'ok') return invalidResponse();
    if (op === 'delete') return { kind, key, status: 'ok', item: null };
    const item = checkRemoteItem(result.item);
    if (item.kind !== kind || item.key !== key || !item.data) return invalidResponse();
    return { kind, key, status: 'ok', item };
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

// ---------------------------------------------------------------- Conta, aparelhos e família

/** Apaga a conta e tudo o que o servidor guarda dela. O e-mail confirma que é a conta certa. */
export async function deleteAccount(connection: Connection, email: string): Promise<void> {
  await request(connection, '/api/account', { email }, 'DELETE');
}

const isId = (value: unknown): value is string | number => (typeof value === 'string' && value !== '') || Number.isSafeInteger(value);
const textOrNull = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
const rowsOf = (value: unknown): Json[] => (Array.isArray(value) && value.every(row => row && typeof row === 'object') ? value : invalidResponse());

export async function getSessions(connection: Connection): Promise<DeviceSession[]> {
  const { sessions } = await request(connection, '/api/account/sessions');
  return rowsOf(sessions).map(row => {
    if (!isId(row.id) || typeof row.created_at !== 'string') return invalidResponse();
    return {
      id: String(row.id), deviceName: textOrNull(row.device_name), createdAt: row.created_at, lastUsedAt: textOrNull(row.last_used_at),
      current: row.current === true,
    };
  });
}

export async function endSession(connection: Connection, id: string): Promise<void> {
  await request(connection, `/api/account/sessions/${encodeURIComponent(id)}`, undefined, 'DELETE');
}

function toLink(value: unknown): FamilyLink {
  const row = value as Json | null;
  if (!row || !isId(row.id) || typeof row.email !== 'string' || (row.status !== 'pending' && row.status !== 'accepted')) return invalidResponse();
  return {
    id: String(row.id), email: row.email, name: textOrNull(row.name), status: row.status,
    shareNames: row.share_names === true, shareReadings: row.share_readings === true,
  };
}

export type FamilyShares = Pick<FamilyLink, 'shareNames' | 'shareReadings'>;
const familyPath = (id: string, action = '') => `/api/family/${encodeURIComponent(id)}${action}`;

export async function getFamily(connection: Connection): Promise<Family> {
  const { sharing, following } = await request(connection, '/api/family');
  return { sharing: rowsOf(sharing).map(toLink), following: rowsOf(following).map(toLink) };
}

export async function inviteFamily(connection: Connection, email: string, { shareNames, shareReadings }: FamilyShares): Promise<FamilyLink> {
  return toLink((await request(connection, '/api/family', { email, share_names: shareNames, share_readings: shareReadings })).link);
}

export async function updateFamily(connection: Connection, id: string, { shareNames, shareReadings }: Partial<FamilyShares>): Promise<FamilyLink> {
  return toLink((await request(connection, familyPath(id), { share_names: shareNames, share_readings: shareReadings }, 'PATCH')).link);
}

export async function acceptFamily(connection: Connection, id: string): Promise<FamilyLink> {
  return toLink((await request(connection, familyPath(id, '/accept'), {})).link);
}

export async function removeFamily(connection: Connection, id: string): Promise<void> {
  await request(connection, familyPath(id), undefined, 'DELETE');
}

export async function getFamilySummary(connection: Connection, id: string): Promise<FamilySummary> {
  const data = await request(connection, familyPath(id, '/summary'));
  const person = data.person as Json | null;
  if (!person || typeof person.email !== 'string') return invalidResponse();
  const reading = data.last_reading as Json | null;
  return {
    person: { name: textOrNull(person.name), email: person.email },
    updatedAt: textOrNull(data.updated_at),
    reminders: rowsOf(data.reminders).map((row): FamilyReminder => {
      // Um servidor anterior ao 2.4.0 não manda os dois.
      const { every_days: everyDays = null, cycle_start: cycleStart = null } = row;
      if (typeof row.key !== 'string' || !isUpTo(row.hour, 23) || !isUpTo(row.minute, 59) || !isUpTo(row.weekdays, 127)
        || !orNull(row.since, isRealDay) || !orNull(row.ends_on, isRealDay)
        || !orNull(everyDays, value => isBetween(value, 2, 90)) || !orNull(cycleStart, isRealDay) || (everyDays === null) !== (cycleStart === null)) return invalidResponse();
      return {
        key: row.key, name: textOrNull(row.name), hour: row.hour as number, minute: row.minute as number, weekdays: row.weekdays as number,
        since: row.since as string | null, endsOn: row.ends_on as string | null,
        everyDays: everyDays as number | null, cycleStart: cycleStart as string | null,
      };
    }),
    doses: rowsOf(data.doses).map(row => {
      if (typeof row.reminder_key !== 'string' || !isRealDay(row.day) || (row.status !== 'taken' && row.status !== 'skipped')) return invalidResponse();
      return { reminderKey: row.reminder_key, day: row.day, status: row.status, at: String(row.at) };
    }),
    lastReading: !reading || typeof reading.created_at !== 'string' ? null : {
      createdAt: reading.created_at,
      systolic: Number.isFinite(reading.systolic) ? reading.systolic as number : null,
      diastolic: Number.isFinite(reading.diastolic) ? reading.diastolic as number : null,
    },
  };
}
