import * as SQLite from 'expo-sqlite';
import { prepareLocalSchema } from './local-schema';

let db = null;
let opening = null;

export async function getDB() {
  if (db) return db;
  if (!opening) {
    opening = (async () => {
      const database = await SQLite.openDatabaseAsync('bp-monitor.db');
      try {
        await prepareLocalSchema(database);
        db = database;
        return db;
      } catch (error) {
        await database.closeAsync();
        throw error;
      }
    })().finally(() => { opening = null; });
  }
  return opening;
}

export async function initializeDB() {
  try {
    const database = await getDB();

    let tableInfo;
    try {
      tableInfo = await database.getAllAsync('PRAGMA table_info(readings)');
    } catch {
      tableInfo = [];
    }

    const hasServerId = tableInfo.some(col => col.name === 'server_id');

    if (!hasServerId) {
      console.log('Migration: creating new schema with server_id column');
      try {
        await database.execAsync(`CREATE TABLE readings_backup AS SELECT * FROM readings;`);
      } catch {
        console.log('Migration: no backup table found, creating from scratch');
      }
      try {
        await database.execAsync(`DROP TABLE IF EXISTS readings;`);
      } catch {
        console.log('Migration: readings table not found');
      }
      try {
        await database.execAsync(`DROP TABLE IF EXISTS readings_backup;`);
      } catch {}

      await database.execAsync(`
        CREATE TABLE readings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          server_id INTEGER UNIQUE,
          systolic INTEGER NOT NULL,
          diastolic INTEGER NOT NULL,
          heart_rate INTEGER,
          medication_used INTEGER DEFAULT 0,
          medication_name TEXT,
          symptoms TEXT,
          notes TEXT,
          arm TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          synced_at TEXT
        );
      `);

      try {
        const backupCols = await database.getAllAsync('PRAGMA table_info(readings_backup)');
        const hasBackup = backupCols.length > 0;
        if (hasBackup) {
          const columns = backupCols.map(c => c.name).filter(n => n !== 'id' || true).join(', ');
          await database.execAsync(`
            INSERT INTO readings (${columns})
            SELECT ${columns} FROM readings_backup;
          `);
          await database.execAsync(`DROP TABLE readings_backup;`);
          console.log('Migration: data restored from backup');
        }
      } catch {
        console.log('Migration: could not restore backup data');
      }
    }

    let currentTableInfo;
    try {
      currentTableInfo = await database.getAllAsync('PRAGMA table_info(readings)');
    } catch {
      currentTableInfo = [];
    }

    const hasArm = currentTableInfo.some(col => col.name === 'arm');

    if (!hasArm) {
      console.log('Migration: adding arm column');
      try {
        await database.execAsync(`ALTER TABLE readings ADD COLUMN arm TEXT;`);
        console.log('Migration: arm column added');
      } catch (err) {
        if (!err.message?.includes('duplicate column') && !err.message?.includes('duplicate column name')) {
          console.error('Migration error adding arm column:', err);
        }
      }
    }

    await database.execAsync(`CREATE INDEX IF NOT EXISTS idx_readings_synced ON readings(synced_at);`);
    await database.execAsync(`CREATE INDEX IF NOT EXISTS idx_readings_server_id ON readings(server_id);`);
    console.log('Local database initialized');
  } catch (error) {
    console.error('Database initialization error:', error);
  }
}

export async function getAllReadings() {
  const database = await getDB();
  return database.getAllAsync('SELECT * FROM readings WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC');
}

export async function getUnsyncedReadings() {
  const database = await getDB();
  const rows = await database.getAllAsync("SELECT * FROM readings WHERE (synced_at IS NULL OR synced_at = '') AND deleted_at IS NULL ORDER BY created_at ASC");
  for (const row of rows) {
    if (!row.client_id) {
      row.client_id = createClientId();
      await database.runAsync('UPDATE readings SET client_id = ? WHERE id = ?', [row.client_id, row.id]);
    }
  }
  return rows;
}

function createClientId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
}

function validateReading(data) {
  if (!Number.isInteger(data.systolic) || data.systolic < 20 || data.systolic > 500) {
    throw new Error('Pressão sistólica inválida. Use um número inteiro entre 20 e 500 mmHg.');
  }
  if (!Number.isInteger(data.diastolic) || data.diastolic < 10 || data.diastolic > 300) {
    throw new Error('Pressão diastólica inválida. Use um número inteiro entre 10 e 300 mmHg.');
  }
  if (data.systolic <= data.diastolic) throw new Error('A pressão sistólica deve ser maior que a diastólica.');
  if (data.heart_rate != null && (!Number.isInteger(data.heart_rate) || data.heart_rate < 20 || data.heart_rate > 300)) {
    throw new Error('Frequência cardíaca inválida. Use um número inteiro entre 20 e 300 bpm.');
  }
}

