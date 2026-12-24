const fs = require('fs');
const { getSingle } = require('./utils/db-helpers');
const { listAccounts } = require('./db/accounts');
const { createBackup, isBackupDue } = require('./db/backup');
const { accountsDb, personDb } = require('./db/database');

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Faz a cópia do dia se a última tiver mais de 24 horas. Devolve o arquivo ou null. */
async function backupIfDue(database, keep) {
  const { name, file, backupDir, mainTables } = database;
  // Quem entrou e ainda não sincronizou não tem banco; a cópia não deve criá-lo.
  if (!fs.existsSync(file) || !isBackupDue(backupDir, name)) return null;
  return database.read(async db => {
    // Um banco vazio pode ser sinal de pasta trocada: não deixa cópias vazias expulsarem as boas.
    if (!await getSingle(db, mainTables.map(table => `SELECT 1 FROM ${table}`).join(' UNION ALL ') + ' LIMIT 1')) return null;
    return createBackup(db, backupDir, { name, kind: 'auto', keep });
  });
}

/** Copia contas.db e o banco de cada conta. A falha de um não impede os outros. */
async function backupAllIfDue(keep, { isStopped = () => false } = {}) {
  const accounts = await accountsDb.read(listAccounts);
  const files = [];
  for (const database of [accountsDb, ...accounts.map(({ id }) => personDb(id))]) {
    if (isStopped()) break;
    try {
      const file = await backupIfDue(database, keep);
      if (file) files.push(file);
    } catch (error) {
      if (database.isRemoved()) continue;
      console.error(`O backup diário de ${database.file} falhou:`, error);
    }
  }
  return files;
}

/** Confere ao iniciar e a cada hora, para que reinícios não pulem dias. Devolve a função que para e espera a cópia em curso. */
function startDailyBackups(keep) {
  let stopped = false;
  let running = Promise.resolve();
  const check = () => {
    running = running.then(() => backupAllIfDue(keep, { isStopped: () => stopped }))
      .then(files => files.forEach(file => console.log(`Backup diário concluído: ${file}`)))
      .catch(error => console.error('O backup diário falhou:', error));
  };
  check();
  const timer = setInterval(check, CHECK_INTERVAL_MS);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
    return running;
  };
}

module.exports = { backupAllIfDue, startDailyBackups };
