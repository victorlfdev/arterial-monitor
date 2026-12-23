import * as SQLite from 'expo-sqlite';
import { doseDay, parseInstant, toIsoInstant } from '../lib/dates';
import { UserError } from '../lib/errors';
import type { Account, DoseToday, MeasurementWeek, MedicationReminder, Reading, ReadingInput, ReminderInput } from '../types';
import { activeAccount, readRegistry, writeRegistry, type Registry } from './account-files';
import { createClientId } from './client-id';
import {
  applyItemResults, applyRemoteItems, countPendingItems, markItemDeleted, readPendingItems, settleDuplicates, unlinkItems,
  type ItemPushResult, type PendingItem, type RemoteItem,
} from './local-items';
import { migrateLocalDatabase, writeRows, type LocalDatabase, type StoredReading } from './local-schema';

interface OpenFile {
  db: LocalDatabase;
  file: string;
  /** Dona do arquivo; null para o visitante. */
  account: Account | null;
}

let opening: Promise<OpenFile> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let userChanges = 0;
let readingsVersion = 0;
let itemsVersion = 0;

async function openFile(file: string): Promise<LocalDatabase> {
  const database = await SQLite.openDatabaseAsync(file);
  try {
    await migrateLocalDatabase(database);
    return database;
  } catch (error) {
    await database.closeAsync().catch(() => {});
    throw error;
  }
}

function open(): Promise<OpenFile> {
  opening ??= (async () => {
    const registry = await readRegistry();
    const db = await openFile(registry.active);
    try {
      return { db, file: registry.active, account: await confirmOwner(db, registry) };
    } catch (error) {
      await db.closeAsync().catch(() => {});
      throw error;
    }
  })().catch(error => {
    opening = null; // A próxima chamada tenta de novo.
    throw error;
  });
  return opening;
}

/**
 * Executa uma operação por vez. A conexão é única: sem fila, um comando avulso
 * cairia dentro da transação de outro e seria desfeito junto com ela.
 */
function withDatabase<T>(task: (db: LocalDatabase) => Promise<T>): Promise<T> {
  const result = queue.then(async () => task((await open()).db));
  queue = result.catch(() => {});
  return result;
}

async function inTransaction<T>(db: LocalDatabase, task: () => Promise<T>): Promise<T> {
  await db.execAsync('BEGIN IMMEDIATE');
  try {
    const result = await task();
    await db.execAsync('COMMIT');
    return result;
  } catch (error) {
    await db.execAsync('ROLLBACK').catch(() => {});
    throw error;
  }
}

function transaction<T>(task: (db: LocalDatabase) => Promise<T>): Promise<T> {
  return withDatabase(db => inTransaction(db, () => task(db)));
}

/** Conta as gravações feitas pela pessoa; o sync usa para saber se precisa rodar de novo. */
export function getUserChangeCount(): number {
  return userChanges;
}

/** Muda sempre que alguma medição é gravada, pela pessoa, pelo sync ou por importação. */
export function getReadingsVersion(): number {
  return readingsVersion;
}

/** Como getReadingsVersion, para lembretes, doses, semanas, pausas e nome. */
export function getItemsVersion(): number {
  return itemsVersion;
}

/** Gravação de um item feita pela pessoa. */
async function changeItems<T>(task: (db: LocalDatabase) => Promise<T>): Promise<T> {
  const result = await transaction(task);
  userChanges++;
  itemsVersion++;
  return result;
}

// ---------------------------------------------------------------- Medições

const READING_COLUMNS =
  'id, client_id, server_id, systolic, diastolic, heart_rate, medication_used, medication_name, symptoms, notes, arm, created_at, updated_at, synced_at, sync_error';

export function getAllReadings(): Promise<Reading[]> {
  return withDatabase(db => db.getAllAsync<Reading>(
    `SELECT ${READING_COLUMNS} FROM readings WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC`));
}

export function getReading(id: number): Promise<Reading | null> {
  return withDatabase(async db => (await db.getAllAsync<Reading>(
    `SELECT ${READING_COLUMNS} FROM readings WHERE id = ? AND deleted_at IS NULL`, [id]))[0] ?? null);
}

/**
 * Medições e itens que faltam no servidor. Sem base_revision, a medição foi enviada no máximo a
 * um servidor antigo: ainda falta neste.
 */
