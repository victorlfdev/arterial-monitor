import { getServerToken, getServerUrl } from '../constants/server';
import type { SyncStatus } from '../types';
import { ApiError, createMedication, getMedications, pullPage, pushChanges, type Connection, type SyncChange } from './api';
import {
  applyPushResults, applyRemotePage, cacheMedications, getPendingMedications, getPendingRows, getPendingRowsByClientId,
  getSyncState, getUserChangeCount, markMedicationSent, resetSyncLinks, setMeta, syncFields, type PushResult,
} from './localDB';
import type { StoredReading } from './local-schema';

const PUSH_BATCH = 100;
/** Rodadas de merge ou troca de banco em uma execução; além disso, fica para o próximo sync. */
const MAX_ROUNDS = 5;
const MEDICATIONS_INTERVAL_MS = 10 * 60_000;

export interface SyncResult {
  status: Exclude<SyncStatus, 'idle' | 'syncing'>;
  /** Explicação em pt-BR quando o status não é 'ok'. */
  message: string | null;
  /** Medições recusadas pelo servidor; cada uma guarda o motivo em sync_error. */
  rejected: number;
  /** Espera pedida pelo servidor antes de tentar de novo. */
  retryAfterMs: number | null;
  lastSync: string | null;
}

let running: Promise<SyncResult> | null = null;
let requestedAgain = false;
let blocked: { url: string; until: number } | null = null;
let medicationsCheck: { url: string; at: number } | null = null;

/** O banco do servidor mudou no meio do envio: é preciso baixar e religar tudo antes de continuar. */
class DatabaseChanged extends Error {}

/** Baixa o que mudou desde o último cursor e devolve o banco com que estamos falando. */
async function pull(connection: Connection): Promise<string> {
  let resets = 0;
  while (true) {
    const { databaseId, cursor } = await getSyncState();
    const page = await pullPage(connection, cursor);
    // Outro banco, ou o mesmo banco restaurado de um backup mais antigo.
    if ((databaseId && page.databaseId !== databaseId) || page.latestRevision < cursor) {
      if (++resets > 2) throw new ApiError('protocol', 'O servidor mudou várias vezes durante a sincronização. Tente de novo.');
      await resetSyncLinks(page.databaseId);
      continue;
    }
    if (page.next < cursor || (page.hasMore && page.next === cursor)) {
      throw new ApiError('protocol', 'O servidor enviou uma página fora de ordem. Nada foi alterado neste aparelho.');
    }
    await applyRemotePage(page);
    if (!page.hasMore) return page.databaseId;
  }
}

function toChange(row: StoredReading, restore: ReadonlySet<string>): SyncChange {
  const base = { client_id: row.client_id, base_revision: row.base_revision };
  if (row.deleted_at) return { op: 'delete', ...base };
  return { op: 'upsert', ...base, ...(restore.has(row.client_id) ? { restore: true } : {}), reading: syncFields(row) };
}

/** Se o servidor recusar o lote inteiro, divide até isolar o item com problema. */
async function sendBatch(connection: Connection, databaseId: string, changes: SyncChange[]): Promise<PushResult[]> {
  try {
    return await pushChanges(connection, databaseId, changes);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === 'database_changed') throw new DatabaseChanged();
    if (![400, 413, 422].includes(error.status)) throw error;
    if (changes.length === 1) return [{ client_id: changes[0].client_id, status: 'invalid', error: error.message }];
    const half = Math.ceil(changes.length / 2);
    return [
      ...await sendBatch(connection, databaseId, changes.slice(0, half)),
      ...await sendBatch(connection, databaseId, changes.slice(half)),
    ];
  }
}

async function push(connection: Connection, databaseId: string): Promise<{ sent: number; rejected: number }> {
  let sent = 0;
  let rejected = 0;
  let retry: string[] = [];
  const restore = new Set<string>();
  const send = async (rows: StoredReading[]) => {
    const outcome = await applyPushResults(rows, await sendBatch(connection, databaseId, rows.map(row => toChange(row, restore))));
    sent += rows.length;
    rejected += outcome.rejected;
    outcome.restore.forEach(id => restore.add(id));
    return outcome.retry;
  };

  let afterId = 0;
  while (true) {
    const rows = await getPendingRows(afterId, PUSH_BATCH);
    if (!rows.length) break;
    retry.push(...await send(rows));
    afterId = rows[rows.length - 1].id;
  }
  // Conflitos já mesclados e edições de itens excluídos no servidor.
  for (let round = 0; retry.length && round < MAX_ROUNDS; round++) {
    const again: string[] = [];
    for (let start = 0; start < retry.length; start += PUSH_BATCH) {
      const rows = await getPendingRowsByClientId(retry.slice(start, start + PUSH_BATCH));
      if (rows.length) again.push(...await send(rows));
    }
    retry = again;
  }
  return { sent, rejected };
}

