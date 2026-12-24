const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');
const { loadApp, signIn, cleanup, tempDir } = require('../../test/helpers');
const { initDb } = require('./database');
const { MIGRATIONS, ACCOUNT_MIGRATIONS, decodeEntities } = require('./migrations');
const { listBackups, openDatabase, closeDatabase } = require('./backup');
const { run, runQuery, getSingle } = require('../utils/db-helpers');

const MEDICATIONS = "CREATE TABLE medications (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT (datetime('now')))";
const readingsTable = ({ used = 'INTEGER DEFAULT 0', arm = 'arm TEXT,', client = '' } = {}) => `CREATE TABLE readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL, heart_rate INTEGER,
  medication_used ${used}, medication_name TEXT, symptoms TEXT, notes TEXT, ${arm}
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')) ${client})`;

let db;
let dir;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  dir = tempDir();
  db = await openDatabase(path.join(dir, 'readings.db'), sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await closeDatabase(db).catch(() => {});
  fs.rmSync(dir, { recursive: true, force: true });
  await cleanup();
});

const migrate = options => initDb(db, { backupDir: path.join(dir, 'backups'), ...options });
const backups = (version = 0) => listBackups(path.join(dir, 'backups'), `antes-da-migracao-v${version}`);

test('creates a new database once, without a backup', async () => {
  await migrate();
  const state = await getSingle(db, 'SELECT * FROM sync_state');
  await run(db, 'DELETE FROM medications');
  await migrate();
  expect(await getSingle(db, 'SELECT * FROM sync_state')).toEqual(state);
  expect(await runQuery(db, 'SELECT * FROM medications')).toEqual([]);
  expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 2 });
  expect(backups()).toEqual([]);
});

test.each([
  ['the first version', {}],
  ['a database without the arm column', { arm: '' }],
  ['the wrong foreign key in medication_used', { used: 'INTEGER REFERENCES medications(id) DEFAULT 0' }],
  ['the last version before this one', { client: ', client_id TEXT' }],
])('migrates %s keeping every reading', async (_, schema) => {
  await run(db, MEDICATIONS);
  await run(db, readingsTable(schema));
  const hasClient = Boolean(schema.client);
  await run(db, `INSERT INTO readings (id, systolic, diastolic, heart_rate, medication_used, medication_name, notes, created_at, updated_at)
    VALUES (3, 130, 85, 70, 0, 'A &amp;amp; B', 'dor &lt;leve&gt; &quot;hoje&quot; d&#x27;água &amp;lt;', '2025-01-02 08:30:00', '2025-01-03 09:00:00'),
           (7, 140, 90, NULL, 1, NULL, NULL, '2025-02-01T10:00:00.500Z', '2025-02-01T10:00:00.500Z'),
           (8, 150, 95, NULL, NULL, NULL, 'R&D', '2025-01-01', NULL),
           (40, 150, 95, NULL, 0, NULL, NULL, NULL, NULL)`);
  if (hasClient) await run(db, "UPDATE readings SET client_id = 'do-celular' WHERE id = 7");
  await run(db, 'DELETE FROM readings WHERE id = 40');

  await migrate();
  const rows = await runQuery(db, 'SELECT * FROM readings ORDER BY id');
  const empty = { symptoms: null, arm: null, deleted_at: null, client_id: expect.stringMatching(/^[a-f\d-]{36}$/) };
  expect(rows).toEqual([
    { ...empty, id: 3, systolic: 130, diastolic: 85, heart_rate: 70, medication_used: 0, medication_name: 'A & B', notes: 'dor <leve> "hoje" d\'água <',
      created_at: '2025-01-02T08:30:00.000Z', updated_at: '2025-01-03T09:00:00.000Z', revision: 1 },
    { ...empty, id: 7, systolic: 140, diastolic: 90, heart_rate: null, medication_used: 1, medication_name: null, notes: null,
      created_at: '2025-02-01T10:00:00.500Z', updated_at: '2025-02-01T10:00:00.500Z', revision: 2, ...(hasClient && { client_id: 'do-celular' }) },
    { ...empty, id: 8, systolic: 150, diastolic: 95, heart_rate: null, medication_used: null, medication_name: null, notes: 'R&D',
      created_at: '2025-01-01T00:00:00.000Z', updated_at: '2025-01-01T00:00:00.000Z', revision: 3 },
  ]);
  expect(new Set(rows.map(row => row.client_id)).size).toBe(3);
  expect(await runQuery(db, 'PRAGMA foreign_key_list(readings)')).toEqual([]);
  expect((await getSingle(db, 'SELECT revision FROM sync_state')).revision).toBe(3);
  expect((await getSingle(db, "SELECT seq FROM sqlite_sequence WHERE name = 'readings'")).seq).toBe(40);

  expect(backups()).toHaveLength(1);
  const copy = await openDatabase(backups()[0], sqlite3.OPEN_READONLY);
  expect(await getSingle(copy, 'SELECT created_at FROM readings WHERE id = 3')).toEqual({ created_at: '2025-01-02 08:30:00' });
  await closeDatabase(copy);

  await migrate();
  expect(await runQuery(db, 'SELECT * FROM readings ORDER BY id')).toEqual(rows);
  expect(backups()).toHaveLength(1);
});

