require('dotenv').config({ quiet: true });
const sqlite3 = require('sqlite3');
const { listAccounts } = require('../db/accounts');
const { openDatabase, closeDatabase } = require('../db/backup');
const { accountsDb } = require('../db/database');

// Mostra de quem é cada pasta de pessoas/ e backups/. Não cria nem altera nada.
async function main() {
  const db = await openDatabase(accountsDb.file, sqlite3.OPEN_READWRITE);
  try {
    for (const { id, email, name } of await listAccounts(db)) console.log([id, email, name].filter(Boolean).join('  '));
  } finally {
    await closeDatabase(db);
  }
}

main().catch(error => {
  console.error(`Não foi possível ler ${accountsDb.file}: ${error.message}`);
  process.exitCode = 1;
});
