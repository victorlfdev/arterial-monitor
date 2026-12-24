require('dotenv').config({ quiet: true });
const fs = require('fs');
const sqlite3 = require('sqlite3');
const { loadConfig } = require('../config');
const { listAccounts } = require('../db/accounts');
const { createBackup, openDatabase, closeDatabase } = require('../db/backup');
const { accountsDb, personDb } = require('../db/database');
const { run } = require('../utils/db-helpers');

/** Abre uma conexão própria, sem criar nem migrar o banco: pode rodar com o servidor ligado. */
async function withConnection({ file }, task) {
  const db = await openDatabase(file, sqlite3.OPEN_READWRITE);
  try {
    await run(db, 'PRAGMA busy_timeout = 5000');
    return await task(db);
  } finally {
    await closeDatabase(db);
  }
}

function fail(database, error) {
  console.error(`O backup de ${database.file} falhou: ${error.message}`);
  process.exitCode = 1;
}

async function backup(database, keep) {
  try {
    const { name, backupDir } = database;
    const file = await withConnection(database, db => createBackup(db, backupDir, { name, kind: 'manual', keep }));
    // A conta pode ter sido excluída durante a cópia, que não pode sobrar. As outras cópias quem apaga é o servidor.
    if (database !== accountsDb && !fs.existsSync(database.file)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      console.log(`${database.file} foi excluído durante a cópia, que foi descartada.`);
      return;
    }
    console.log(`Backup concluído: ${file}`);
  } catch (error) {
    if (database !== accountsDb && !fs.existsSync(database.file)) {
      console.log(`${database.file} foi excluído antes da cópia.`);
      return;
    }
    fail(database, error);
  }
}

async function main() {
  const { backupKeep } = loadConfig();
  const accounts = await withConnection(accountsDb, listAccounts);
  await backup(accountsDb, backupKeep);
  for (const { id } of accounts) {
    const database = personDb(id);
    if (fs.existsSync(database.file)) await backup(database, backupKeep);
    else console.log(`A conta ${id} ainda não tem dados no servidor.`);
  }
}

main().catch(error => fail(accountsDb, error));