describe('from version 1 to 2', () => {
  const tables = () => Promise.all(['readings', 'medications', 'sync_state'].map(table => runQuery(db, `SELECT * FROM ${table}`)));
  let before;
  beforeEach(async () => {
    await migrate({ migrations: MIGRATIONS.slice(0, 1) });
    await run(db, `INSERT INTO readings (id, client_id, systolic, diastolic, notes, created_at, updated_at, deleted_at, revision) VALUES
      (4, 'a', 130, 85, 'dor & cia', '2026-01-02T08:30:00.000Z', '2026-01-02T08:30:00.000Z', NULL, 5),
      (9, 'b', 140, 90, NULL, '2026-01-03T08:30:00.000Z', '2026-01-04T08:30:00.000Z', '2026-01-04T08:30:00.000Z', 7)`);
    await run(db, 'UPDATE sync_state SET revision = 7');
    before = await tables();
  });

  test('changes nothing that exists and copies the database first', async () => {
    await migrate();
    // Inclui database_id e revisão: os celulares seguem sincronizando de onde pararam.
    expect(await tables()).toEqual(before);
    expect(await runQuery(db, 'SELECT * FROM items')).toEqual([]);
    expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 2 });

    expect(backups(1)).toHaveLength(1);
    const copy = await openDatabase(backups(1)[0], sqlite3.OPEN_READONLY);
    expect(await getSingle(copy, 'PRAGMA user_version')).toEqual({ user_version: 1 });
    expect(await runQuery(copy, 'SELECT * FROM readings')).toEqual(before[0]);
    expect((await getSingle(copy, 'SELECT database_id FROM sync_state')).database_id).not.toBe(before[2][0].database_id);
    await closeDatabase(copy);

    await migrate();
    expect(backups(1)).toHaveLength(1);
  });

  test('a failure leaves the database in version 1', async () => {
    const failing = async connection => {
      await MIGRATIONS[1](connection);
      throw new Error('falha simulada');
    };
    await expect(migrate({ migrations: [MIGRATIONS[0], failing] })).rejects.toThrow('falha simulada');
    expect(await tables()).toEqual(before);
    expect(await getSingle(db, "SELECT name FROM sqlite_master WHERE name = 'items'")).toBeUndefined();
    expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 1 });
  });
});

describe('contas.db from version 1 to 2', () => {
  const options = { name: 'contas', migrations: ACCOUNT_MIGRATIONS };
  const copies = () => listBackups(path.join(dir, 'backups'), 'antes-da-migracao-v1', 'contas');
  beforeEach(async () => {
    await migrate({ ...options, migrations: ACCOUNT_MIGRATIONS.slice(0, 1) });
    await run(db, "INSERT INTO accounts VALUES ('conta', 'sub', 'ana@example.com', 'Ana', '2026-01-01', '2026-01-01')");
    await run(db, "INSERT INTO sessions VALUES ('h1', 'conta', 'Celular', '2026-01-01', '2026-01-02'), ('h2', 'conta', NULL, '2026-01-01', '2026-01-02')");
  });

  test('keeps accounts and sessions, gives each session an id and copies the database first', async () => {
    const accounts = await runQuery(db, 'SELECT * FROM accounts');
    await migrate(options);
    expect(await runQuery(db, 'SELECT * FROM accounts')).toEqual(accounts);
    const sessions = await runQuery(db, 'SELECT * FROM sessions ORDER BY token_hash');
    const id = expect.stringMatching(/^[a-f\d-]{36}$/);
    expect(sessions).toEqual([
      { id, token_hash: 'h1', account_id: 'conta', device_name: 'Celular', created_at: '2026-01-01', last_used_at: '2026-01-02' },
      { id, token_hash: 'h2', account_id: 'conta', device_name: null, created_at: '2026-01-01', last_used_at: '2026-01-02' },
    ]);
    expect(sessions[0].id).not.toBe(sessions[1].id);
    expect(copies()).toHaveLength(1);
    const copy = await openDatabase(copies()[0], sqlite3.OPEN_READONLY);
    expect(await getSingle(copy, 'PRAGMA user_version')).toEqual({ user_version: 1 });
    expect(await runQuery(copy, 'SELECT * FROM accounts')).toEqual(accounts);
    expect(await runQuery(copy, 'SELECT * FROM sessions')).toEqual([]);
    await closeDatabase(copy);
  });

  test('a failure leaves the database in version 1', async () => {
    const failing = async connection => {
      await ACCOUNT_MIGRATIONS[1](connection);
      throw new Error('falha simulada');
    };
    await expect(migrate({ ...options, migrations: [ACCOUNT_MIGRATIONS[0], failing] })).rejects.toThrow('falha simulada');
    expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 1 });
    expect(Object.keys((await runQuery(db, 'SELECT * FROM sessions'))[0])).not.toContain('id');
  });
});

