require('dotenv').config({ quiet: true });
const sqlite3 = require('sqlite3');
const { loadConfig } = require('../config');
const { createBackup, openDatabase, closeDatabase } = require('../db/backup');
const { DB_PATH, BACKUP_DIR } = require('../db/database');
const { run } = require('../utils/db-helpers');

// Pode rodar com o servidor ligado. Não cria nem migra o banco.
async function main() {
  const db = await openDatabase(DB_PATH, sqlite3.OPEN_READWRITE);
  try {
    await run(db, 'PRAGMA busy_timeout = 5000');
    const file = await createBackup(db, BACKUP_DIR, { kind: 'manual', keep: loadConfig().backupKeep });
    console.log(`Backup concluído: ${file}`);
  } finally {
    await closeDatabase(db);
  }
}

main().catch(error => {
  console.error(`O backup de ${DB_PATH} falhou: ${error.message}`);
  process.exitCode = 1;
});
