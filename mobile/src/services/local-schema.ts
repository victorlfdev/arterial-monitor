import type { SQLiteDatabase } from 'expo-sqlite';
import { toIsoInstant } from '../lib/dates';
import { decodeEntities } from '../lib/htmlEntities';
import type { Reading } from '../types';
import { createClientId } from './client-id';

export const SCHEMA_VERSION = 5;

type SqlValue = string | number | null;

/** O que usamos de uma conexão do expo-sqlite. */
export type LocalDatabase = Pick<SQLiteDatabase, 'execAsync' | 'getAllAsync' | 'runAsync' | 'closeAsync'>;

/** Linha completa, com os campos que só o sync usa. */
export interface StoredReading extends Reading {
  /** Exclusão ainda não confirmada pelo servidor. */
  deleted_at: string | null;
  /** Última versão em comum com o servidor (campos da medição, em JSON). */
  base_json: string | null;
  /** Revisão dessa versão. null = sem vínculo com o banco atual do servidor. */
  base_revision: number | null;
}

const COLUMNS = [
  'id', 'client_id', 'server_id', 'systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name',
  'symptoms', 'notes', 'arm', 'created_at', 'updated_at', 'synced_at', 'sync_error', 'deleted_at', 'base_json', 'base_revision',
] as const satisfies readonly (keyof StoredReading)[];

const WRITE_CHUNK = 500;

/** Insere ou regrava linhas inteiras pelo id local, com um único comando por bloco. */
export async function writeRows(db: LocalDatabase, rows: (Omit<StoredReading, 'id'> & { id: number | null })[]): Promise<void> {
  const values = COLUMNS.map(column => `json_extract(value, '$.${column}')`).join(', ');
  const updates = COLUMNS.slice(1).map(column => `${column} = excluded.${column}`).join(', ');
  for (let start = 0; start < rows.length; start += WRITE_CHUNK) {
    await db.runAsync(
      `INSERT INTO readings (${COLUMNS.join(', ')}) SELECT ${values} FROM json_each(?) WHERE true
       ON CONFLICT(id) DO UPDATE SET ${updates}`,
      [JSON.stringify(rows.slice(start, start + WRITE_CHUNK))],
    );
  }
}

/** Versão 1, já publicada: não altere. O que veio depois está nas migrações seguintes. */
const CREATE_SCHEMA = `
  CREATE TABLE readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    server_id INTEGER,
    systolic INTEGER NOT NULL,
    diastolic INTEGER NOT NULL,
    heart_rate INTEGER,
    medication_used INTEGER,
    medication_name TEXT,
    symptoms TEXT,
    notes TEXT,
    arm TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    synced_at TEXT,
    sync_error TEXT,
    deleted_at TEXT,
    base_json TEXT,
    base_revision INTEGER
  );
  CREATE UNIQUE INDEX idx_readings_client_id ON readings(client_id);
  CREATE INDEX idx_readings_server_id ON readings(server_id);
  CREATE INDEX idx_readings_created_at ON readings(created_at);
  CREATE INDEX idx_readings_pending ON readings(id) WHERE synced_at IS NULL;

  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE medications_cache (name TEXT PRIMARY KEY COLLATE NOCASE, pending INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE medication_reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    hour INTEGER NOT NULL,
    minute INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE medication_doses (
    reminder_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    taken_at TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (reminder_id, day)
  );
  CREATE TABLE measurement_weeks (id INTEGER PRIMARY KEY AUTOINCREMENT, started_on TEXT NOT NULL, ended_on TEXT);
  CREATE TABLE streak_pauses (day TEXT PRIMARY KEY);
  CREATE TABLE health_links (external_id TEXT PRIMARY KEY, client_id TEXT NOT NULL, version TEXT NOT NULL);
  CREATE INDEX idx_health_links_client_id ON health_links(client_id);
`;

/** A mesma leitura decide o que é válido e o que é gravado. */
const legacyNumber = (value: SqlValue | undefined) => Math.round(parseFloat(String(value)));

type LegacyRow = Partial<Record<string, SqlValue>>;

function legacyText(value: SqlValue | undefined): string | null {
  return value == null || value === '' ? null : decodeEntities(String(value));
}

