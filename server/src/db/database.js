const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3');
const { run, getSingle } = require('../utils/db-helpers');
const { MIGRATIONS, ACCOUNT_MIGRATIONS, hasData } = require('./migrations');
const { createBackup, listBackups, openDatabase, closeDatabase } = require('./backup');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.resolve(__dirname, '..', '..', '..', 'data'));
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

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

async function migrate(db, { name, backupDir, migrations }) {
  const { user_version: version } = await getSingle(db, 'PRAGMA user_version');
  if (version > migrations.length) {
    throw new Error(`O banco é da versão ${version}, mais nova que este servidor (${migrations.length}). Atualize o servidor.`);
  }
  if (version === migrations.length) return;

  const kind = `antes-da-migracao-v${version}`;
  const backup = backupDir && await hasData(db) ? await createBackup(db, backupDir, { name, kind }) : null;
  if (backup) console.log(`Cópia de segurança antes da migração: ${backup}`);
  try {
    await runTransaction(db, async () => {
      for (let next = version; next < migrations.length; next++) await migrations[next](db);
      await run(db, `PRAGMA user_version = ${migrations.length}`);
    });
  } catch (error) {
    // O banco ficou como estava. Guarda só a primeira cópia para reinícios em série não encherem o disco.
    if (backup && listBackups(backupDir, kind, name).length > 1) fs.rmSync(backup, { force: true });
    throw error;
  }
}

async function initDb(db, { name = 'readings', backupDir = null, migrations = MIGRATIONS } = {}) {
  await run(db, 'PRAGMA busy_timeout = 5000');
  await run(db, 'PRAGMA journal_mode = WAL');
  // Uma medição confirmada ao celular precisa sobreviver a uma queda de energia.
  await run(db, 'PRAGMA synchronous = FULL');
  await run(db, 'PRAGMA foreign_keys = ON');
  await migrate(db, { name, backupDir, migrations });
  return db;
}

function assertWritable(file, backupDir) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });
    for (const item of [DATA_DIR, path.dirname(file), backupDir, file, `${file}-wal`, `${file}-shm`]) {
      if (fs.existsSync(item)) fs.accessSync(item, fs.constants.R_OK | fs.constants.W_OK);
    }
  } catch (cause) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(cause.code)) throw cause;
    throw new Error(`Sem permissão de escrita na pasta de dados (${cause.path || DATA_DIR}). `
      + 'Com Docker, rode na pasta do projeto: sudo chown -R 1000:1000 ./data', { cause });
  }
}

/** Um arquivo SQLite, aberto no primeiro uso e com uma só conexão. */
function createDatabase({ name, file, backupDir, migrations, mainTables }) {
  let opening = null;
  let queue = Promise.resolve();

  // A promessa é guardada antes de abrir: pedidos simultâneos recebem a mesma conexão.
  function getDb() {
    opening ??= (async () => {
      assertWritable(file, backupDir);
      const db = await openDatabase(file, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
      try {
        return await initDb(db, { name, backupDir, migrations });
      } catch (error) {
        await closeDatabase(db).catch(() => {});
        throw error;
      }
    })().catch(error => {
      opening = null;
      throw error;
    });
    return opening;
  }

  /**
   * Fila única por conexão. A conexão é compartilhada, então qualquer comando
   * fora da fila cairia dentro da transação aberta por outra requisição.
   */
  function withLock(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  return {
    name,
    file,
    backupDir,
    mainTables,
    getDb,

    /** Uso da conexão sem abrir transação (leituras e backup), nunca no meio da transação de outra requisição. */
    async read(task) {
      const db = await getDb();
      return withLock(() => task(db));
    },

    /** Escrita atômica. Responda ao cliente só depois que a promessa resolver (após o COMMIT). */
    async write(task) {
      const db = await getDb();
      return withLock(() => runTransaction(db, task));
    },

    /** Espera a fila terminar, grava o WAL no arquivo principal e fecha. */
    async close() {
      const db = await opening?.catch(() => null);
      if (!db) return;
      await withLock(async () => {
        try {
          await run(db, 'PRAGMA wal_checkpoint(TRUNCATE)');
        } finally {
          await closeDatabase(db);
          opening = null;
        }
      });
    },
  };
}

const accountsDb = createDatabase({
  name: 'contas',
  file: path.join(DATA_DIR, 'contas.db'),
  backupDir: path.join(BACKUP_DIR, 'contas'),
  migrations: ACCOUNT_MIGRATIONS,
  mainTables: ['accounts'],
});

const people = new Map();

/** Banco de uma conta: medições e itens. O id precisa vir de contas.db, nunca do que o cliente enviou. */
function personDb(accountId) {
  // O id vira nome de pasta: nada além de um UUID pode chegar ao caminho.
  if (typeof accountId !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(accountId)) {
    throw new Error('Identificador de conta inválido.');
  }
  if (!people.has(accountId)) {
    people.set(accountId, createDatabase({
      name: 'readings',
      file: path.join(DATA_DIR, 'pessoas', accountId, 'readings.db'),
      backupDir: path.join(BACKUP_DIR, accountId),
      migrations: MIGRATIONS,
      mainTables: ['readings', 'items'],
    }));
  }
  return people.get(accountId);
}

/** Fecha todos os bancos, mesmo que algum falhe. */
async function closeAll() {
  const results = await Promise.allSettled([...people.values(), accountsDb].map(database => database.close()));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw new AggregateError(errors, `${errors.length} banco(s) não fecharam corretamente.`);
}

module.exports = { initDb, accountsDb, personDb, closeAll };