test('never reuses the ID of a reading deleted before the migration', async () => {
  const { api, db: person } = await signIn(loadApp());
  fs.mkdirSync(path.dirname(person.file), { recursive: true });
  const old = await openDatabase(person.file, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
  await run(old, readingsTable());
  await run(old, 'INSERT INTO readings (id, systolic, diastolic) VALUES (9, 120, 80)');
  await run(old, 'DELETE FROM readings');
  await closeDatabase(old);
  expect((await api.post('/api/readings').send({ systolic: 120, diastolic: 80 })).body.data.id).toBe(10);
});

test('keeps unreadable dates in the notes and gives a new client_id to duplicates', async () => {
  await run(db, 'CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER, diastolic INTEGER, notes TEXT, created_at TEXT, updated_at TEXT, client_id TEXT)');
  await run(db, "INSERT INTO readings VALUES (1, 120, 80, 'a', '05/03/2025', '2025-03-06 10:00:00', 'igual'), (2, 130, 85, NULL, '2025-01-02', NULL, 'igual')");
  await migrate();
  const [first, second] = await runQuery(db, 'SELECT * FROM readings ORDER BY id');
  expect(first).toMatchObject({ client_id: 'igual', created_at: '2025-03-06T10:00:00.000Z', notes: 'a\nData original: 05/03/2025' });
  expect(second.client_id).toMatch(/^[a-f\d-]{36}$/);
});

test('decodes medication names and merges only the ones that become identical', async () => {
  await run(db, MEDICATIONS);
  await run(db, `INSERT INTO medications (id, name, created_at) VALUES
    (1, 'A &amp; B', '2025-02-01 00:00:00'), (2, 'A & B', '2025-01-01 00:00:00'), (3, 'A &amp;amp; B', '2025-03-01 00:00:00'),
    (4, ' Losartana ', NULL), (5, 'losartana', NULL)`);
  await migrate();
  expect(await runQuery(db, 'SELECT * FROM medications ORDER BY id')).toEqual([
    { id: 1, name: 'A & B', created_at: '2025-01-01T00:00:00.000Z' },
    { id: 4, name: 'Losartana', created_at: null },
    { id: 5, name: 'losartana', created_at: null },
  ]);
});

test('a failed migration changes nothing and repeated attempts keep a single backup', async () => {
  await run(db, readingsTable());
  await run(db, "INSERT INTO readings (systolic, diastolic, notes) VALUES (120, 80, 'a &amp; b')");
  const before = await runQuery(db, 'SELECT * FROM readings');
  const migrations = [...MIGRATIONS, async () => { throw new Error('falha simulada'); }];
  for (let i = 0; i < 3; i++) {
    await expect(migrate({ migrations })).rejects.toThrow('falha simulada');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  expect(await runQuery(db, 'SELECT * FROM readings')).toEqual(before);
  expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 0 });
  expect(backups()).toHaveLength(1);
});

test('does not migrate when the backup cannot be made', async () => {
  await run(db, readingsTable());
  await run(db, 'INSERT INTO readings (systolic, diastolic) VALUES (120, 80)');
  fs.writeFileSync(path.join(dir, 'arquivo'), '');
  await expect(initDb(db, { backupDir: path.join(dir, 'arquivo', 'backups') })).rejects.toThrow();
  expect(await getSingle(db, 'PRAGMA user_version')).toEqual({ user_version: 0 });
});

test('refuses a database from a newer version', async () => {
  await run(db, 'PRAGMA user_version = 99');
  await expect(migrate()).rejects.toThrow(/mais nova/);
});

test('decodes only the five entities, until stable', () => {
  expect(decodeEntities('&amp;amp;amp;lt; &nbsp; &copy; &#39;')).toBe('< &nbsp; &copy; &#39;');
  expect(decodeEntities(null)).toBeNull();
});
