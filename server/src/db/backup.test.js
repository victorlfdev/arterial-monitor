const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { once } = require('events');
const sqlite3 = require('sqlite3');
const request = require('supertest');
const { loadApp, cleanup, tempDir, upsert } = require('../../test/helpers');
const { createBackup, listBackups, openDatabase, closeDatabase } = require('./backup');
const { getSingle } = require('../utils/db-helpers');

const SERVER_DIR = path.resolve(__dirname, '..', '..');
afterEach(cleanup);

const add = app => request(app).post('/api/sync').send({ changes: [upsert()] });
const runScript = env => spawnSync('npm', ['run', '--silent', 'backup'], { cwd: SERVER_DIR, env: { ...process.env, ...env }, encoding: 'utf8' });

test('npm run backup copies the running database and keeps the newest files', async () => {
  const { app, dataDir } = loadApp();
  await add(app);
  for (let i = 0; i < 3; i++) {
    const result = runScript({ DATA_DIR: dataDir, BACKUP_KEEP: '2' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  }
  const files = listBackups(path.join(dataDir, 'backups'), 'manual');
  expect(files).toHaveLength(2);
  const copy = await openDatabase(files[1], sqlite3.OPEN_READONLY);
  expect((await getSingle(copy, 'SELECT COUNT(*) AS count FROM readings')).count).toBe(1);
  expect(await getSingle(copy, 'PRAGMA user_version')).toEqual({ user_version: 1 });
  await closeDatabase(copy);
}, 30000);

test('npm run backup fails without creating a database when there is none', () => {
  const dataDir = tempDir();
  const result = runScript({ DATA_DIR: dataDir });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('falhou');
  expect(fs.readdirSync(dataDir)).toEqual([]);
  fs.rmSync(dataDir, { recursive: true });
}, 30000);

test('a restored backup has another database_id, so phones resend what is missing', async () => {
  const original = loadApp();
  await add(original.app);
  const before = (await request(original.app).get('/health')).body.database_id;
  const file = await original.database.exclusiveDb(db => createBackup(db, original.database.BACKUP_DIR, { kind: 'manual' }));
  expect((await request(original.app).get('/health')).body.database_id).toBe(before);

  const dataDir = tempDir();
  fs.copyFileSync(file, path.join(dataDir, 'readings.db'));
  const { app } = loadApp({ DATA_DIR: dataDir });
  const res = await request(app).post('/api/sync').send({ database_id: before, changes: [upsert()] });
  expect(res.status).toBe(409);
  expect((await request(app).get('/api/sync')).body.data).toHaveLength(1);
});

test('the daily backup runs once a day, skips an empty database and prunes only its own kind', async () => {
  const { app, dataDir, database } = loadApp();
  const { backupIfDue } = require('../daily-backup');
  const dir = path.join(dataDir, 'backups');
  expect(await backupIfDue(1)).toBeNull();
  await database.getDb();
  fs.writeFileSync(path.join(dir, 'readings-antes-da-migracao-v0-2020.db'), 'x');
  await add(app);
  const first = await backupIfDue(1);
  expect(fs.existsSync(first)).toBe(true);
  expect(await backupIfDue(1)).toBeNull();
  const yesterday = new Date(Date.now() - 25 * 3600000);
  fs.utimesSync(first, yesterday, yesterday);
  const second = await backupIfDue(1);
  expect(listBackups(dir, 'auto')).toEqual([second]);
  expect(listBackups(dir, 'antes-da-migracao-v0')).toHaveLength(1);
});

describe('process', () => {
  async function startServer(env) {
    const child = spawn(process.execPath, ['src/index.js'], { cwd: SERVER_DIR, env: { ...process.env, API_TOKEN: 'a'.repeat(32), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const closed = once(child, 'close');
    await new Promise(resolve => {
      const collect = chunk => { output += chunk; if (/ouvindo/.test(output)) resolve(); };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);
      child.on('close', resolve);
    });
    return { child, closed, output: () => output };
  }

  test.each([['true', 1], ['false', 0]])('BACKUP_DAILY=%s, starts and closes cleanly', async (BACKUP_DAILY, expected) => {
    const seeded = loadApp();
    await add(seeded.app);
    await seeded.database.closeDb();
    const PORT = String(20000 + Math.floor(Math.random() * 20000));
    const { child, closed, output } = await startServer({ DATA_DIR: seeded.dataDir, PORT, BACKUP_DAILY });
    expect(output()).toContain('ouvindo');
    expect((await fetch(`http://127.0.0.1:${PORT}/health`)).status).toBe(200);
    child.kill('SIGTERM');
    expect(await closed).toEqual([0, null]);
    expect(listBackups(path.join(seeded.dataDir, 'backups'), 'auto')).toHaveLength(expected);
    expect(fs.readdirSync(seeded.dataDir).sort()).toEqual(['backups', 'readings.db']);
  }, 20000);

  test.each([
    ['', 'não está definido'], ['a'.repeat(31), 'curto demais'], ['código '.repeat(6), 'espaços nem acentos'],
  ])('refuses to start with the token "%s"', async (API_TOKEN, reason) => {
    const dataDir = tempDir();
    const { closed, output } = await startServer({ DATA_DIR: dataDir, PORT: '0', API_TOKEN });
    expect(await closed).toEqual([1, null]);
    expect(output()).toContain(reason);
    if (API_TOKEN) expect(output()).not.toContain(API_TOKEN.trim());
    expect(fs.readdirSync(dataDir)).toEqual([]);
    fs.rmSync(dataDir, { recursive: true });
  });

  test('exits with an error when the database cannot be opened', async () => {
    const dataDir = tempDir();
    fs.writeFileSync(path.join(dataDir, 'readings.db'), 'não é um banco'.repeat(100));
    const { closed, output } = await startServer({ DATA_DIR: dataDir, PORT: '0' });
    expect(await closed).toEqual([1, null]);
    expect(output()).toContain('O servidor não pôde iniciar');
    fs.rmSync(dataDir, { recursive: true });
  });
});
