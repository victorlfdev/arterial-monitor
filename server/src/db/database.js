const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3');
const { run, getSingle } = require('../utils/db-helpers');
const { MIGRATIONS, hasData } = require('./migrations');
const { createBackup, listBackups, openDatabase, closeDatabase } = require('./backup');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.resolve(__dirname, '..', '..', '..', 'data'));
const DB_PATH = path.join(DATA_DIR, 'readings.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const locks = new WeakMap();
let initPromise = null;

/**
 * Fila única por conexão. A conexão é compartilhada, então qualquer comando
 * fora da fila cairia dentro da transação aberta por outra requisição.
 */
function withLock(db, task) {
  const result = (locks.get(db) || Promise.resolve()).then(task);
  locks.set(db, result.catch(() => {}));
  return result;
}

async function runTransaction(db, task) {
  await run(db, 'BEGIN IMMEDIATE');
  try {
    const result = await task(db);
    await run(db, 'COMMIT');
    return result;
  } catch (error) {
    // Em erros graves o próprio SQLite já desfez a transação; o erro original é o que importa.
    await run(db, 'ROLLBACK').catch(() => {});
    throw error;
  }
}

/** Uso da conexão sem abrir transação (leituras e backup), nunca no meio da transação de outra requisição. */
async function exclusiveDb(task) {
  const db = await getDb();
  return withLock(db, () => task(db));
}

/** Escrita atômica. Responda ao cliente só depois que a promessa resolver (após o COMMIT). */
async function writeDb(task) {
  const db = await getDb();
  return withLock(db, () => runTransaction(db, task));
}

async function migrate(db, { backupDir, migrations }) {
  const { user_version: version } = await getSingle(db, 'PRAGMA user_version');
  if (version > migrations.length) {
    throw new Error(`O banco é da versão ${version}, mais nova que este servidor (${migrations.length}). Atualize o servidor.`);
  }
  if (version === migrations.length) return;

  const kind = `antes-da-migracao-v${version}`;
  const backup = backupDir && await hasData(db) ? await createBackup(db, backupDir, { kind }) : null;
  if (backup) console.log(`Cópia de segurança antes da migração: ${backup}`);
  try {
    await runTransaction(db, async () => {
      for (let next = version; next < migrations.length; next++) await migrations[next](db);
      await run(db, `PRAGMA user_version = ${migrations.length}`);
    });
  } catch (error) {
    // O banco ficou como estava. Guarda só a primeira cópia para reinícios em série não encherem o disco.
    if (backup && listBackups(backupDir, kind).length > 1) fs.rmSync(backup, { force: true });
    throw error;
  }
}

async function initDb(db, { backupDir = null, migrations = MIGRATIONS } = {}) {
  await run(db, 'PRAGMA busy_timeout = 5000');
  await run(db, 'PRAGMA journal_mode = WAL');
  // Uma medição confirmada ao celular precisa sobreviver a uma queda de energia.
  await run(db, 'PRAGMA synchronous = FULL');
  await run(db, 'PRAGMA foreign_keys = ON');
  await migrate(db, { backupDir, migrations });
  return db;
}

function assertWritable() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    for (const file of [DATA_DIR, BACKUP_DIR, DB_PATH, `${DB_PATH}-wal`, `${DB_PATH}-shm`]) {
      if (fs.existsSync(file)) fs.accessSync(file, fs.constants.R_OK | fs.constants.W_OK);
    }
  } catch (cause) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(cause.code)) throw cause;
    throw new Error(`Sem permissão de escrita na pasta de dados (${cause.path || DATA_DIR}). `
      + 'Com Docker, rode na pasta do projeto: sudo chown -R 1000:1000 ./data', { cause });
  }
}

function getDb() {
  if (!initPromise) {
    initPromise = (async () => {
      assertWritable();
      const db = await openDatabase(DB_PATH, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
      try {
        return await initDb(db, { backupDir: BACKUP_DIR });
      } catch (error) {
        await closeDatabase(db).catch(() => {});
        throw error;
      }
    })().catch(error => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

/** Espera a fila terminar, grava o WAL no arquivo principal e fecha. */
async function closeDb() {
  const db = await initPromise?.catch(() => null);
  if (!db) return;
  await withLock(db, async () => {
    try {
      await run(db, 'PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      await closeDatabase(db);
      initPromise = null;
    }
  });
}

module.exports = { getDb, initDb, closeDb, exclusiveDb, writeDb, DB_PATH, BACKUP_DIR };