/** A lista de remédios é só uma ajuda ao digitar: uma falha aqui não invalida o sync. */
async function syncMedications(connection: Connection): Promise<void> {
  try {
    const pending = await getPendingMedications();
    const recent = medicationsCheck?.url === connection.url && Date.now() - medicationsCheck.at < MEDICATIONS_INTERVAL_MS;
    if (recent && !pending.length) return;
    for (const name of pending) {
      await createMedication(connection, name);
      await markMedicationSent(name);
    }
    await cacheMedications(await getMedications(connection));
    medicationsCheck = { url: connection.url, at: Date.now() };
  } catch {
    // O cache local continua valendo; tenta de novo no próximo sync.
  }
}

/** Pull antes do push: o app precisa saber com qual banco fala e ligar as linhas antigas sem duplicar. */
async function syncOnce(connection: Connection): Promise<number> {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const databaseId = await pull(connection);
    try {
      const { sent, rejected } = await push(connection, databaseId);
      // Avança o cursor sobre as revisões que acabamos de criar.
      if (sent) await pull(connection);
      return rejected;
    } catch (error) {
      if (!(error instanceof DatabaseChanged)) throw error;
    }
  }
  throw new ApiError('protocol', 'O servidor mudou várias vezes durante a sincronização. Tente de novo.');
}

function failure(status: 'offline' | 'unauthorized' | 'error', message: string, retryAfterMs: number | null = null): SyncResult {
  return { status, message, rejected: 0, retryAfterMs, lastSync: null };
}

function busy(waitMs: number): SyncResult {
  const seconds = Math.ceil(waitMs / 1000);
  const wait = seconds < 60 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`;
  return failure('error', `O servidor está ocupado. Nova tentativa em ${wait}.`, waitMs);
}

async function run(connection: Connection): Promise<SyncResult> {
  try {
    if (blocked?.url === connection.url && blocked.until > Date.now()) return busy(blocked.until - Date.now());
    const rejected = await syncOnce(connection);
    await syncMedications(connection);
    const lastSync = new Date().toISOString();
    await setMeta('last_sync', lastSync);
    return { status: 'ok', message: null, rejected, retryAfterMs: null, lastSync };
  } catch (error) {
    if (!(error instanceof ApiError)) {
      return failure('error', 'Não foi possível sincronizar. Suas medições continuam salvas neste aparelho.');
    }
    if (error.retryAfterMs !== null) {
      blocked = { url: connection.url, until: Date.now() + error.retryAfterMs };
      return busy(error.retryAfterMs);
    }
    if (error.kind === 'offline' || error.kind === 'unauthorized') return failure(error.kind, error.message);
    if (error.status === 404) {
      return failure('error', 'Este servidor é antigo e precisa ser atualizado para sincronizar. Suas medições continuam salvas neste aparelho.');
    }
    if (error.status === 429) return failure('error', 'O servidor está ocupado. Tente de novo em alguns minutos.');
    return failure('error', error.message);
  }
}

async function readConnection(): Promise<Connection> {
  return { url: await getServerUrl(), token: await getServerToken() };
}

/**
 * Sincroniza com o servidor. Só uma execução por vez: uma chamada (ou uma
 * gravação) feita no meio dela provoca mais uma volta antes de terminar.
 */
export function fullSync(): Promise<SyncResult> {
  if (running) {
    requestedAgain = true;
    return running;
  }
  running = (async () => {
    let connection = await readConnection();
    while (true) {
      requestedAgain = false;
      const changes = getUserChangeCount();
      const result = await run(connection);
      const latest = await readConnection();
      const reconfigured = latest.url !== connection.url || latest.token !== connection.token;
      connection = latest;
      // Depois de uma falha, só insiste se o endereço ou o token mudou.
      if (!reconfigured && (result.status !== 'ok' || (!requestedAgain && changes === getUserChangeCount()))) return result;
    }
  })().catch(() => failure('error', 'Não foi possível ler o endereço do servidor. Confira nos Ajustes.')).finally(() => {
    running = null;
  });
  return running;
}
