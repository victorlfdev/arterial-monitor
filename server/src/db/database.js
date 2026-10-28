const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const { run, runQuery, getSingle } = require('../utils/db-helpers');

const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '..', '..', '..', 'data');
let initPromise = null;

const readingsSchema = `CREATE TABLE readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  systolic INTEGER NOT NULL,
  diastolic INTEGER NOT NULL,
  heart_rate INTEGER,
  medication_used INTEGER DEFAULT 0,
  medication_name TEXT,
  symptoms TEXT,
  notes TEXT,
  arm TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  client_id TEXT
)`;

async function initDb(db) {
  await run(db, 'PRAGMA journal_mode = WAL');
  await run(db, 'PRAGMA foreign_keys = ON');
  await run(db, 'PRAGMA busy_timeout = 5000');
  await run(db, 'BEGIN IMMEDIATE');
  try {
    await run(db, "CREATE TABLE IF NOT EXISTS medications (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT (datetime('now')))");
    await run(db, readingsSchema.replace('CREATE TABLE readings', 'CREATE TABLE IF NOT EXISTS readings'));
    const columns = await runQuery(db, 'PRAGMA table_info(readings)');
    if (!columns.some(c => c.name === 'arm')) await run(db, 'ALTER TABLE readings ADD COLUMN arm TEXT');
    if (!columns.some(c => c.name === 'client_id')) await run(db, 'ALTER TABLE readings ADD COLUMN client_id TEXT');

    // This flag was incorrectly declared as a medication ID in older databases.
    // Rebuild atomically, retaining every ID, timestamp and measurement.
    const foreignKeys = await runQuery(db, 'PRAGMA foreign_key_list(readings)');
    if (foreignKeys.some(key => key.from === 'medication_used')) {
      await run(db, readingsSchema.replace('CREATE TABLE readings', 'CREATE TABLE readings_migrated'));
      const names = 'id, systolic, diastolic, heart_rate, medication_used, medication_name, symptoms, notes, arm, created_at, updated_at, client_id';
      await run(db, 'INSERT INTO readings_migrated (' + names + ') SELECT ' + names + ' FROM readings');
      await run(db, 'DROP TABLE readings');
      await run(db, 'ALTER TABLE readings_migrated RENAME TO readings');
    }
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_readings_created ON readings(created_at)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_readings_sync ON readings(updated_at)');
    await run(db, 'CREATE UNIQUE INDEX IF NOT EXISTS idx_readings_client ON readings(client_id)');
    const { count } = await getSingle(db, 'SELECT COUNT(*) AS count FROM medications');
    if (count === 0) {
      for (const name of ['Losartana', 'Enalapril', 'Atenolol', 'Hidroclorotiazida', 'Amlodipina', 'Outro']) {
        await run(db, 'INSERT INTO medications (name) VALUES (?)', [name]);
      }
    }
    await run(db, 'COMMIT');
    return db;
  } catch (error) {
    await run(db, 'ROLLBACK');
    throw error;
  }
}

function getDb() {
  if (!initPromise) {
    initPromise = (async () => {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const db = await new Promise((resolve, reject) => {
        const connection = new sqlite3.Database(path.join(DATA_DIR, 'readings.db'), error => {
          if (error) reject(error);
          else resolve(connection);
        });
      });
      try {
        return await initDb(db);
      } catch (error) {
        await new Promise(resolve => db.close(resolve));
        throw error;
      }
    })().catch(error => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

module.exports = { getDb, initDb };
