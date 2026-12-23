import type { SyncStatus } from '../types';
import {
  ApiError, createMedication, getMedications, pullItemsPage, pullPage, pushChanges, pushItems, type Connection, type ItemChange, type SyncChange,
} from './api';
import {
  applyItemPushResults, applyPushResults, applyRemoteItemsPage, applyRemotePage, cacheMedications, getFileAccount, getPendingItems,
  getPendingMedications, getPendingRows, getPendingRowsByClientId,
  getSyncState, getUserChangeCount, markMedicationSent, resetSyncLinks, setMeta, syncFields, type PushResult,
} from './localDB';
import type { PendingItem } from './local-items';
import type { StoredReading } from './local-schema';
import { readSession } from './session';

const PUSH_BATCH = 100;
/** Rodadas de merge ou troca de banco em uma execução; além disso, fica para o próximo sync. */
const MAX_ROUNDS = 5;
const MEDICATIONS_INTERVAL_MS = 10 * 60_000;

export interface SyncResult {
  /** 'idle': não há conta, ou a execução foi interrompida por uma troca de conta. */
  status: Exclude<SyncStatus, 'syncing'>;
  /** Explicação em pt-BR quando algo deu errado. */
  message: string | null;
  /** Medições e itens recusados pelo servidor. Cada medição guarda o motivo em sync_error; um item só continua pendente. */
  rejected: number;
  /** Espera pedida pelo servidor antes de tentar de novo. */
  retryAfterMs: number | null;
  lastSync: string | null;
}

let running: Promise<SyncResult> | null = null;
let requestedAgain = false;
let blocked: { url: string; until: number } | null = null;
let paused = false;
let current: AbortController | null = null;
let medicationsCheck: { url: string; at: number } | null = null;

/** O banco do servidor mudou no meio do envio: é preciso baixar e religar tudo antes de continuar. */
class DatabaseChanged extends Error {}

function checkOrder(page: { next: number; hasMore: boolean }, cursor: number): void {
  if (page.next < cursor || (page.hasMore && page.next === cursor)) {
    throw new ApiError('protocol', 'O servidor enviou uma página fora de ordem. Nada foi alterado neste aparelho.');
  }
}

/** Baixa o que mudou desde o último cursor e devolve o banco com que estamos falando. */
async function pull(connection: Connection): Promise<string> {
  let resets = 0;
  while (true) {
    const { databaseId, cursor, itemsCursor } = await getSyncState();
    const page = await pullPage(connection, cursor);
    // Outro banco, ou o mesmo restaurado de um backup mais antigo. A contagem de revisões é uma só para medições e itens.
    if ((databaseId && page.databaseId !== databaseId) || page.latestRevision < Math.max(cursor, itemsCursor)) {
      if (++resets > 2) throw new ApiError('protocol', 'O servidor mudou várias vezes durante a sincronização. Tente de novo.');
      await resetSyncLinks(page.databaseId);
      continue;
    }
    checkOrder(page, cursor);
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
async function sendBatch<Change, Result>(
  changes: Change[], send: (changes: Change[]) => Promise<Result[]>, refuse: (change: Change, error: string) => Result,
): Promise<Result[]> {
  try {
    return await send(changes);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === 'database_changed') throw new DatabaseChanged();
    if (![400, 413, 422].includes(error.status)) throw error;
    if (changes.length === 1) return [refuse(changes[0], error.message)];
    const half = Math.ceil(changes.length / 2);
    return [
      ...await sendBatch(changes.slice(0, half), send, refuse),
      ...await sendBatch(changes.slice(half), send, refuse),
    ];
  }
}

async function push(connection: Connection, databaseId: string): Promise<{ sent: number; rejected: number }> {
  let sent = 0;
  let rejected = 0;
  let retry: string[] = [];
  const restore = new Set<string>();
  const send = async (rows: StoredReading[]) => {
    const results = await sendBatch<SyncChange, PushResult>(
      rows.map(row => toChange(row, restore)), changes => pushChanges(connection, databaseId, changes),
      ({ client_id }, error) => ({ client_id, status: 'invalid', error }));
    const outcome = await applyPushResults(rows, results);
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

/** Baixa lembretes, doses, semanas, pausas e nome. */
async function pullItems(connection: Connection): Promise<string> {
  while (true) {
    const { databaseId, itemsCursor } = await getSyncState();
    const page = await pullItemsPage(connection, itemsCursor);
    if (page.databaseId !== databaseId || page.latestRevision < itemsCursor) {
      // Trocado logo depois de baixar as medições: elas também precisam ser religadas.
      await resetSyncLinks(page.databaseId);
      throw new DatabaseChanged();
    }
    checkOrder(page, itemsCursor);
    await applyRemoteItemsPage(page);
    if (!page.hasMore) return page.databaseId;
  }
}

const toItemChange = ({ kind, key, data }: PendingItem): ItemChange =>
  (data === null ? { op: 'delete', kind, key } : { op: 'upsert', kind, key, data: JSON.parse(data) });

async function syncItems(connection: Connection): Promise<number> {
  let rejected = 0;
  try {
    // Baixar pode criar pendências, como encerrar uma semana repetida: repete até não haver o que enviar.
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const databaseId = await pullItems(connection);
      let accepted = 0;
      let last: PendingItem | null = null;
      rejected = 0;
      while (true) {
        const items: PendingItem[] = await getPendingItems(last, PUSH_BATCH);
        if (!items.length) break;
        const outcome = await applyItemPushResults(items, await sendBatch(
          items.map(toItemChange), changes => pushItems(connection, databaseId, changes),
          ({ kind, key }, error) => ({ kind, key, status: 'invalid' as const, error })));
        accepted += outcome.accepted;
        rejected += outcome.rejected;
        last = items[items.length - 1];
      }
      if (!accepted) break;
    }
  } catch (error) {
    // Servidor ainda sem /api/items: as medições sincronizam e os itens esperam ele ser atualizado.
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  return rejected;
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
      return rejected + await syncItems(connection);
    } catch (error) {
      if (!(error instanceof DatabaseChanged)) throw error;
    }
  }
  throw new ApiError('protocol', 'O servidor mudou várias vezes durante a sincronização. Tente de novo.');
}

const IDLE: SyncResult = { status: 'idle', message: null, rejected: 0, retryAfterMs: null, lastSync: null };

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
    if (paused) return IDLE;
    const lastSync = new Date().toISOString();
    await setMeta('last_sync', lastSync);
    return { status: 'ok', message: null, rejected, retryAfterMs: null, lastSync };
  } catch (error) {
    if (paused) return IDLE;
    if (!(error instanceof ApiError)) {
      return failure('error', 'Não foi possível sincronizar. Seus dados continuam salvos neste aparelho.');
    }
    if (error.retryAfterMs !== null) {
      blocked = { url: connection.url, until: Date.now() + error.retryAfterMs };
      return busy(error.retryAfterMs);
    }
    if (error.kind === 'offline' || error.kind === 'unauthorized') return failure(error.kind, error.message);
    if (error.status === 404) {
      return failure('error', 'Este servidor é antigo e precisa ser atualizado para sincronizar. Seus dados continuam salvos neste aparelho.');
    }
    if (error.status === 429) return failure('error', 'O servidor está ocupado. Tente de novo em alguns minutos.');
    return failure('error', error.message);
  }
}

