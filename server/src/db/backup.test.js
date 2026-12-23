const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { once } = require('events');
const sqlite3 = require('sqlite3');
const { loadApp, signIn, GOOGLE_CLIENT_ID, cleanup, tempDir, upsert } = require('../../test/helpers');
const { createBackup, listBackups, openDatabase, closeDatabase } = require('./backup');
const { getSingle } = require('../utils/db-helpers');

const SERVER_DIR = path.resolve(__dirname, '..', '..');
afterEach(cleanup);

const add = api => api.post('/api/sync').send({ changes: [upsert()] });
const pause = key => ({ op: 'upsert', kind: 'pause', key, data: {} });
const addItem = (api, key) => api.post('/api/items').send({ changes: [pause(key)] });
const runScript = env => spawnSync('npm', ['run', '--silent', 'backup'], { cwd: SERVER_DIR, env: { ...process.env, ...env }, encoding: 'utf8' });

const allBackups = (dataDir, kind) => fs.readdirSync(path.join(dataDir, 'backups'))
  .flatMap(id => ['readings', 'contas'].flatMap(name => listBackups(path.join(dataDir, 'backups', id), kind, name)));

async function query(file, sql) {
  const copy = await openDatabase(file, sqlite3.OPEN_READONLY);
  try {
    return await getSingle(copy, sql);
  } finally {
    await closeDatabase(copy);
  }
}