/** Converte linhas de qualquer versão antiga sem perder informação. */
function convertLegacyRows(rows: LegacyRow[], now: string): StoredReading[] {
  const used = new Set<string>();
  return rows.map(row => {
    let clientId = row.client_id ? String(row.client_id) : '';
    if (!clientId || used.has(clientId)) clientId = createClientId();
    used.add(clientId);
    const createdAt = row.created_at ? toIsoInstant(String(row.created_at)) : now;
    return {
      id: Number(row.id),
      client_id: clientId,
      server_id: row.server_id == null ? null : Number(row.server_id),
      systolic: legacyNumber(row.systolic),
      diastolic: legacyNumber(row.diastolic),
      heart_rate: legacyNumber(row.heart_rate) || null,
      medication_used: row.medication_used == null ? null : row.medication_used ? 1 : 0,
      medication_name: legacyText(row.medication_name),
      symptoms: legacyText(row.symptoms),
      notes: legacyText(row.notes),
      arm: row.arm === 'left' || row.arm === 'right' ? row.arm : null,
      created_at: createdAt,
      updated_at: row.updated_at ? toIsoInstant(String(row.updated_at)) : createdAt,
      synced_at: row.server_id != null && row.synced_at ? String(row.synced_at) : null,
      sync_error: null,
      deleted_at: row.deleted_at ? String(row.deleted_at) : null,
      base_json: null,
      base_revision: null,
    };
  });
}