export function getPendingCount(): Promise<number> {
  return withDatabase(async db => (await db.getAllAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM readings WHERE synced_at IS NULL OR base_revision IS NULL'))[0].count + await countPendingItems(db));
}

const MAX_TEXT_LENGTH = 2000;

function integerBetween(value: unknown, min: number, max: number): boolean {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

export function validateReading(data: ReadingInput): void {
  if (!integerBetween(data.systolic, 20, 500)) {
    throw new UserError('Pressão sistólica inválida. Use um número inteiro entre 20 e 500 mmHg.');
  }
  if (!integerBetween(data.diastolic, 10, 300)) {
    throw new UserError('Pressão diastólica inválida. Use um número inteiro entre 10 e 300 mmHg.');
  }
  if (data.systolic <= data.diastolic) throw new UserError('A pressão sistólica deve ser maior que a diastólica.');
  if (data.heart_rate != null && !integerBetween(data.heart_rate, 20, 300)) {
    throw new UserError('Frequência cardíaca inválida. Use um número inteiro entre 20 e 300 bpm.');
  }
  // Limite do servidor: um texto maior seria recusado no envio.
  for (const text of [data.symptoms, data.notes, data.medication_name]) {
    if (text && text.length > MAX_TEXT_LENGTH) throw new UserError(`Escreva no máximo ${MAX_TEXT_LENGTH} caracteres em cada campo.`);
  }
}

function measuredAt(value: string): string {
  const time = parseInstant(value);
  if (!Number.isFinite(time)) throw new UserError('Data ou hora da medição inválida.');
  if (time > Date.now() + 5 * 60_000) throw new UserError('A data da medição não pode estar no futuro.');
  return new Date(time).toISOString();
}

/** Cria (sem id) ou edita uma medição. Na edição, campos ausentes são preservados. */
export async function saveReading(input: Partial<ReadingInput> & { id?: number; client_id?: string }): Promise<Reading> {
  const id = await transaction(async db => {
    const existing = input.id == null ? undefined
      : (await db.getAllAsync<StoredReading>('SELECT * FROM readings WHERE id = ? AND deleted_at IS NULL', [input.id]))[0];
    if (input.id != null && !existing) throw new UserError('Medição não encontrada.');
    const given = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as typeof input;
    const data = { ...existing, ...given } as ReadingInput;
    validateReading(data);
    // Sempre cresce, mesmo se o relógio voltar: é o que mostra ao sync que houve edição.
    const now = new Date(Math.max(Date.now(), existing ? parseInstant(existing.updated_at) + 1 || 0 : 0)).toISOString();
    const createdAt = !data.created_at ? now
      : data.created_at === existing?.created_at ? existing.created_at : measuredAt(data.created_at);
    const values = [
      data.systolic, data.diastolic, data.heart_rate ?? null,
      data.medication_used == null ? null : data.medication_used ? 1 : 0,
      data.medication_name || null, data.symptoms || null, data.notes || null, data.arm || null, createdAt, now,
    ];
    if (existing) {
      await db.runAsync(
        `UPDATE readings SET systolic = ?, diastolic = ?, heart_rate = ?, medication_used = ?, medication_name = ?,
           symptoms = ?, notes = ?, arm = ?, created_at = ?, updated_at = ?, synced_at = NULL, sync_error = NULL WHERE id = ?`,
        [...values, existing.id]);
      return existing.id;
    }
    const result = await db.runAsync(
      `INSERT INTO readings (systolic, diastolic, heart_rate, medication_used, medication_name, symptoms, notes, arm,
         created_at, updated_at, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, input.client_id ?? createClientId()]);
    return result.lastInsertRowId;
  });
  userChanges++;
  readingsVersion++;
  return (await getReading(id))!;
}

/** Marca para exclusão; a linha só some depois que o servidor confirmar. */
export async function deleteReading(id: number): Promise<void> {
  await transaction(async db => {
    const [existing] = await db.getAllAsync<StoredReading>('SELECT * FROM readings WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) return;
    const now = new Date(Math.max(Date.now(), parseInstant(existing.updated_at) + 1 || 0)).toISOString();
    await db.runAsync(
      'UPDATE readings SET deleted_at = ?, updated_at = ?, synced_at = NULL, sync_error = NULL WHERE id = ?', [now, now, id]);
  });
  userChanges++;
  readingsVersion++;
}

// ---------------------------------------------------------------- Metadados

export type MetaKey = 'database_id' | 'cursor' | 'linking' | 'items_cursor' | 'last_sync' | 'profile_name' | 'health_connected' | 'account';

async function readMeta(db: LocalDatabase, key: MetaKey): Promise<string | null> {
  return (await db.getAllAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]))[0]?.value ?? null;
}

async function writeMeta(db: LocalDatabase, key: MetaKey, value: string | null): Promise<void> {
  if (value === null) await db.runAsync('DELETE FROM meta WHERE key = ?', [key]);
  else await db.runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}

export function getMeta(key: MetaKey): Promise<string | null> {
  return withDatabase(db => readMeta(db, key));
}

export function setMeta(key: MetaKey, value: string | null): Promise<void> {
  return withDatabase(db => writeMeta(db, key, value));
}

// ---------------------------------------------------------------- Arquivos por conta

/** Desfaz os vínculos com um banco do servidor sem tocar nos dados; o próximo pull casa por client_id e por key. */
async function unlink(db: LocalDatabase): Promise<void> {
  await db.runAsync('UPDATE readings SET server_id = NULL, base_json = CASE WHEN base_revision IS NULL THEN base_json END, base_revision = NULL, sync_error = NULL');
  await writeMeta(db, 'cursor', '0');
  await writeMeta(db, 'linking', '1');
  await unlinkItems(db);
  await writeMeta(db, 'items_cursor', '0');
}

async function readOwner(db: LocalDatabase): Promise<Account | null> {
  const saved = await readMeta(db, 'account');
  return saved ? JSON.parse(saved) as Account : null;
}

/** Anota no próprio arquivo de quem ele é. Na primeira vez, esquece o servidor de antes das contas. */
async function writeOwner(db: LocalDatabase, account: Account): Promise<void> {
  await inTransaction(db, async () => {
    if (!await readOwner(db)) {
      if (await readMeta(db, 'database_id')) {
        await db.runAsync('DELETE FROM readings WHERE deleted_at IS NOT NULL');
        await unlink(db);
        await writeMeta(db, 'database_id', null);
      }
      await writeMeta(db, 'last_sync', null);
      // Exclusões feitas sem conta não dizem respeito ao que a conta já tinha.
      await db.runAsync('DELETE FROM item_base');
    }
    await writeMeta(db, 'account', JSON.stringify(account));
  });
}

/** O registro e o arquivo precisam dizer a mesma coisa. */
async function confirmOwner(db: LocalDatabase, registry: Registry): Promise<Account | null> {
  const registered = activeAccount(registry);
  const owner = await readOwner(db);
  if (!owner) {
    // Também completa uma troca interrompida logo depois de gravar o registro.
    if (registered) await writeOwner(db, registered);
    return registered;
  }
  if (registered?.id === owner.id) return registered;
  // O registro se perdeu: sem isto, os dados desta conta passariam por dados de visitante.
  if (registered || registry.accounts[owner.id]) throw new Error('O arquivo local é de outra conta.');
  await writeRegistry({
    active: registry.active, guest: `bp-monitor-${createClientId()}.db`,
    accounts: { ...registry.accounts, [owner.id]: { file: registry.active, email: owner.email, name: owner.name } },
  });
  return owner;
}

/** Conta dona do arquivo em uso; null para o visitante. */
export function getFileAccount(): Promise<Account | null> {
  const result = queue.then(async () => (await open()).account);
  queue = result.catch(() => {});
  return result;
}

/**
 * Passa a usar o arquivo ativo de `next`. `commit` grava a troca e só é chamado depois que o
 * arquivo abriu; se algo falhar, o atual continua em uso.
 */
export function activateFile(next: Registry, commit: () => Promise<void>): Promise<void> {
  const result = queue.then(async () => {
    const account = activeAccount(next);
    // Se o atual nem abre, ainda deve ser possível sair dele.
    const previous = await opening?.catch(() => null);
    const same = previous?.file === next.active;
    const db = same ? previous.db : await openFile(next.active);
    try {
      const owner = await readOwner(db);
      if (owner && owner.id !== account?.id) throw new Error('O arquivo local é de outra conta.');
      await commit();
    } catch (error) {
      if (!same) await db.closeAsync().catch(() => {});
      throw error;
    }
    opening = Promise.resolve({ db, file: next.active, account });
    userChanges++;
    readingsVersion++;
    itemsVersion++;
    if (!same) await previous?.db.closeAsync().catch(() => {});
    if (!account) return;
    try {
      await writeOwner(db, account);
    } catch {
      opening = null; // Reabrir tenta anotar de novo.
      await db.closeAsync().catch(() => {});
    }
  });
  queue = result.catch(() => {});
  return result;
}

export interface FileSummary {
  readings: number;
  /** Lembretes, doses, semanas, pausas, nome ou remédios digitados pela pessoa. */
  other: boolean;
}

/** O que há em um arquivo, sem passar a usá-lo. */
export function summarizeFile(file: string): Promise<FileSummary> {
  const result = queue.then(async () => {
    const current = await open();
    const db = current.file === file ? current.db : await openFile(file);
    try {
      const [row] = await db.getAllAsync<{ readings: number; other: number }>(`SELECT
        (SELECT COUNT(*) FROM readings WHERE deleted_at IS NULL) AS readings,
        EXISTS (SELECT 1 FROM medication_reminders) OR EXISTS (SELECT 1 FROM medication_doses)
          OR EXISTS (SELECT 1 FROM measurement_weeks) OR EXISTS (SELECT 1 FROM streak_pauses)
          OR EXISTS (SELECT 1 FROM medications_cache WHERE pending = 1)
          OR EXISTS (SELECT 1 FROM meta WHERE key = 'profile_name' AND value <> '') AS other`);
      return { readings: row.readings, other: !!row.other };
    } finally {
      if (db !== current.db) await db.closeAsync().catch(() => {});
    }
  });
  queue = result.catch(() => {});
  return result;
}

// ---------------------------------------------------------------- Sincronização

const SYNC_FIELDS = [
  'systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name', 'symptoms', 'notes', 'arm', 'created_at',
] as const;
export type SyncFields = Pick<Reading, (typeof SYNC_FIELDS)[number]>;

/** Linha como o servidor devolve (contrato, seção 2). */
export interface RemoteReading extends SyncFields {
  id: number;
  client_id: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export function syncFields(row: SyncFields): SyncFields {
  return {
    systolic: row.systolic,
    diastolic: row.diastolic,
    heart_rate: row.heart_rate ?? null,
    medication_used: row.medication_used == null ? null : row.medication_used ? 1 : 0,
    medication_name: row.medication_name || null,
    symptoms: row.symptoms || null,
    notes: row.notes || null,
    arm: row.arm || null,
    created_at: toIsoInstant(row.created_at),
  };
}

function sameFields(a: SyncFields, b: SyncFields): boolean {
  return SYNC_FIELDS.every(field => a[field] === b[field]);
}

type Row = Omit<StoredReading, 'id'> & { id: number | null };
type Outcome = { write: Row } | { remove: number } | null;

/** A linha local passa a ser exatamente a do servidor. */
function adopt(id: number | null, remote: RemoteReading, now: string): Row {
  const fields = syncFields(remote);
  return {
    id, ...fields, client_id: remote.client_id, server_id: remote.id,
    updated_at: toIsoInstant(remote.updated_at), synced_at: now, sync_error: null, deleted_at: null,
    base_json: JSON.stringify(fields), base_revision: remote.revision,
  };
}

/** Merge de três vias: o que mudou aqui vence; o resto vem do servidor. */
function mergeFields(local: SyncFields, base: SyncFields | null, remote: SyncFields): SyncFields {
  if (!base) return local;
  const merged = Object.fromEntries(
    SYNC_FIELDS.map(field => [field, local[field] !== base[field] ? local[field] : remote[field]])) as unknown as SyncFields;
  // Juntar metades de duas edições não pode criar um par impossível.
  return merged.systolic > merged.diastolic ? merged : { ...merged, systolic: local.systolic, diastolic: local.diastolic };
}

/** Importada do app de saúde e ainda igual ao que veio de lá. */
function isUntouchedImport(local: StoredReading): boolean {
  return !local.deleted_at && local.base_revision === null && !!local.base_json
    && sameFields(syncFields(local), JSON.parse(local.base_json) as SyncFields);
}

function reconcile(local: StoredReading | undefined, remote: RemoteReading, now: string): Outcome {
  if (!local) return remote.deleted_at ? null : { write: adopt(null, remote, now) };

  const localFields = syncFields(local);
  const remoteFields = syncFields(remote);
  let pending = !local.synced_at;
  if (!pending && local.base_revision === null) {
    // Sem vínculo (primeiro sync ou servidor restaurado): só a versão mais nova prevalece.
    const remoteTime = Math.max(parseInstant(remote.updated_at) || 0, parseInstant(remote.deleted_at) || 0);
    pending = parseInstant(local.updated_at) > remoteTime && (!!remote.deleted_at || !sameFields(localFields, remoteFields));
  }
  if (!pending) return remote.deleted_at ? { remove: local.id } : { write: adopt(local.id, remote, now) };

  const link = { client_id: remote.client_id, server_id: remote.id, base_revision: remote.revision, synced_at: null, sync_error: null };
  if (remote.deleted_at) {
    // Importada e nunca editada aqui: não há mudança da pessoa para prevalecer.
    if (isUntouchedImport(local)) return { remove: local.id };
    // Excluída lá e editada aqui: a edição prevalece e será reenviada com restore.
    return local.deleted_at ? { remove: local.id } : { write: { ...local, ...link, base_json: null } };
  }
  if (local.deleted_at) return { write: { ...local, ...link, base_json: JSON.stringify(remoteFields) } };
  const base = local.base_json ? (JSON.parse(local.base_json) as SyncFields) : null;
  const merged = mergeFields(localFields, base, remoteFields);
  if (sameFields(merged, remoteFields)) return { write: adopt(local.id, remote, now) };
  return { write: { ...local, ...merged, ...link, base_json: JSON.stringify(remoteFields) } };
}

async function applyOutcomes(db: LocalDatabase, outcomes: Outcome[]): Promise<void> {
  if (outcomes.some(Boolean)) readingsVersion++;
  const removed = outcomes.flatMap(outcome => (outcome && 'remove' in outcome ? [outcome.remove] : []));
  if (removed.length) await db.runAsync('DELETE FROM readings WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(removed)]);
  await writeRows(db, outcomes.flatMap(outcome => (outcome && 'write' in outcome ? [outcome.write] : [])));
}

function rowsByClientId(db: LocalDatabase, clientIds: string[]): Promise<StoredReading[]> {
  return db.getAllAsync<StoredReading>(
    'SELECT * FROM readings WHERE client_id IN (SELECT value FROM json_each(?))', [JSON.stringify(clientIds)]);
}

export function getSyncState(): Promise<{ databaseId: string | null; cursor: number; itemsCursor: number }> {
  return withDatabase(async db => ({
    databaseId: await readMeta(db, 'database_id'),
    cursor: Number(await readMeta(db, 'cursor')) || 0,
    itemsCursor: Number(await readMeta(db, 'items_cursor')) || 0,
  }));
}

/** O servidor não é mais o mesmo: outro banco, ou este restaurado de um backup. */
export function resetSyncLinks(databaseId: string): Promise<void> {
  readingsVersion++;
  return transaction(async db => {
    if ((await readMeta(db, 'database_id')) !== databaseId) {
      // Exclusões pendentes eram do outro banco e não podem ser enviadas a este.
      await db.runAsync('DELETE FROM readings WHERE deleted_at IS NOT NULL');
    }
    await unlink(db);
    await writeMeta(db, 'database_id', databaseId);
  });
}

/** Aplica uma página do pull e avança o cursor na mesma transação. Devolve quantas linhas mudaram. */
export function applyRemotePage(page: { databaseId: string; rows: RemoteReading[]; next: number; hasMore: boolean }): Promise<number> {
  return transaction(async db => {
    const now = new Date().toISOString();
    const linking = (await readMeta(db, 'linking')) !== null;
    const byClient = new Map((await rowsByClientId(db, page.rows.map(row => row.client_id))).map(row => [row.client_id, row]));
    const byServer = new Map<number, StoredReading>();
    if (linking) {
      // Linhas de versões antigas do app, que só conheciam o ID numérico.
      const legacy = await db.getAllAsync<StoredReading>(
        'SELECT * FROM readings WHERE base_revision IS NULL AND server_id IN (SELECT value FROM json_each(?))',
        [JSON.stringify(page.rows.map(row => row.id))]);
      for (const row of legacy) if (!byClient.has(row.client_id)) byServer.set(row.server_id!, row);
    }
    const outcomes = page.rows.map(remote => {
      let local = byClient.get(remote.client_id);
      if (!local) {
        // O ID numérico sozinho não prova nada: a hora da medição também precisa coincidir.
        const candidate = byServer.get(remote.id);
        if (candidate && parseInstant(candidate.created_at) === parseInstant(remote.created_at)) local = candidate;
      }
      if (local?.base_revision != null && remote.revision <= local.base_revision) return null;
      return reconcile(local, remote, now);
    });
    await applyOutcomes(db, outcomes);
    if (linking && !page.hasMore) {
      readingsVersion++;
      // O servidor já mostrou tudo. O que ele não conhece volta para a fila de envio.
      await db.runAsync('UPDATE readings SET server_id = NULL, synced_at = NULL WHERE base_revision IS NULL');
      await writeMeta(db, 'linking', null);
    }
    await writeMeta(db, 'database_id', page.databaseId);
    await writeMeta(db, 'cursor', String(page.next));
    return outcomes.filter(Boolean).length;
  });
}

export function getPendingRows(afterId: number, limit: number): Promise<StoredReading[]> {
  return withDatabase(db => db.getAllAsync<StoredReading>(
    'SELECT * FROM readings WHERE synced_at IS NULL AND id > ? ORDER BY id LIMIT ?', [afterId, limit]));
}

export function getPendingRowsByClientId(clientIds: string[]): Promise<StoredReading[]> {
  return withDatabase(async db => (await rowsByClientId(db, clientIds)).filter(row => !row.synced_at));
}

export type PushResult = { client_id: string; error?: string } & (
  | { status: 'ok' | 'invalid'; reading?: RemoteReading | null }
  | { status: 'conflict' | 'deleted'; reading: RemoteReading }
);

/** Aplica as respostas de um lote. Devolve os itens que precisam de novo envio. */
export function applyPushResults(sent: StoredReading[], results: PushResult[]): Promise<{ retry: string[]; restore: string[]; rejected: number }> {
  return transaction(async db => {
    const now = new Date().toISOString();
    const current = new Map((await rowsByClientId(db, sent.map(row => row.client_id))).map(row => [row.client_id, row]));
    const retry: string[] = [];
    const restore: string[] = [];
    let rejected = 0;
    const outcomes = sent.map((snapshot, index): Outcome => {
      const result = results[index];
      const local = current.get(snapshot.client_id);
      if (!local) return null;
      const untouched = local.updated_at === snapshot.updated_at;
      if (result.status === 'invalid') {
        rejected++;
        // Se já foi corrigida durante o envio, a recusa era da versão anterior.
        return untouched ? { write: { ...local, sync_error: result.error || 'O servidor recusou esta medição.' } } : null;
      }
      if (snapshot.deleted_at) return { remove: local.id };
      const remote = result.reading!;
      if (result.status === 'ok') {
        if (untouched) return { write: adopt(local.id, remote, now) };
        // Editada ou excluída durante o envio: guarda o vínculo, mas continua pendente.
        return {
          write: {
            ...local, server_id: remote.id, base_revision: remote.revision, base_json: JSON.stringify(syncFields(remote)),
            synced_at: null, sync_error: null,
          },
        };
      }
      const outcome = reconcile(local, result.status === 'deleted' ? { ...remote, deleted_at: remote.deleted_at ?? now } : remote, now);
      if (outcome && 'write' in outcome && !outcome.write.synced_at) {
        retry.push(remote.client_id);
        if (result.status === 'deleted') restore.push(remote.client_id);
      }
      return outcome;
    });
    await applyOutcomes(db, outcomes);
    return { retry, restore, rejected };
  });
}

/** Aplica uma página de itens e avança o cursor deles na mesma transação. */
export async function applyRemoteItemsPage(page: { rows: RemoteItem[]; next: number; hasMore: boolean }): Promise<void> {
  const changed = await transaction(async db => {
    const applied = await applyRemoteItems(db, page.rows);
    const settled = !page.hasMore && await settleDuplicates(db);
    await writeMeta(db, 'items_cursor', String(page.next));
    return applied || settled;
  });
  if (changed) itemsVersion++;
}

export function getPendingItems(after: PendingItem | null, limit: number): Promise<PendingItem[]> {
  return withDatabase(db => readPendingItems(db, after, limit));
}

export function applyItemPushResults(sent: PendingItem[], results: ItemPushResult[]): Promise<{ accepted: number; rejected: number }> {
  return transaction(db => applyItemResults(db, sent, results));
}

// ---------------------------------------------------------------- Medicamentos

const DEFAULT_MEDICATIONS = ['Losartana', 'Enalapril', 'Atenolol', 'Hidroclorotiazida', 'Amlodipina', 'Outro'];

/** Nomes conhecidos, em ordem alfabética, com "Outro" no fim. Funciona sem rede. */
export async function getMedicationNames(): Promise<string[]> {
  const cached = await withDatabase(db => db.getAllAsync<{ name: string }>('SELECT name FROM medications_cache'));
  const names = new Map<string, string>();
  for (const name of [...DEFAULT_MEDICATIONS, ...cached.map(row => row.name)]) names.set(name.toLocaleLowerCase('pt-BR'), name);
  const isOther = (name: string) => Number(name.toLocaleLowerCase('pt-BR') === 'outro');
  return [...names.values()].sort((a, b) => isOther(a) - isOther(b) || a.localeCompare(b, 'pt-BR'));
}

function cleanName(value: string, what: string): string {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw new UserError(`Digite o nome ${what}.`);
  if (name.length > 100) throw new UserError(`O nome ${what} é muito longo.`);
  return name;
}

export async function addMedicationName(value: string): Promise<void> {
  const name = cleanName(value, 'do remédio');
  await withDatabase(db => db.runAsync('INSERT INTO medications_cache (name, pending) VALUES (?, 1) ON CONFLICT(name) DO NOTHING', [name]));
  userChanges++;
}

export function getPendingMedications(): Promise<string[]> {
  return withDatabase(async db =>
    (await db.getAllAsync<{ name: string }>('SELECT name FROM medications_cache WHERE pending = 1')).map(row => row.name));
}

export function markMedicationSent(name: string): Promise<unknown> {
  return withDatabase(db => db.runAsync('UPDATE medications_cache SET pending = 0 WHERE name = ?', [name]));
}

/** Troca o cache pela lista do servidor, mantendo os nomes que ainda não foram enviados. */
export function cacheMedications(names: string[]): Promise<void> {
  return transaction(async db => {
    await db.runAsync('DELETE FROM medications_cache WHERE pending = 0');
    await db.runAsync(
      'INSERT INTO medications_cache (name, pending) SELECT value, 0 FROM json_each(?) WHERE true ON CONFLICT(name) DO NOTHING',
      [JSON.stringify(names)]);
  });
}

// ---------------------------------------------------------------- Lembretes e doses

type ReminderRow = Omit<MedicationReminder, 'enabled'> & { enabled: number };

export function getReminders(): Promise<MedicationReminder[]> {
  return withDatabase(async db =>
    (await db.getAllAsync<ReminderRow>('SELECT id, name, hour, minute, enabled FROM medication_reminders ORDER BY hour, minute, name'))
      .map(row => ({ ...row, enabled: !!row.enabled })));
}

/** Todos os remédios cadastrados, com a dose que vale agora (veja doseDay). Desligar o aviso não tira o remédio da lista. */
export function getDoses(now: Date): Promise<DoseToday[]> {
  return withDatabase(async db =>
    (await db.getAllAsync<ReminderRow & { takenAt: string | null }>(
      `SELECT r.id, r.name, r.hour, r.minute, r.enabled, d.taken_at AS takenAt FROM medication_reminders r
       LEFT JOIN medication_doses d ON d.reminder_key = r.key AND d.day = CASE WHEN r.hour < 4 THEN ? ELSE ? END
       ORDER BY r.hour, r.minute, r.name`, [doseDay(0, now), doseDay(4, now)]))
      .map(row => ({ ...row, enabled: !!row.enabled })));
}

export function getDosesTaken(): Promise<number> {
  return withDatabase(async db => (await db.getAllAsync<{ count: number }>('SELECT COUNT(*) AS count FROM medication_doses'))[0].count);
}

/** Cria (sem id) ou edita um lembrete. Na edição, os campos ausentes ficam como estão. */
export async function saveReminder(input: ReminderInput): Promise<MedicationReminder> {
  return changeItems(async db => {
    const existing = input.id == null ? undefined : await readReminder(db, input.id);
    if (input.id != null && !existing) throw new UserError('Lembrete não encontrado.');
    const given = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    const data = { ...existing, ...given } as MedicationReminder;
    const name = cleanName(data.name, 'do remédio');
    if (!integerBetween(data.hour, 0, 23) || !integerBetween(data.minute, 0, 59)) throw new UserError('Horário de lembrete inválido.');
    const values = [name, data.hour, data.minute, data.enabled ? 1 : 0];
    const id = existing?.id ?? (await db.runAsync(
      'INSERT INTO medication_reminders (name, hour, minute, enabled, key) VALUES (?, ?, ?, ?, ?)', [...values, createClientId()])).lastInsertRowId;
    if (existing) await db.runAsync('UPDATE medication_reminders SET name = ?, hour = ?, minute = ?, enabled = ? WHERE id = ?', [...values, id]);
    return { id, name, hour: data.hour, minute: data.minute, enabled: !!data.enabled };
  });
}

async function readReminder(db: LocalDatabase, id: number): Promise<MedicationReminder | undefined> {
  const [row] = await db.getAllAsync<ReminderRow>('SELECT id, name, hour, minute, enabled FROM medication_reminders WHERE id = ?', [id]);
  return row && { ...row, enabled: !!row.enabled };
}

export function getReminder(id: number): Promise<MedicationReminder | undefined> {
  return withDatabase(db => readReminder(db, id));
}

/** As doses já marcadas continuam no histórico. */
export async function deleteReminder(id: number): Promise<void> {
  await changeItems(async db => {
    const [reminder] = await db.getAllAsync<{ key: string }>('SELECT key FROM medication_reminders WHERE id = ?', [id]);
    if (!reminder) return;
    await db.runAsync('DELETE FROM medication_reminders WHERE id = ?', [id]);
    await markItemDeleted(db, 'reminder', reminder.key);
  });
}

/** Marca ou desmarca a dose que vale agora. Repetir não muda nada: a hora da primeira marcação fica. */
export async function setDose(reminderId: number, taken: boolean, now: Date): Promise<void> {
  await changeItems(async db => {
    const [reminder] = await db.getAllAsync<{ hour: number; key: string }>('SELECT hour, key FROM medication_reminders WHERE id = ?', [reminderId]);
    if (!reminder) throw new UserError('Lembrete não encontrado.');
    const day = doseDay(reminder.hour, now);
    if (taken) {
      await db.runAsync(
        `INSERT INTO medication_doses (reminder_key, day, taken_at, name)
         SELECT key, ?, ?, name FROM medication_reminders WHERE id = ? ON CONFLICT(reminder_key, day) DO NOTHING`,
        [day, now.toISOString(), reminderId]);
      return;
    }
    const removed = await db.runAsync('DELETE FROM medication_doses WHERE reminder_key = ? AND day = ?', [reminder.key, day]);
    if (removed.changes) await markItemDeleted(db, 'dose', `${reminder.key}|${day}`);
  });
}

// ---------------------------------------------------------------- Semanas, pausas e nome

/** Da mais recente para a mais antiga, na mesma ordem em todos os aparelhos. */
export function getWeeks(): Promise<MeasurementWeek[]> {
  return withDatabase(db => db.getAllAsync<MeasurementWeek>(
    'SELECT id, started_on, ended_on FROM measurement_weeks ORDER BY started_on DESC, ended_on IS NOT NULL, ended_on DESC, key'));
}

export async function insertWeek(startedOn: string): Promise<void> {
  await changeItems(db => db.runAsync('INSERT INTO measurement_weeks (started_on, key) VALUES (?, ?)', [startedOn, createClientId()]));
}

export async function closeWeek(id: number, endedOn: string): Promise<void> {
  await changeItems(db => db.runAsync('UPDATE measurement_weeks SET ended_on = ? WHERE id = ? AND ended_on IS NULL', [endedOn, id]));
}

export function getStreakPauses(): Promise<string[]> {
  return withDatabase(async db => (await db.getAllAsync<{ day: string }>('SELECT day FROM streak_pauses ORDER BY day')).map(row => row.day));
}

export async function setStreakPause(day: string, paused: boolean): Promise<void> {
  await changeItems(async db => {
    if (paused) {
      await db.runAsync('INSERT INTO streak_pauses (day) VALUES (?) ON CONFLICT(day) DO NOTHING', [day]);
      return;
    }
    const removed = await db.runAsync('DELETE FROM streak_pauses WHERE day = ?', [day]);
    if (removed.changes) await markItemDeleted(db, 'pause', day);
  });
}

export async function getProfileName(): Promise<string> {
  return await getMeta('profile_name') ?? '';
}

/** Vazio é um nome apagado de propósito e sincroniza; sem a linha, o nome nunca foi preenchido aqui. */
export async function setProfileName(name: string): Promise<void> {
  await changeItems(db => writeMeta(db, 'profile_name', name));
}

// ---------------------------------------------------------------- Vínculos com o app de saúde

export interface HealthLink {
  external_id: string;
  client_id: string;
  /** 'import', ou o updated_at da versão exportada. */
  version: string;
}

export function getHealthLinks(): Promise<HealthLink[]> {
  return withDatabase(db => db.getAllAsync<HealthLink>('SELECT external_id, client_id, version FROM health_links'));
}

export function getHealthLinksFor(clientId: string): Promise<HealthLink[]> {
  return withDatabase(db => db.getAllAsync<HealthLink>('SELECT external_id, client_id, version FROM health_links WHERE client_id = ?', [clientId]));
}

export async function deleteHealthLinks(clientId: string): Promise<void> {
  await withDatabase(db => db.runAsync('DELETE FROM health_links WHERE client_id = ?', [clientId]));
}

export async function saveHealthLink(link: HealthLink): Promise<void> {
  await withDatabase(db => db.runAsync(
    `INSERT INTO health_links (external_id, client_id, version) VALUES (?, ?, ?)
     ON CONFLICT(external_id) DO UPDATE SET client_id = excluded.client_id, version = excluded.version`,
    [link.external_id, link.client_id, link.version]));
}

export interface ImportedReading extends SyncFields {
  external_id: string;
  client_id: string;
}

/** Grava medições importadas e seus vínculos juntos. Ignora as que já existem. */
export async function insertImportedReadings(items: ImportedReading[]): Promise<number> {
  const added = await transaction(async db => {
    const known = new Set((await rowsByClientId(db, items.map(item => item.client_id))).map(row => row.client_id));
    const fresh = items.filter(item => !known.has(item.client_id));
    const now = new Date().toISOString();
    await writeRows(db, fresh.map(item => ({
      id: null, ...syncFields(item), client_id: item.client_id, server_id: null, updated_at: now, synced_at: null,
      sync_error: null, deleted_at: null, base_revision: null,
      // O valor importado é a base: se outro aparelho já corrigiu esta medição, a correção vence.
      base_json: JSON.stringify(syncFields(item)),
    })));
    await db.runAsync(
      `INSERT INTO health_links (external_id, client_id, version)
       SELECT json_extract(value, '$.external_id'), json_extract(value, '$.client_id'), 'import' FROM json_each(?) WHERE true
       ON CONFLICT(external_id) DO NOTHING`, [JSON.stringify(items)]);
    return fresh.length;
  });
  if (added) {
    userChanges++;
    readingsVersion++;
  }
  return added;
}