test('npm run backup copies every account of the running server and keeps the newest files of each', async () => {
  const context = loadApp();
  const { dataDir } = context;
  const ana = await signIn(context);
  const bia = await signIn(context, 'bia@example.com');
  await add(ana.api);
  await add(bia.api);
  await add(bia.api);
  for (let i = 0; i < 3; i++) {
    const result = runScript({ DATA_DIR: dataDir, BACKUP_KEEP: '2' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  }
  for (const [{ db }, count] of [[ana, 1], [bia, 2]]) {
    const files = listBackups(db.backupDir, 'manual');
    expect(files).toHaveLength(2);
    expect(await query(files[1], 'SELECT COUNT(*) AS count FROM readings')).toEqual({ count });
    expect(await query(files[1], 'PRAGMA user_version')).toEqual({ user_version: 2 });
  }
  const accounts = listBackups(path.join(dataDir, 'backups', 'contas'), 'manual', 'contas');
  expect(accounts).toHaveLength(2);
  expect(await query(accounts[1], 'SELECT COUNT(*) AS count FROM accounts')).toEqual({ count: 2 });
  // Restaurar uma cópia antiga não pode reviver uma sessão encerrada.
  expect(await query(accounts[1], 'SELECT COUNT(*) AS count FROM sessions')).toEqual({ count: 0 });
  expect((await ana.api.get('/api/account')).status).toBe(200);
}, 30000);

test('npm run backup fails without creating a database when there is none', () => {
  const dataDir = tempDir();
  const result = runScript({ DATA_DIR: dataDir });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('falhou');
  expect(fs.readdirSync(dataDir)).toEqual([]);
  fs.rmSync(dataDir, { recursive: true });
}, 30000);

test('a broken database stops neither the manual nor the daily backup of the others', async () => {
  const context = loadApp();
  const ana = await signIn(context);
  const bia = await signIn(context, 'bia@example.com');
  await add(bia.api);
  fs.mkdirSync(path.dirname(ana.db.file), { recursive: true });
  fs.writeFileSync(ana.db.file, 'não é um banco'.repeat(100));

  const result = runScript({ DATA_DIR: context.dataDir });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(ana.account.id);
  expect(listBackups(ana.db.backupDir, 'manual')).toEqual([]);
  expect(listBackups(bia.db.backupDir, 'manual')).toHaveLength(1);

  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { backupAllIfDue } = require('../daily-backup');
  expect(await backupAllIfDue(1)).toHaveLength(2);
  expect(log.mock.calls.flat().join(' ')).toContain(ana.account.id);
  log.mockRestore();
  expect(listBackups(bia.db.backupDir, 'auto')).toHaveLength(1);
}, 30000);

test('a restored backup has another database_id, so phones resend what is missing', async () => {
  const context = loadApp();
  const { api, db } = await signIn(context);
  await add(api);
  const databaseId = async () => (await api.get('/api/sync')).body.database_id;
  const before = await databaseId();
  const file = await db.read(connection => createBackup(connection, db.backupDir, { kind: 'manual' }));
  expect(await databaseId()).toBe(before);

  await db.close();
  fs.copyFileSync(file, db.file);
  const res = await api.post('/api/sync').send({ database_id: before, changes: [upsert()] });
  expect(res.status).toBe(409);
  expect((await api.get('/api/sync')).body.data).toHaveLength(1);
});

test('a backup brings the items back, and phones notice that the database changed', async () => {
  const context = loadApp();
  const { api, db } = await signIn(context);
  await add(api);
  await addItem(api, '2026-01-02');
  const before = (await api.get('/api/items')).body;
  const file = await db.read(connection => createBackup(connection, db.backupDir, { kind: 'manual' }));
  await addItem(api, '2026-01-03');

  await db.close();
  fs.copyFileSync(file, db.file);
  const restored = (await api.get('/api/items')).body;
  expect(restored).toEqual({ ...before, database_id: expect.any(String) });
  expect(restored.database_id).not.toBe(before.database_id);
  const res = await api.post('/api/items').send({ database_id: before.database_id, changes: [pause('2026-01-03')] });
  expect(res.status).toBe(409);
  expect((await api.get('/api/items')).body.data).toHaveLength(1);
});

test('the daily backup also covers a person who has only items', async () => {
  const context = loadApp();
  const { api, db } = await signIn(context);
  await addItem(api, '2026-01-02');
  const { backupAllIfDue } = require('../daily-backup');
  const [, file] = await backupAllIfDue(1);
  expect(path.dirname(file)).toBe(db.backupDir);
  expect(await query(file, 'SELECT kind, key, data FROM items')).toEqual({ kind: 'pause', key: '2026-01-02', data: '{}' });
});

test('the daily backup runs once a day per account, skips empty databases and prunes only its own kind', async () => {
  const context = loadApp();
  const { backupAllIfDue } = require('../daily-backup');
  expect(await backupAllIfDue(1)).toEqual([]);
  const ana = await signIn(context);
  const bia = await signIn(context, 'bia@example.com');
  const [accounts, ...others] = await backupAllIfDue(1);
  expect(path.basename(accounts)).toMatch(/^contas-auto-/);
  expect(others).toEqual([]);
  // Bia nunca sincronizou: a cópia não cria o banco dela.
  expect(fs.existsSync(bia.db.file)).toBe(false);

  await ana.api.get('/api/sync');
  expect(await backupAllIfDue(1)).toEqual([]);
  fs.writeFileSync(path.join(ana.db.backupDir, 'readings-antes-da-migracao-v0-2020.db'), 'x');
  await add(ana.api);
  const [first] = await backupAllIfDue(1);
  expect(path.dirname(first)).toBe(ana.db.backupDir);
  await add(bia.api);
  const [ofBia, ...none] = await backupAllIfDue(1);
  expect([path.dirname(ofBia), none]).toEqual([bia.db.backupDir, []]);

  const yesterday = new Date(Date.now() - 25 * 3600000);
  fs.utimesSync(first, yesterday, yesterday);
  const [second] = await backupAllIfDue(1);
  expect(listBackups(ana.db.backupDir, 'auto')).toEqual([second]);
  expect(listBackups(ana.db.backupDir, 'antes-da-migracao-v0')).toHaveLength(1);
  expect(listBackups(bia.db.backupDir, 'auto')).toEqual([ofBia]);
});

describe('process', () => {
  async function startServer(env) {
    const child = spawn(process.execPath, ['src/index.js'], { cwd: SERVER_DIR, env: { ...process.env, GOOGLE_CLIENT_ID, ALLOWED_EMAILS: 'ana@example.com', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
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

  test.each([['true', 2], ['false', 0]])('BACKUP_DAILY=%s, starts and closes cleanly', async (BACKUP_DAILY, expected) => {
    const seeded = loadApp();
    const { api, token, account } = await signIn(seeded);
    await add(api);
    await seeded.database.closeAll();
    const PORT = String(20000 + Math.floor(Math.random() * 20000));
    const { child, closed, output } = await startServer({ DATA_DIR: seeded.dataDir, PORT, BACKUP_DAILY });
    expect(output()).toContain('ouvindo');
    expect((await fetch(`http://127.0.0.1:${PORT}/health`)).status).toBe(200);
    const res = await fetch(`http://127.0.0.1:${PORT}/api/sync`, { headers: { Authorization: `Bearer ${token}` } });
    expect((await res.json()).data).toHaveLength(1);
    child.kill('SIGTERM');
    expect(await closed).toEqual([0, null]);
    expect(allBackups(seeded.dataDir, 'auto')).toHaveLength(expected);
    expect(fs.readdirSync(seeded.dataDir).sort()).toEqual(['backups', 'contas.db', 'pessoas']);
    expect(fs.readdirSync(path.join(seeded.dataDir, 'pessoas', account.id))).toEqual(['readings.db']);
  }, 20000);

  test.each([
    [{ GOOGLE_CLIENT_ID: '' }, 'GOOGLE_CLIENT_ID não está definido'],
    [{ GOOGLE_CLIENT_ID: 'meu-projeto' }, 'GOOGLE_CLIENT_ID é inválido'],
    [{ ALLOWED_EMAILS: ' , ' }, 'ALLOWED_EMAILS não está definido'],
    [{ ALLOWED_EMAILS: 'ana@example.com, bia' }, 'o item 2 não é um e-mail'],
    [{ ALLOWED_EMAILS: 'ana@example.com;bia@example.com' }, 'o item 1 não é um e-mail'],
  ])('refuses to start with %j', async (env, reason) => {
    const dataDir = tempDir();
    const { closed, output } = await startServer({ DATA_DIR: dataDir, PORT: '0', ...env });
    expect(await closed).toEqual([1, null]);
    expect(output()).toContain(reason);
    expect(output()).not.toContain('example.com');
    expect(fs.readdirSync(dataDir)).toEqual([]);
    fs.rmSync(dataDir, { recursive: true });
  });

  test('exits with an error when the database cannot be opened', async () => {
    const dataDir = tempDir();
    fs.writeFileSync(path.join(dataDir, 'contas.db'), 'não é um banco'.repeat(100));
    const { closed, output } = await startServer({ DATA_DIR: dataDir, PORT: '0' });
    expect(await closed).toEqual([1, null]);
    expect(output()).toContain('O servidor não pôde iniciar');
    fs.rmSync(dataDir, { recursive: true });
  });
});