/** Banco anterior ao controle por user_version: com ou sem server_id, client_id, arm e deleted_at. */
async function migrateToV1(db: LocalDatabase): Promise<void> {
  const tables = (await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map(table => table.name);
  let legacy: LegacyRow[] = [];
  if (tables.includes('readings')) {
    legacy = await db.getAllAsync<LegacyRow>('SELECT rowid AS id, * FROM readings ORDER BY rowid');
  }
  // Uma versão antiga podia ser interrompida entre copiar e recriar a tabela.
  if (!legacy.length && tables.includes('readings_backup')) {
    legacy = await db.getAllAsync<LegacyRow>('SELECT rowid AS id, * FROM readings_backup ORDER BY rowid');
  }
  if (tables.includes('readings')) {
    for (const index of await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'readings' AND sql IS NOT NULL")) {
      await db.execAsync(`DROP INDEX "${index.name}"`);
    }
    // A tabela original continua no aparelho, como cópia de segurança da conversão.
    await db.execAsync('DROP TABLE IF EXISTS readings_v0; ALTER TABLE readings RENAME TO readings_v0;');
  }
  await db.execAsync(CREATE_SCHEMA);
  const valid = legacy.filter(row => Number.isFinite(legacyNumber(row.systolic)) && Number.isFinite(legacyNumber(row.diastolic)));
  await writeRows(db, convertLegacyRows(valid, new Date().toISOString()));
  // Sem linhas ilegíveis não há o que guardar: a conversão manteve tudo.
  const [{ count }] = await db.getAllAsync<{ count: number }>('SELECT COUNT(*) AS count FROM readings');
  if (count !== valid.length) throw new Error('A conversão do banco local não preservou todas as medições.');
  if (tables.includes('readings') && valid.length === legacy.length) await db.execAsync('DROP TABLE readings_v0');
  // O primeiro sync precisa ligar as linhas existentes às do servidor.
  await db.runAsync("INSERT INTO meta (key, value) VALUES ('linking', '1')");
}

/**
 * Lembretes, doses, semanas, pausas e nome passam a sincronizar. Para isso, lembretes e semanas
 * ganham uma key igual em todos os aparelhos, e as doses apontam para ela em vez do id local.
 */
async function migrateToV2(db: LocalDatabase): Promise<void> {
  // Doses de um lembrete já apagado também precisam de uma key, a mesma para todas dele.
  const reminders = await db.getAllAsync<{ id: number }>(
    'SELECT id FROM medication_reminders UNION SELECT reminder_id FROM medication_doses');
  const weeks = await db.getAllAsync<{ id: number }>('SELECT id FROM measurement_weeks');
  const keyed = (rows: { id: number }[]) => JSON.stringify(rows.map(({ id }) => ({ id, key: createClientId() })));
  const reminderKeys = keyed(reminders);
  const setKeys = (table: string) => `UPDATE ${table} SET key = (
    SELECT json_extract(value, '$.key') FROM json_each(?) WHERE json_extract(value, '$.id') = ${table}.id)`;
  await db.execAsync(`
    ALTER TABLE medication_reminders ADD COLUMN key TEXT;
    ALTER TABLE measurement_weeks ADD COLUMN key TEXT;
    ALTER TABLE medication_doses RENAME TO medication_doses_v1;
    CREATE TABLE medication_doses (
      reminder_key TEXT NOT NULL,
      day TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY (reminder_key, day)
    );
    CREATE TABLE item_base (
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      data TEXT NOT NULL,
      revision INTEGER,
      updated_at TEXT,
      fresh INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (kind, key)
    );`);
  await db.runAsync(setKeys('medication_reminders'), [reminderKeys]);
  await db.runAsync(setKeys('measurement_weeks'), [keyed(weeks)]);
  await db.runAsync(
    `INSERT INTO medication_doses (reminder_key, day, taken_at, name)
     SELECT json_extract(value, '$.key'), day, taken_at, name FROM json_each(?)
     JOIN medication_doses_v1 ON reminder_id = json_extract(value, '$.id')`, [reminderKeys]);
  const [{ before, after }] = await db.getAllAsync<{ before: number; after: number }>(
    'SELECT (SELECT COUNT(*) FROM medication_doses_v1) AS before, (SELECT COUNT(*) FROM medication_doses) AS after');
  if (after !== before) throw new Error('A conversão do banco local não preservou todas as doses.');
  await db.execAsync(`
    DROP TABLE medication_doses_v1;
    CREATE UNIQUE INDEX idx_medication_reminders_key ON medication_reminders(key);
    CREATE UNIQUE INDEX idx_measurement_weeks_key ON measurement_weeks(key);`);
}

/** Planos dos lembretes, doses puladas e o que a pessoa contou sobre si. */
async function migrateToV3(db: LocalDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE reminder_plans (
      reminder_key TEXT PRIMARY KEY,
      dose TEXT,
      weekdays INTEGER NOT NULL,
      since TEXT,
      ends_on TEXT,
      alarm INTEGER NOT NULL,
      stock INTEGER,
      stock_at TEXT,
      units INTEGER NOT NULL
    );
    CREATE TABLE medication_skips (
      reminder_key TEXT NOT NULL,
      day TEXT NOT NULL,
      name TEXT NOT NULL,
      reason TEXT,
      skipped_at TEXT NOT NULL,
      PRIMARY KEY (reminder_key, day)
    );
    CREATE TABLE about (id INTEGER PRIMARY KEY CHECK (id = 1), birth_date TEXT, purpose TEXT, pregnant INTEGER);`);
  // A versão anterior pulava os tipos que não conhecia e avançava o cursor: baixa tudo de novo.
  await db.runAsync("UPDATE meta SET value = '0' WHERE key = 'items_cursor'");
}

/** O sexo passa a sincronizar e fica em `meta`: só é preciso baixar o que a versão anterior pulou. */
async function migrateToV4(db: LocalDatabase): Promise<void> {
  await db.runAsync("UPDATE meta SET value = '0' WHERE key = 'items_cursor'");
}

/**
 * Ciclos ("a cada 3 dias") e remédios sem horário. O ciclo fica fora de reminder_plans porque o item
 * `plan` já publicado não o conhece: um plano que chega de outro aparelho não pode apagá-lo.
 */
async function migrateToV5(db: LocalDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE reminder_cycles (reminder_key TEXT PRIMARY KEY, every_days INTEGER NOT NULL, start TEXT NOT NULL);
    CREATE TABLE as_needed (key TEXT PRIMARY KEY, name TEXT NOT NULL, dose TEXT, min_hours INTEGER);
    CREATE TABLE intakes (key TEXT PRIMARY KEY, medication_key TEXT NOT NULL, name TEXT NOT NULL, dose TEXT, taken_at TEXT NOT NULL);`);
  await db.runAsync("UPDATE meta SET value = '0' WHERE key = 'items_cursor'");
}

/** Leva o banco local à versão atual, tudo ou nada. */
export async function migrateLocalDatabase(db: LocalDatabase): Promise<void> {
  const [{ user_version: version }] = await db.getAllAsync<{ user_version: number }>('PRAGMA user_version');
  if (version >= SCHEMA_VERSION) return;
  await db.execAsync('BEGIN IMMEDIATE');
  try {
    if (version < 1) await migrateToV1(db);
    if (version < 2) await migrateToV2(db);
    if (version < 3) await migrateToV3(db);
    if (version < 4) await migrateToV4(db);
    if (version < 5) await migrateToV5(db);
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    await db.execAsync('COMMIT');
  } catch (error) {
    await db.execAsync('ROLLBACK').catch(() => {});
    throw error;
  }
}