/**
 * A sessão só vale para o arquivo da mesma conta. Sem isto, uma troca interrompida poderia
 * mandar os dados de uma pessoa para a conta de outra.
 */
async function readConnection(): Promise<Connection | SyncResult> {
  const owner = await getFileAccount();
  if (!owner) return IDLE;
  let session;
  try {
    session = await readSession();
  } catch {
    return failure('unauthorized', 'Não foi possível ler o seu login neste aparelho. Entre de novo.');
  }
  if (session?.account.id !== owner.id) return failure('unauthorized', 'Entre de novo na sua conta.');
  return { url: session.url, token: session.token };
}

/**
 * Sincroniza com o servidor. Só uma execução por vez: uma chamada (ou uma
 * gravação) feita no meio dela provoca mais uma volta antes de terminar.
 */
export function fullSync(): Promise<SyncResult> {
  if (paused) return Promise.resolve(IDLE);
  if (running) {
    requestedAgain = true;
    return running;
  }
  const controller = new AbortController();
  current = controller;
  running = (async () => {
    let connection = await readConnection();
    while (true) {
      if ('status' in connection) return connection;
      if (paused) return IDLE;
      requestedAgain = false;
      const changes = getUserChangeCount();
      const result = await run({ ...connection, signal: controller.signal });
      if (paused) return result;
      const latest = await readConnection();
      const renewed = 'status' in latest || latest.url !== connection.url || latest.token !== connection.token;
      connection = latest;
      // Depois de uma falha, só insiste se a sessão mudou.
      if (!renewed && (result.status !== 'ok' || (!requestedAgain && changes === getUserChangeCount()))) return result;
    }
  })().catch(() => failure('error', 'Não foi possível ler os dados deste aparelho. Eles não foram apagados.')).finally(() => {
    running = null;
  });
  return running;
}

/**
 * Para antes de trocar de conta: interrompe a execução em curso, espera ela terminar e esquece
 * o que sabia do servidor. O que não chegou a ser confirmado sobe na próxima vez, sem duplicar.
 */
export async function stopSync(): Promise<void> {
  paused = true;
  current?.abort();
  await running;
  blocked = null;
  medicationsCheck = null;
  requestedAgain = false;
}

export function resumeSync(): void {
  paused = false;
}