export async function saveReading(reading) {
  const database = await getDB();
  const existing = reading.id == null ? null : (await database.getAllAsync('SELECT * FROM readings WHERE id = ? AND deleted_at IS NULL', [reading.id]))[0];
  if (reading.id != null && !existing) throw new Error('Medição não encontrada.');
  const data = { ...existing, ...reading };
  validateReading(data);
  const now = new Date(Math.max(Date.now(), existing ? Date.parse(existing.updated_at) + 1 || 0 : 0)).toISOString();
  const values = [
    data.systolic, data.diastolic, data.heart_rate ?? null, data.medication_used ? 1 : 0,
    data.medication_name ?? null, data.symptoms ?? null, data.notes ?? null, data.arm || null,
  ];
  if (existing) {
    await database.runAsync(
      'UPDATE readings SET systolic = ?, diastolic = ?, heart_rate = ?, medication_used = ?, medication_name = ?, symptoms = ?, notes = ?, arm = ?, updated_at = ?, synced_at = NULL WHERE id = ?',
      [...values, now, existing.id]
    );
    return existing.id;
  }
  const result = await database.runAsync(
    'INSERT INTO readings (systolic, diastolic, heart_rate, medication_used, medication_name, symptoms, notes, arm, created_at, updated_at, server_id, synced_at, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [...values, data.created_at || now, now, data.server_id ?? null, null, data.client_id || createClientId()]
  );
  return result.lastInsertRowId;
}

export async function syncToLocal(readings) {
  const database = await getDB();
  const now = new Date().toISOString();
  for (const reading of readings) {
    const existing = (await database.getAllAsync('SELECT * FROM readings WHERE server_id = ? OR (client_id IS NOT NULL AND client_id = ?)', [reading.id, reading.client_id ?? null]))[0];
    // Preserve local edits and durable deletion requests.
    if (existing && (existing.deleted_at || !existing.synced_at)) continue;
    const values = [
      reading.systolic, reading.diastolic, reading.heart_rate ?? null, reading.medication_used ? 1 : 0,
      reading.medication_name ?? null, reading.symptoms ?? null, reading.notes ?? null,
      reading.arm || null, reading.created_at, reading.updated_at || reading.created_at, now,
    ];
    if (existing) {
      await database.runAsync(
        'UPDATE readings SET systolic = ?, diastolic = ?, heart_rate = ?, medication_used = ?, medication_name = ?, symptoms = ?, notes = ?, arm = ?, created_at = ?, updated_at = ?, synced_at = ? WHERE id = ? AND deleted_at IS NULL AND synced_at IS NOT NULL',
        [...values, existing.id]
      );
    } else {
      await database.runAsync(
        'INSERT INTO readings (systolic, diastolic, heart_rate, medication_used, medication_name, symptoms, notes, arm, created_at, updated_at, synced_at, server_id, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [...values, reading.id, reading.client_id ?? null]
      );
    }
  }
}

export async function markSynced(localId, serverId, expectedUpdatedAt) {
  const database = await getDB();
  await database.runAsync(
    'UPDATE readings SET server_id = ?, synced_at = CASE WHEN deleted_at IS NULL AND (? IS NULL OR updated_at = ?) THEN ? ELSE NULL END WHERE id = ?',
    [serverId, expectedUpdatedAt ?? null, expectedUpdatedAt ?? null, new Date().toISOString(), localId]
  );
}

export async function deleteLocalReading(id) {
  const database = await getDB();
  await database.runAsync('UPDATE readings SET deleted_at = ?, synced_at = NULL WHERE id = ?', [new Date().toISOString(), id]);
}

export async function getPendingDeletions() {
  const database = await getDB();
  return database.getAllAsync('SELECT * FROM readings WHERE deleted_at IS NOT NULL');
}

export async function completeDeletion(id) {
  const database = await getDB();
  await database.runAsync('DELETE FROM readings WHERE id = ? AND deleted_at IS NOT NULL', [id]);
}

export async function deleteLocalReadingByServerId(serverId) {
  const database = await getDB();
  const result = await database.runAsync('DELETE FROM readings WHERE server_id = ?', [serverId]);
  return result.changes;
}

export async function clearLocalData() {
  const database = await getDB();
  await database.runAsync('DELETE FROM readings');
}
