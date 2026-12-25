import * as SQLite from 'expo-sqlite';
import { isRealDay } from '../lib/age';
import { addDays, dayKey, doseDay, parseInstant, toIsoInstant } from '../lib/dates';
import { UserError } from '../lib/errors';
import { ALL_WEEKDAYS, DEFAULT_PLAN, firstDay, isScheduledOn, lastDayFor, slotOn } from '../lib/schedule';
import { groupReminders, treatmentStock } from '../lib/treatments';
import type {
  About, Account, AsNeeded, DoseMark, DoseToday, Intake, MeasurementWeek, MedicationReminder, PastDose, Reading, ReadingInput, ReminderInput,
  ReminderPlan, Sex, TreatmentInput,
} from '../types';
import { activeAccount, readRegistry, writeRegistry, type Registry } from './account-files';
import { createClientId } from './client-id';
import {
  addItems, applyItemResults, applyRemoteItems, countPendingItems, deleteCycle, deletePlan, markItemDeleted, readAllItems, readPendingItems, settleDuplicates,
  unlinkItems, type ItemData, type ItemKind, type ItemPushResult, type PendingItem, type RemoteItem,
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

/** Como getReadingsVersion, para os itens: lembretes, planos, doses, pulos, remédios sem horário, semanas, pausas, nome e dados da pessoa. */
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

export type MetaKey = 'database_id' | 'cursor' | 'linking' | 'items_cursor' | 'last_sync' | 'profile_name' | 'sex' | 'health_connected' | 'account' | 'applied_actions';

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
  /** Lembretes, doses, pulos, remédios sem horário, semanas, pausas, nome, dados da pessoa ou remédios digitados por ela. */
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
        EXISTS (SELECT 1 FROM medication_reminders) OR EXISTS (SELECT 1 FROM medication_doses) OR EXISTS (SELECT 1 FROM medication_skips)
          OR EXISTS (SELECT 1 FROM about WHERE birth_date IS NOT NULL OR pregnant IS NOT NULL)
          OR EXISTS (SELECT 1 FROM as_needed) OR EXISTS (SELECT 1 FROM intakes)
          OR EXISTS (SELECT 1 FROM measurement_weeks) OR EXISTS (SELECT 1 FROM streak_pauses)
          OR EXISTS (SELECT 1 FROM medications_cache WHERE pending = 1)
          OR EXISTS (SELECT 1 FROM meta WHERE key = 'profile_name' AND value <> '')
          OR EXISTS (SELECT 1 FROM meta WHERE key = 'sex') AS other`);
      return { readings: row.readings, other: !!row.other };
    } finally {
      if (db !== current.db) await db.closeAsync().catch(() => {});
    }
  });
  queue = result.catch(() => {});
  return result;
}

/** Apaga de vez o arquivo de uma conta excluída. Nunca o que está em uso. */
export function deleteFile(file: string): Promise<void> {
  const result = queue.then(async () => {
    if ((await opening?.catch(() => null))?.file === file) throw new Error('O arquivo ainda está em uso.');
    await SQLite.deleteDatabaseAsync(file);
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

/** `restored`: veio de uma cópia de segurança. A pessoa pediu de volta, então uma exclusão no servidor não vence. */
type LocalBase = SyncFields & { restored?: boolean };

/** Importada do app de saúde e ainda igual ao que veio de lá. */
function isUntouchedImport(local: StoredReading): boolean {
  if (local.deleted_at || local.base_revision !== null || !local.base_json) return false;
  const base = JSON.parse(local.base_json) as LocalBase;
  return !base.restored && sameFields(syncFields(local), base);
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
  const base = local.base_json ? (JSON.parse(local.base_json) as LocalBase) : null;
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
      if (snapshot.deleted_at) {
        if (local.deleted_at) return { remove: local.id };
        // Voltou de uma cópia durante o envio da exclusão: sobe de novo, como as outras restauradas.
        const base_json = JSON.stringify({ ...syncFields(local), restored: true });
        return { write: { ...local, server_id: null, base_revision: null, base_json, synced_at: null, sync_error: null } };
      }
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

interface ReminderRow {
  id: number; key: string; name: string; hour: number; minute: number; enabled: number;
  /** null em todas as colunas do plano = lembrete sem plano */
  dose: string | null; weekdays: number | null; since: string | null; ends_on: string | null; alarm: number | null;
  stock: number | null; stock_at: string | null; units: number | null;
  /** null = sem ciclo */
  every_days: number | null; start: string | null;
}

const REMINDERS = `
  SELECT r.id, r.key, r.name, r.hour, r.minute, r.enabled, p.dose, p.weekdays, p.since, p.ends_on, p.alarm, p.stock, p.stock_at, p.units,
    c.every_days, c.start
  FROM medication_reminders AS r LEFT JOIN reminder_plans AS p ON p.reminder_key = r.key LEFT JOIN reminder_cycles AS c ON c.reminder_key = r.key`;

function toReminder(row: ReminderRow): MedicationReminder {
  const plan: ReminderPlan = {
    ...DEFAULT_PLAN,
    ...(row.weekdays === null ? {} : {
      dose: row.dose, weekdays: row.weekdays, since: row.since, endsOn: row.ends_on, alarm: !!row.alarm,
      stock: row.stock, stockAt: row.stock_at, units: row.units ?? 1,
    }),
    // Uma versão antiga do app, que não vê o ciclo, pode ter mexido nos dias da semana.
    ...(row.every_days === null ? {} : { weekdays: ALL_WEEKDAYS, everyDays: row.every_days, cycleStart: row.start }),
  };
  return { id: row.id, key: row.key, name: row.name, hour: row.hour, minute: row.minute, enabled: !!row.enabled, plan };
}

async function readReminders(db: LocalDatabase): Promise<MedicationReminder[]> {
  return (await db.getAllAsync<ReminderRow>(`${REMINDERS} ORDER BY r.hour, r.minute, r.name, r.key`)).map(toReminder);
}

export function getReminders(): Promise<MedicationReminder[]> {
  return withDatabase(readReminders);
}

/** As doses tomadas que contam para o estoque destes lembretes. */
async function readStockMarks(db: LocalDatabase, reminders: readonly MedicationReminder[]): Promise<Pick<DoseMark, 'reminderKey' | 'status' | 'at'>[]> {
  const [oldest] = reminders.flatMap(({ plan }) => plan.stockAt ?? []).sort();
  return oldest === undefined ? [] : db.getAllAsync(
    "SELECT reminder_key AS reminderKey, 'taken' AS status, taken_at AS at FROM medication_doses WHERE taken_at >= ?", [oldest]);
}

/** Monta as doses destes dias, com a marcação e o que resta no tratamento de cada uma. */
async function doseReader(db: LocalDatabase, from: string): Promise<{
  reminders: MedicationReminder[]; doseOn: (reminder: MedicationReminder, day: string) => DoseToday;
}> {
  const reminders = await readReminders(db);
  const marks = new Map((await readMarks(db, from)).map(mark => [`${mark.reminderKey}|${mark.day}`, mark]));
  const taken = await readStockMarks(db, reminders);
  const left = new Map(groupReminders(reminders).flatMap(treatment => {
    const stock = treatmentStock(treatment, taken);
    return treatment.reminders.map(({ key }) => [key, stock] as const);
  }));
  return {
    reminders,
    doseOn: (reminder, day) => {
      const mark = marks.get(`${reminder.key}|${day}`);
      return {
        ...reminder,
        takenAt: mark?.status === 'taken' ? mark.at : null,
        skippedAt: mark?.status === 'skipped' ? mark.at : null,
        skipReason: mark?.reason ?? null,
        left: left.get(reminder.key) ?? null,
      };
    },
  };
}

/** Os lembretes cuja dose vale agora (veja doseDay) e está no esquema. Desligar o aviso não tira o remédio da lista. */
export function getDoses(now: Date): Promise<DoseToday[]> {
  return withDatabase(async db => {
    // Só dois dias podem valer agora: o dos horários da madrugada e o dos outros.
    const days = [doseDay(0, now), doseDay(4, now)];
    const { reminders, doseOn } = await doseReader(db, days[0] < days[1] ? days[0] : days[1]);
    return reminders.filter(({ hour, plan }) => isScheduledOn(plan, doseDay(hour, now)))
      .map(reminder => doseOn(reminder, doseDay(reminder.hour, now)));
  });
}

/** Até quantos dias atrás uma dose pode ser corrigida. */
const PAST_DAYS = 7;

/** As doses de hoje e dos últimos dias, da mais recente para a mais antiga: as previstas cuja hora já chegou e as marcadas. */
export function getPastDoses(now: Date): Promise<PastDose[]> {
  return withDatabase(async db => {
    const today = dayKey(now);
    const { reminders, doseOn } = await doseReader(db, addDays(today, -PAST_DAYS));
    reminders.reverse();
    return Array.from({ length: PAST_DAYS + 1 }, (_, index) => addDays(today, -index)).flatMap(day => reminders.flatMap(reminder => {
      const { since } = reminder.plan;
      const dose = doseOn(reminder, day);
      const expected = isScheduledOn(reminder.plan, day) && !(since && day < since) && slotOn(day, reminder) <= now;
      return expected || dose.takenAt || dose.skippedAt ? [{ ...dose, day }] : [];
    }));
  });
}

/** Se a mesma dose chegou como tomada e como pulada, vale a tomada. */
function readMarks(db: LocalDatabase, from: string): Promise<DoseMark[]> {
  return db.getAllAsync<DoseMark>(
    `SELECT reminder_key AS reminderKey, day, name, 'taken' AS status, taken_at AS at, NULL AS reason FROM medication_doses WHERE day >= ?
     UNION ALL SELECT s.reminder_key, s.day, s.name, 'skipped', s.skipped_at, s.reason FROM medication_skips AS s WHERE s.day >= ?
       AND NOT EXISTS (SELECT 1 FROM medication_doses AS d WHERE d.reminder_key = s.reminder_key AND d.day = s.day)
     ORDER BY 2, 1`, [from, from]);
}

/** Doses tomadas e puladas a partir de um dia, ou todas, em ordem de dia. Inclui as de lembretes excluídos. */
export function getDoseMarks(from = ''): Promise<DoseMark[]> {
  return withDatabase(db => readMarks(db, from));
}

export function getDosesTaken(): Promise<number> {
  return withDatabase(async db => (await db.getAllAsync<{ count: number }>('SELECT COUNT(*) AS count FROM medication_doses'))[0].count);
}

/** Horas das medições feitas a partir de um instante, para não avisar quem já mediu. */
export function getReadingTimes(from: string): Promise<string[]> {
  return withDatabase(async db => (await db.getAllAsync<{ created_at: string }>(
    'SELECT created_at FROM readings WHERE deleted_at IS NULL AND created_at >= ? ORDER BY created_at', [from])).map(row => row.created_at));
}

async function writePlan(db: LocalDatabase, key: string, plan: ReminderPlan): Promise<void> {
  await db.runAsync(
    `INSERT INTO reminder_plans (reminder_key, dose, weekdays, since, ends_on, alarm, stock, stock_at, units) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(reminder_key) DO UPDATE SET dose = excluded.dose, weekdays = excluded.weekdays, since = excluded.since,
       ends_on = excluded.ends_on, alarm = excluded.alarm, stock = excluded.stock, stock_at = excluded.stock_at, units = excluded.units`,
    [key, plan.dose, plan.weekdays, plan.since, plan.endsOn, plan.alarm ? 1 : 0, plan.stock, plan.stockAt, plan.units]);
  if (!plan.everyDays) return deleteCycle(db, key);
  await db.runAsync(
    `INSERT INTO reminder_cycles (reminder_key, every_days, start) VALUES (?, ?, ?)
     ON CONFLICT(reminder_key) DO UPDATE SET every_days = excluded.every_days, start = excluded.start`, [key, plan.everyDays, plan.cycleStart]);
}

function cleanDose(value: string | null): string | null {
  const dose = value?.trim().replace(/\s+/g, ' ') || null;
  if (dose && dose.length > 60) throw new UserError('Descreva a dose em até 60 caracteres.');
  return dose;
}

const MAX_STOCK = 9999;

function checkPlan(plan: ReminderPlan): ReminderPlan {
  const dose = cleanDose(plan.dose);
  const cycles = plan.everyDays !== null || plan.cycleStart !== null;
  if (cycles && !integerBetween(plan.everyDays, 2, 90)) throw new UserError('O intervalo entre os dias de dose deve ser um número inteiro de 2 a 90.');
  if (cycles && !isRealDay(plan.cycleStart)) throw new UserError('A data da primeira dose é inválida.');
  if (!integerBetween(plan.weekdays, 1, ALL_WEEKDAYS)) throw new UserError('Escolha pelo menos um dia da semana.');
  if (plan.endsOn !== null && !isRealDay(plan.endsOn)) throw new UserError('A data do último dia é inválida.');
  if (!integerBetween(plan.units, 1, 20)) throw new UserError('Os comprimidos por dose devem ser um número inteiro de 1 a 20.');
  if (plan.stock !== null && !integerBetween(plan.stock, 0, MAX_STOCK)) {
    throw new UserError('Os comprimidos que você tem devem ser um número inteiro de 0 a 9999.');
  }
  return { ...plan, dose, weekdays: cycles ? ALL_WEEKDAYS : plan.weekdays };
}

/** O plano depois de uma edição, com o que se calcula: desde quando vale e a hora da contagem do estoque. */
function changePlan(
  existing: MedicationReminder | undefined, next: Pick<MedicationReminder, 'hour' | 'minute' | 'enabled'>,
  given: Partial<ReminderPlan>, now: Date,
): ReminderPlan {
  const before = existing?.plan;
  const plan = checkPlan({ ...DEFAULT_PLAN, ...before, ...given });
  const today = doseDay(4, now);
  const restarted = !existing || (next.enabled && !existing.enabled) || plan.weekdays !== existing.plan.weekdays
    || plan.everyDays !== existing.plan.everyDays || plan.cycleStart !== existing.plan.cycleStart
    || (!!before?.endsOn && before.endsOn < today && (!plan.endsOn || plan.endsOn >= today));
  if (restarted && (given.since === undefined || given.since === before?.since)) plan.since = firstDay(next, now, plan);
  if (plan.stock === null) plan.stockAt = null;
  else if (given.stock !== undefined && given.stockAt === undefined) plan.stockAt = now.toISOString();
  plan.stockAt = plan.stockAt && toIsoInstant(plan.stockAt);
  return plan;
}

const withoutUndefined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

interface Slot { existing?: MedicationReminder; hour: number; minute: number }

/** O que é gravado de uma vez: os horários que ficam, com o mesmo nome, estado e mudança no plano. */
interface ReminderChange {
  slots: Slot[];
  removed?: MedicationReminder[];
  name?: string;
  enabled?: boolean;
  plan: Partial<ReminderPlan>;
  days?: number;
}

async function writeReminders(db: LocalDatabase, { slots, removed = [], name: givenName, enabled, plan: given, days }: ReminderChange, now: Date): Promise<MedicationReminder[]> {
  if (!slots.length) throw new UserError('Escolha pelo menos um horário.');
  if (slots.some(({ hour, minute }) => !integerBetween(hour, 0, 23) || !integerBetween(minute, 0, 59))) throw new UserError('Horário de lembrete inválido.');
  if (days !== undefined && !integerBetween(days, 1, 999)) throw new UserError('A duração deve ser um número inteiro de 1 a 999 dias.');
  const before = [...slots.flatMap(({ existing }) => existing ?? []), ...removed];

  // Um horário novo do mesmo remédio copia o plano; o estoque e o começo são de cada um.
  const [common] = groupReminders(before);
  const { since: _since, stock: _stock, stockAt: _stockAt, ...copied } = common?.plan ?? DEFAULT_PLAN;

  // As doses de um horário que sai deixam de contar, e outra quantidade por dose só vale daqui para a frente:
  // nos dois casos o que resta vira uma contagem nova.
  let { stock, stockAt } = given;
  if (stock === undefined && (removed.length || before.some(({ plan }) => given.units !== undefined && plan.units !== given.units))) {
    const left = treatmentStock({ reminders: before }, await readStockMarks(db, before));
    if (left !== null) stock = Math.min(left, MAX_STOCK);
    stockAt = undefined;
  }
  const holder = slots.find(({ existing }) => existing && existing.plan.stock !== null) ?? slots[0];

  for (const { id } of removed) await removeReminder(db, id);
  const saved: MedicationReminder[] = [];
  for (const slot of slots) {
    const { existing, hour, minute } = slot;
    const fields = {
      name: cleanName(givenName ?? existing?.name ?? common?.name ?? '', 'do remédio'), hour, minute,
      enabled: enabled ?? existing?.enabled ?? common?.enabled ?? true,
    };
    const change: Partial<ReminderPlan> = { ...(existing ? {} : copied), ...given };
    if (stock !== undefined) Object.assign(change, slot === holder ? { stock, stockAt } : { stock: null, stockAt: null });
    if (days !== undefined) change.endsOn = lastDayFor(slot, days, now, { ...(existing?.plan ?? copied), ...given });
    const plan = changePlan(existing, fields, change, now);
    saved.push(await writeReminder(db, existing, fields, plan, now));
  }
  return saved;
}

async function writeReminder(
  db: LocalDatabase, existing: MedicationReminder | undefined, fields: Pick<MedicationReminder, 'name' | 'hour' | 'minute' | 'enabled'>, plan: ReminderPlan, now: Date,
): Promise<MedicationReminder> {
  const values = [fields.name, fields.hour, fields.minute, fields.enabled ? 1 : 0];
  const key = existing?.key ?? createClientId();
  const id = existing?.id ?? (await db.runAsync(
    'INSERT INTO medication_reminders (name, hour, minute, enabled, key) VALUES (?, ?, ?, ?, ?)', [...values, key])).lastInsertRowId;
  if (existing) {
    await db.runAsync('UPDATE medication_reminders SET name = ?, hour = ?, minute = ?, enabled = ? WHERE id = ?', [...values, id]);
    const day = doseDay(fields.hour, now);
    if (plan.since !== existing.plan.since && plan.since! > day
      && (await hasMark(db, 'medication_doses', key, day) || await hasMark(db, 'medication_skips', key, day))) plan.since = day;
  }
  // Um lembrete antigo continua sem plano enquanto nada nele mudar.
  if (!existing || JSON.stringify(plan) !== JSON.stringify(existing.plan)) await writePlan(db, key, plan);
  return { id, key, ...fields, plan };
}

/** Cria (sem id) ou edita um lembrete. Na edição, os campos ausentes ficam como estão. */
export async function saveReminder(input: ReminderInput, now = new Date()): Promise<MedicationReminder> {
  return changeItems(async db => {
    const existing = input.id == null ? undefined : await readReminder(db, input.id);
    if (input.id != null && !existing) throw new UserError('Lembrete não encontrado.');
    const { name, enabled, hour, minute } = { ...existing, ...withoutUndefined(input) } as MedicationReminder;
    return (await writeReminders(db, { slots: [{ existing, hour, minute }], name, enabled: !!enabled, plan: withoutUndefined(input.plan ?? {}) }, now))[0];
  });
}

/**
 * Cria (`reminders` vazio) ou edita um remédio com todos os horários dele, tudo ou nada. Devolve como
 * desfazer, para quando os avisos não puderem ser agendados.
 */
export async function saveTreatment({ reminders: ids, times, name, enabled, plan = {}, days }: TreatmentInput, now = new Date()): Promise<() => Promise<void>> {
  const { snapshot, saved } = await changeItems(async db => {
    const all = await readReminders(db);
    const current = all.filter(({ id }) => ids.includes(id));
    if (current.length !== new Set(ids).size) throw new UserError('Este remédio mudou ou foi excluído em outro aparelho. Volte e abra de novo.');
    if (times && new Set(times.map(({ hour, minute }) => hour * 60 + minute)).size < times.length) {
      throw new UserError('Há dois horários iguais. Mude ou tire um deles.');
    }
    const slots = times?.map(({ id, hour, minute }): Slot => {
      const existing = current.find(reminder => reminder.id === id);
      if (id !== undefined && !existing) throw new UserError('Lembrete não encontrado.');
      return { existing, hour, minute };
    }) ?? current.map(existing => ({ existing, hour: existing.hour, minute: existing.minute }));
    const removed = current.filter(reminder => !slots.some(({ existing }) => existing === reminder));
    const snapshot = await readSnapshot(db, current.map(({ key }) => key));
    return { snapshot, saved: await writeReminders(db, { slots, removed, name, enabled, plan: withoutUndefined(plan), days }, now) };
  });
  const keys = [...new Set([...snapshot.keys, ...saved.map(({ key }) => key)])];
  return async () => { await changeItems(db => restoreSnapshot(db, keys, snapshot)); };
}

const REMINDER_PARTS = [
  { kind: 'reminder', table: 'medication_reminders', column: 'key' },
  { kind: 'plan', table: 'reminder_plans', column: 'reminder_key' },
  { kind: 'cycle', table: 'reminder_cycles', column: 'reminder_key' },
] as const satisfies readonly { kind: ItemKind; table: string; column: string }[];
type RawRow = Record<string, string | number | null>;

/** As linhas destes lembretes como estão no banco, e as que já constavam como excluídas. */
interface Snapshot { keys: string[]; rows: RawRow[][]; deleted: string[] }

/** Exclusões que markItemDeleted anotou e o servidor nunca viu. */
async function readDeleted(db: LocalDatabase, kind: ItemKind, keys: string[]): Promise<string[]> {
  return (await db.getAllAsync<{ key: string }>(
    "SELECT key FROM item_base WHERE kind = ? AND data = '' AND key IN (SELECT value FROM json_each(?))", [kind, JSON.stringify(keys)])).map(({ key }) => key);
}

const readRows = (db: LocalDatabase, { table, column }: (typeof REMINDER_PARTS)[number], keys: string[]) =>
  db.getAllAsync<RawRow>(`SELECT * FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`, [JSON.stringify(keys)]);

async function readSnapshot(db: LocalDatabase, keys: string[]): Promise<Snapshot> {
  const snapshot: Snapshot = { keys, rows: [], deleted: [] };
  for (const part of REMINDER_PARTS) {
    snapshot.rows.push(await readRows(db, part, keys));
    snapshot.deleted.push(...(await readDeleted(db, part.kind, keys)).map(key => `${part.kind}:${key}`));
  }
  return snapshot;
}

/** Deixa os lembretes `keys` como em `before`, com os mesmos ids e keys. O que não existia é excluído. */
async function restoreSnapshot(db: LocalDatabase, keys: string[], before: Snapshot): Promise<void> {
  for (const [index, part] of REMINDER_PARTS.entries()) {
    const { kind, table, column } = part;
    const rows = before.rows[index];
    const known = new Set(rows.map(row => row[column]));
    const extra = (await readRows(db, part, keys)).map(row => String(row[column])).filter(key => !known.has(key));
    await db.runAsync(`DELETE FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`, [JSON.stringify(keys)]);
    for (const row of rows) {
      const columns = Object.keys(row);
      await db.runAsync(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row));
    }
    for (const key of extra) await markItemDeleted(db, kind, key);
    // O que voltou não foi excluído. Se a exclusão já tiver subido, a base saiu com ela, e o item sobe de novo.
    const undone = (await readDeleted(db, kind, keys)).filter(key => known.has(key) && !before.deleted.includes(`${kind}:${key}`));
    await db.runAsync('DELETE FROM item_base WHERE kind = ? AND key IN (SELECT value FROM json_each(?))', [kind, JSON.stringify(undone)]);
  }
}

async function readReminder(db: LocalDatabase, id: number): Promise<MedicationReminder | undefined> {
  return (await db.getAllAsync<ReminderRow>(`${REMINDERS} WHERE r.id = ?`, [id])).map(toReminder)[0];
}

export function getReminder(id: number): Promise<MedicationReminder | undefined> {
  return withDatabase(db => readReminder(db, id));
}

/** Desfaz uma edição: grava o lembrete exatamente como era, sem recalcular nada. */
export async function revertReminder({ id, key, name, hour, minute, enabled, plan }: MedicationReminder): Promise<void> {
  await changeItems(async db => {
    await db.runAsync('UPDATE medication_reminders SET name = ?, hour = ?, minute = ?, enabled = ? WHERE id = ?', [name, hour, minute, enabled ? 1 : 0, id]);
    await writePlan(db, key, plan);
  });
}

/** O plano e o ciclo saem junto. As doses e os pulos já marcados continuam no histórico. */
async function removeReminder(db: LocalDatabase, id: number): Promise<void> {
  const [reminder] = await db.getAllAsync<{ key: string }>('SELECT key FROM medication_reminders WHERE id = ?', [id]);
  if (!reminder) return;
  await db.runAsync('DELETE FROM medication_reminders WHERE id = ?', [id]);
  await markItemDeleted(db, 'reminder', reminder.key);
  await deletePlan(db, reminder.key);
}

/** Exclui um remédio inteiro ou só alguns horários dele: nesse caso, o que resta do estoque fica com os outros. */
export async function deleteReminders(ids: readonly number[], now = new Date()): Promise<void> {
  await changeItems(async db => {
    for (const { reminders } of groupReminders(await readReminders(db))) {
      const removed = reminders.filter(({ id }) => ids.includes(id));
      const kept = reminders.filter(({ id }) => !ids.includes(id));
      if (!removed.length) continue;
      const left = treatmentStock({ reminders }, await readStockMarks(db, reminders));
      for (const { id } of removed) await removeReminder(db, id);
      if (left === null) continue;
      for (const [index, { key, plan }] of kept.entries()) {
        await writePlan(db, key, { ...plan, ...(index ? { stock: null, stockAt: null } : { stock: Math.min(left, MAX_STOCK), stockAt: now.toISOString() }) });
      }
    }
  });
}

export const deleteReminder = (id: number): Promise<void> => deleteReminders([id]);

async function hasMark(db: LocalDatabase, table: 'medication_doses' | 'medication_skips', key: string, day: string): Promise<boolean> {
  return (await db.getAllAsync(`SELECT 1 FROM ${table} WHERE reminder_key = ? AND day = ?`, [key, day])).length > 0;
}

async function removeMark(db: LocalDatabase, kind: 'dose' | 'skip', key: string, day: string): Promise<void> {
  const removed = await db.runAsync(`DELETE FROM ${kind === 'dose' ? 'medication_doses' : 'medication_skips'} WHERE reminder_key = ? AND day = ?`, [key, day]);
  if (removed.changes) await markItemDeleted(db, kind, `${key}|${day}`);
}

/** Um lembrete criado depois do horário só vale a partir de amanhã, a não ser que a dose de hoje também seja marcada. */
async function startBy(db: LocalDatabase, key: string, day: string, hour: number, now: Date): Promise<void> {
  if (day === doseDay(hour, now)) await db.runAsync('UPDATE reminder_plans SET since = ? WHERE reminder_key = ? AND since > ?', [day, key, day]);
}

/** Repetir não muda nada: a hora da primeira marcação fica. */
async function addDose(db: LocalDatabase, key: string, day: string, at: string, name: string): Promise<void> {
  await removeMark(db, 'skip', key, day);
  await db.runAsync(
    'INSERT INTO medication_doses (reminder_key, day, taken_at, name) VALUES (?, ?, ?, ?) ON CONFLICT(reminder_key, day) DO NOTHING', [key, day, at, name]);
}

const HOUR_MS = 3_600_000;

/** Quando a dose foi tomada. Sem a hora, a de agora ou, em um dia que passou, a do horário previsto. */
function takenTime(slot: number, isCurrent: boolean, at: Date | undefined, now: Date): string {
  const time = at ? at.getTime() : isCurrent ? now.getTime() : Math.min(slot, now.getTime());
  if (!Number.isFinite(time)) throw new UserError('A hora em que tomou é inválida.');
  if (time > now.getTime()) throw new UserError('A hora em que tomou não pode estar no futuro.');
  if (at && (time < slot - 24 * HOUR_MS || time > slot + 48 * HOUR_MS)) {
    throw new UserError('Essa hora está longe demais do horário desta dose. Confira o dia e a hora.');
  }
  return new Date(time).toISOString();
}

/**
 * Grava o estado escolhido para a dose que vale agora, ou para a de `day`. null desfaz. Tomada e pulada se
 * excluem. `at` é a hora em que tomou e corrige a que já estiver gravada.
 */
export async function markDose(
  reminderId: number, status: DoseMark['status'] | null, now: Date, reason: string | null = null, { day: givenDay, at }: { day?: string; at?: Date } = {},
): Promise<void> {
  const why = reason?.trim() || null;
  if (why && why.length > 200) throw new UserError('Escreva o motivo em até 200 caracteres.');
  await changeItems(async db => {
    const reminder = await readReminder(db, reminderId);
    if (!reminder) throw new UserError('Lembrete não encontrado.');
    const { key, name, plan } = reminder;
    const current = doseDay(reminder.hour, now);
    const day = givenDay ?? current;
    if (givenDay !== undefined) {
      const today = dayKey(now);
      if (!isRealDay(day) || day < addDays(today, -PAST_DAYS) || (day > today && day !== current)) {
        throw new UserError(`Só dá para corrigir doses de hoje e dos últimos ${PAST_DAYS} dias.`);
      }
      // A dose de hoje vale mesmo que o esquema só comece amanhã: marcar traz o começo para hoje (startBy).
      const expected = isScheduledOn(plan, day) && (day === current || !plan.since || day >= plan.since);
      if (!expected && !await hasMark(db, 'medication_doses', key, day) && !await hasMark(db, 'medication_skips', key, day)) {
        throw new UserError('Este remédio não estava previsto nesse dia.');
      }
    }
    if (status === 'taken') {
      const time = takenTime(slotOn(day, reminder).getTime(), day === current, at, now);
      await startBy(db, key, day, reminder.hour, now);
      await addDose(db, key, day, time, name);
      if (at) await db.runAsync('UPDATE medication_doses SET taken_at = ? WHERE reminder_key = ? AND day = ?', [time, key, day]);
      return;
    }
    if (status) await startBy(db, key, day, reminder.hour, now);
    await removeMark(db, 'dose', key, day);
    if (!status) return removeMark(db, 'skip', key, day);
    await db.runAsync(
      `INSERT INTO medication_skips (reminder_key, day, name, reason, skipped_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(reminder_key, day) DO UPDATE SET reason = excluded.reason`, [key, day, name, why, now.toISOString()]);
  });
}

// ---------------------------------------------------------------- Remédios sem horário

const AS_NEEDED = 'SELECT key, name, dose, min_hours AS minHours FROM as_needed';

/** Por nome. */
export function getAsNeeded(): Promise<AsNeeded[]> {
  return withDatabase(async db => (await db.getAllAsync<AsNeeded>(`${AS_NEEDED} ORDER BY key`)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
}

/** Cria (sem key) ou edita. As tomadas já marcadas guardam o nome e a dose de quando foram feitas. */
export async function saveAsNeeded(input: Omit<AsNeeded, 'key'> & { key?: string }): Promise<void> {
  const name = cleanName(input.name, 'do remédio');
  const dose = cleanDose(input.dose);
  if (input.minHours !== null && !integerBetween(input.minHours, 1, 72)) {
    throw new UserError('O intervalo mínimo deve ser um número inteiro de 1 a 72 horas.');
  }
  await changeItems(async db => {
    if (input.key === undefined) {
      await db.runAsync('INSERT INTO as_needed (key, name, dose, min_hours) VALUES (?, ?, ?, ?)', [createClientId(), name, dose, input.minHours]);
      return;
    }
    const { changes } = await db.runAsync('UPDATE as_needed SET name = ?, dose = ?, min_hours = ? WHERE key = ?', [name, dose, input.minHours, input.key]);
    if (!changes) throw new UserError('Remédio não encontrado.');
  });
}

/** As tomadas continuam no histórico. */
export async function deleteAsNeeded(key: string): Promise<void> {
  await changeItems(async db => {
    const removed = await db.runAsync('DELETE FROM as_needed WHERE key = ?', [key]);
    if (removed.changes) await markItemDeleted(db, 'as_needed', key);
  });
}

/** Da mais recente para a mais antiga, a partir de um instante, ou todas. */
export function getIntakes(from = ''): Promise<Intake[]> {
  return withDatabase(db => db.getAllAsync<Intake>(
    'SELECT key, medication_key AS medicationKey, name, dose, taken_at AS takenAt FROM intakes WHERE taken_at >= ? ORDER BY taken_at DESC, key', [from]));
}

function checkIntakeTime(at: Date, now: Date): void {
  if (!Number.isFinite(at.getTime())) throw new UserError('A hora em que tomou é inválida.');
  if (at > now) throw new UserError('A hora em que tomou não pode estar no futuro.');
}

export async function addIntake(medicationKey: string, at: Date, now = new Date()): Promise<void> {
  checkIntakeTime(at, now);
  await changeItems(async db => {
    const [medication] = await db.getAllAsync<AsNeeded>(`${AS_NEEDED} WHERE key = ?`, [medicationKey]);
    if (!medication) throw new UserError('Remédio não encontrado.');
    await db.runAsync('INSERT INTO intakes (key, medication_key, name, dose, taken_at) VALUES (?, ?, ?, ?, ?)',
      [createClientId(), medicationKey, medication.name, medication.dose, at.toISOString()]);
  });
}

/** Só a hora: o nome e a dose continuam os de quando foi marcada. */
export async function updateIntake(key: string, at: Date, now = new Date()): Promise<void> {
  checkIntakeTime(at, now);
  await changeItems(async db => {
    const { changes } = await db.runAsync('UPDATE intakes SET taken_at = ? WHERE key = ?', [at.toISOString(), key]);
    if (!changes) throw new UserError('Esta marcação não existe mais.');
  });
}

export async function deleteIntake(key: string): Promise<void> {
  await changeItems(async db => {
    const removed = await db.runAsync('DELETE FROM intakes WHERE key = ?', [key]);
    if (removed.changes) await markItemDeleted(db, 'intake', key);
  });
}

// ---------------------------------------------------------------- Marcações do alarme

/** "Tomei" tocado no alarme, fora do app. */
export interface DoseAction { seq: number; owner: string; id: string; day: string; at: string }

/** Dona dos avisos deste arquivo. */
export const GUEST_OWNER = 'guest';

/**
 * Grava as marcações feitas no alarme. As de outra conta esperam ela voltar; as de uma conta que não
 * existe mais neste aparelho são descartadas. Devolve até que número a fila pode ser apagada.
 */
export async function applyDoseActions(actions: DoseAction[]): Promise<{ changed: boolean; settledUpTo: number }> {
  if (!actions.length) return { changed: false, settledUpTo: 0 };
  const { accounts } = await readRegistry();
  const owner = (await getFileAccount())?.id ?? GUEST_OWNER;
  const sorted = [...actions].sort((a, b) => a.seq - b.seq);
  // Só o número não basta: a fila recomeça do 1 se o app for reinstalado e este arquivo voltar de um backup.
  const signature = ({ seq, id, day, at }: DoseAction) => [seq, id, day, at].join('|');
  const result = await transaction(async db => {
    const saved = await readMeta(db, 'applied_actions');
    const applied = new Set(saved ? JSON.parse(saved) as string[] : []);
    let changed = false;
    for (const action of sorted) {
      if (action.owner !== owner || applied.has(signature(action))) continue;
      applied.add(signature(action));
      const time = parseInstant(action.at);
      if (!isRealDay(action.day) || !Number.isFinite(time)) continue;
      const at = new Date(time).toISOString();
      const [known] = await db.getAllAsync<{ name: string; hour: number | null }>(
        `SELECT name, hour FROM medication_reminders WHERE key = ? UNION ALL SELECT name, NULL FROM medication_doses WHERE reminder_key = ? LIMIT 1`, [action.id, action.id]);
      const [skip] = await db.getAllAsync<{ skipped_at: string }>(
        'SELECT skipped_at FROM medication_skips WHERE reminder_key = ? AND day = ?', [action.id, action.day]);
      // Pular no app depois de tocar em "Tomei" no alarme foi a última escolha.
      if (!known || await hasMark(db, 'medication_doses', action.id, action.day) || (skip && skip.skipped_at > at)) continue;
      if (known.hour !== null) await startBy(db, action.id, action.day, known.hour, new Date(time));
      await addDose(db, action.id, action.day, at, known.name);
      changed = true;
    }
    // Só interessa o que ainda está na fila.
    const queued = JSON.stringify(sorted.map(signature).filter(item => applied.has(item)));
    if (queued !== (saved ?? '[]')) await writeMeta(db, 'applied_actions', queued);
    let settledUpTo = 0;
    for (const action of sorted) {
      const orphan = action.owner !== GUEST_OWNER && !accounts[action.owner];
      if (!orphan && !applied.has(signature(action))) break;
      settledUpTo = action.seq;
    }
    return { changed, settledUpTo };
  });
  if (result.changed) {
    userChanges++;
    itemsVersion++;
  }
  return result;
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

async function readAbout(db: LocalDatabase): Promise<About> {
  const [row] = await db.getAllAsync<{ birth_date: string | null; purpose: About['purpose']; pregnant: number | null }>(
    'SELECT birth_date, purpose, pregnant FROM about');
  const [saved] = await db.getAllAsync<{ value: Sex }>("SELECT value FROM meta WHERE key = 'sex'");
  return {
    birthDate: row?.birth_date ?? null, purpose: row?.purpose ?? null,
    pregnant: row && row.pregnant !== null ? !!row.pregnant : null, sex: saved?.value ?? null,
  };
}

export function getAbout(): Promise<About> {
  return withDatabase(readAbout);
}

/** Muda só os campos informados. */
export async function setAbout(change: Partial<About>): Promise<About> {
  return changeItems(async db => {
    const { sex, ...fields } = withoutUndefined(change);
    const about = { ...await readAbout(db), ...withoutUndefined(change) };
    // O sexo é um item à parte: servidores anteriores recusam campos novos em `about`.
    if (sex) await writeMeta(db, 'sex', sex);
    if (!Object.keys(fields).length) return about;
    await db.runAsync(
      `INSERT INTO about (id, birth_date, purpose, pregnant) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET birth_date = excluded.birth_date, purpose = excluded.purpose, pregnant = excluded.pregnant`,
      [about.birthDate, about.purpose, about.pregnant === null ? null : Number(about.pregnant)]);
    return about;
  });
}

// ---------------------------------------------------------------- Cópia de segurança

export type BackupReading = SyncFields & { client_id: string };
export interface BackupItem { kind: ItemKind; key: string; data: ItemData }

/** Tudo o que a pessoa registrou neste arquivo. Vínculos com servidor e app de saúde ficam de fora. */
export interface BackupData {
  readings: BackupReading[];
  items: BackupItem[];
  medications: string[];
}

export function exportData(): Promise<BackupData> {
  // Em uma transação: medições, doses e lembretes precisam ser do mesmo momento.
  return transaction(async db => ({
    readings: (await db.getAllAsync<StoredReading>('SELECT * FROM readings WHERE deleted_at IS NULL ORDER BY created_at, id'))
      .map(row => ({ client_id: row.client_id, ...syncFields(row) })),
    items: (await readAllItems(db)).map(({ kind, key, data }) => ({ kind, key, data: JSON.parse(data) as ItemData })),
    medications: (await db.getAllAsync<{ name: string }>('SELECT name FROM medications_cache ORDER BY name')).map(row => row.name),
  }));
}

/** Junta uma cópia ao que já existe: nada é apagado nem trocado. Devolve quanto entrou. */
export async function importData({ readings, items, medications }: BackupData): Promise<{ readings: number; items: number }> {
  const added = await transaction(async db => {
    const known = new Map((await rowsByClientId(db, readings.map(row => row.client_id))).map(row => [row.client_id, row]));
    const missing = [...new Map(readings.map(row => [row.client_id, row])).values()].filter(row => {
      const local = known.get(row.client_id);
      return !local || !!local.deleted_at;
    });
    const now = new Date().toISOString();
    await writeRows(db, missing.map((row): Row => {
      const fields = syncFields(row);
      // Excluída aqui e ainda não confirmada: volta com o vínculo que tinha, para não subir em dobro.
      const local = known.get(row.client_id);
      const link = local?.base_revision != null ? { server_id: local.server_id, base_revision: local.base_revision, base_json: local.base_json }
        : { server_id: null, base_revision: null, base_json: JSON.stringify({ ...fields, restored: true }) };
      return { ...fields, id: local?.id ?? null, client_id: row.client_id, ...link, updated_at: now, synced_at: null, sync_error: null, deleted_at: null };
    }));
    await db.runAsync(
      'INSERT INTO medications_cache (name, pending) SELECT value, 1 FROM json_each(?) WHERE true ON CONFLICT(name) DO NOTHING', [JSON.stringify(medications)]);
    return { readings: missing.length, items: await addItems(db, items) };
  });
  userChanges++;
  readingsVersion++;
  itemsVersion++;
  return added;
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
