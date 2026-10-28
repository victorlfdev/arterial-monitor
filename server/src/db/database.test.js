const sqlite3 = require('sqlite3').verbose();
const { initDb } = require('./database');
const { run, runQuery, getSingle } = require('../utils/db-helpers');

let db;
beforeEach(() => { db = new sqlite3.Database(':memory:'); });
afterEach(() => new Promise(resolve => db.close(resolve)));

test('initialization is repeatable and seeds only once', async () => {
  await initDb(db);
  await initDb(db);
  expect((await getSingle(db, 'SELECT COUNT(*) AS count FROM medications')).count).toBe(6);
  await run(db, 'INSERT INTO readings (systolic, diastolic, medication_used) VALUES (120, 80, 0)');
  expect((await runQuery(db, 'SELECT * FROM readings')).length).toBe(1);
});

test('migrates the incorrect medication foreign key without losing legacy data', async () => {
  await run(db, 'CREATE TABLE medications (id INTEGER PRIMARY KEY, name TEXT UNIQUE, created_at TEXT)');
  await run(db, `CREATE TABLE readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, systolic INTEGER, diastolic INTEGER,
    heart_rate INTEGER, medication_used INTEGER REFERENCES medications(id),
    medication_name TEXT, symptoms TEXT, notes TEXT, created_at TEXT, updated_at TEXT
  )`);
  await run(db, "INSERT INTO readings (id, systolic, diastolic, medication_used, notes, created_at) VALUES (42, 130, 85, 0, 'histórico', '2025-01-01')");
  await initDb(db);
  expect(await getSingle(db, 'SELECT * FROM readings WHERE id = 42')).toMatchObject({ systolic: 130, notes: 'histórico', created_at: '2025-01-01' });
  expect(await runQuery(db, 'PRAGMA foreign_key_list(readings)')).toEqual([]);
  await run(db, 'INSERT INTO readings (systolic, diastolic, medication_used) VALUES (120, 80, 0)');
});

test('failed migration rolls back and reports its error', async () => {
  await run(db, 'CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER, diastolic INTEGER, updated_at TEXT, client_id TEXT)');
  await run(db, "INSERT INTO readings VALUES (1, 120, 80, '2025-01-01', 'duplicate'), (2, 130, 85, '2025-01-02', 'duplicate')");
  await expect(initDb(db)).rejects.toThrow();
  expect((await getSingle(db, 'SELECT COUNT(*) AS count FROM readings')).count).toBe(2);
});
