jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const { DatabaseSync } = require('node:sqlite');
const { prepareLocalSchema } = require('../local-schema');
let database;
let adapter;
let local;

beforeEach(() => {
  database = new DatabaseSync(':memory:');
  adapter = {
    execAsync: async sql => database.exec(sql),
    getAllAsync: async (sql, params = []) => database.prepare(sql).all(...params),
    runAsync: async (sql, params = []) => {
      const result = database.prepare(sql).run(...params);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    closeAsync: async () => database.close(),
  };
  jest.resetModules();
  require('expo-sqlite').openDatabaseAsync.mockResolvedValue(adapter);
  local = require('../localDB');
});
afterEach(() => database.close());

test('legacy migration preserves data and the initializer never enters the destructive branch', async () => {
  database.exec("CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER, diastolic INTEGER, created_at TEXT); INSERT INTO readings VALUES (41, 120, 80, '2025-01-01T12:00:00Z')");
  await local.initializeDB();
  expect(await local.getAllReadings()).toEqual([expect.objectContaining({ id: 41, systolic: 120, created_at: '2025-01-01T12:00:00Z' })]);
  await local.initializeDB();
  expect(await local.getAllReadings()).toHaveLength(1);
});

test('concurrent first use shares one initialized connection', async () => {
  const connections = await Promise.all([local.getDB(), local.getDB(), local.getDB()]);
  expect(new Set(connections).size).toBe(1);
  expect(require('expo-sqlite').openDatabaseAsync).toHaveBeenCalledTimes(1);
});

test('local and server IDs do not collide or duplicate results', async () => {
  await local.saveReading({ systolic: 120, diastolic: 80 });
  await local.syncToLocal([{ id: 1, systolic: 130, diastolic: 85, heart_rate: null, created_at: '2025-01-01', updated_at: '2025-01-01' }]);
  const readings = await local.getAllReadings();
  expect(readings).toHaveLength(2);
  expect(readings.find(r => r.server_id === 1).id).not.toBe(1);
});

test('partial updates preserve optional fields, timestamps and server identity', async () => {
  await local.syncToLocal([{ id: 300, systolic: 120, diastolic: 80, notes: 'preservar', created_at: '2025-01-01', updated_at: '2025-01-01' }]);
  const [before] = await local.getAllReadings();
  await local.saveReading({ id: before.id, systolic: 125 });
  const [after] = await local.getAllReadings();
  expect(after).toMatchObject({ id: before.id, server_id: 300, systolic: 125, diastolic: 80, notes: 'preservar', created_at: '2025-01-01', synced_at: null });
  expect(await local.getUnsyncedReadings()).toHaveLength(1);
  await local.syncToLocal([{ id: 300, systolic: 110, diastolic: 70, created_at: '2025-01-01' }]);
  expect((await local.getAllReadings())[0].systolic).toBe(125);
});

test('invalid numbers never enter the database and optional heart rate can be empty', async () => {
  for (const systolic of [NaN, null, '120', 120.5]) {
    await expect(local.saveReading({ systolic, diastolic: 80 })).rejects.toThrow();
  }
  await local.saveReading({ systolic: 120, diastolic: 80, heart_rate: null });
  expect(await local.getAllReadings()).toHaveLength(1);
});

test('an upload acknowledgement cannot mark a newer local edit as synchronized', async () => {
  const id = await local.saveReading({ systolic: 120, diastolic: 80 });
  await local.markSynced(id, 500, 'old-version');
  expect((await local.getAllReadings())[0]).toMatchObject({ server_id: 500, synced_at: null });
});

test('offline deletion remains durable and cannot be resurrected by downloads', async () => {
  await local.syncToLocal([{ id: 300, systolic: 120, diastolic: 80, created_at: '2025-01-01' }]);
  const [reading] = await local.getAllReadings();
  await local.deleteLocalReading(reading.id);
  await local.syncToLocal([{ id: 300, systolic: 120, diastolic: 80, created_at: '2025-01-01' }]);
  expect(await local.getAllReadings()).toEqual([]);
  expect(await local.getPendingDeletions()).toHaveLength(1);
  await local.completeDeletion(reading.id);
  expect(await local.getPendingDeletions()).toEqual([]);
});

test('failed schema migration rolls back existing data', async () => {
  database.exec('CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER, diastolic INTEGER); INSERT INTO readings VALUES (42,120,80)');
  const failing = { ...adapter, runAsync: async () => { throw new Error('disk full'); } };
  await expect(prepareLocalSchema(failing)).rejects.toThrow('disk full');
  expect(database.prepare('SELECT * FROM readings').all()).toHaveLength(1);
});
