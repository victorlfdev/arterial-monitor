const { getSingle } = require('./utils/db-helpers');
const { createBackup, isBackupDue } = require('./db/backup');
const { exclusiveDb, BACKUP_DIR } = require('./db/database');

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Faz a cópia do dia se a última tiver mais de 24 horas. Devolve o arquivo ou null. */
async function backupIfDue(keep) {
  if (!isBackupDue(BACKUP_DIR)) return null;
  return exclusiveDb(async db => {
    // Um banco vazio pode ser sinal de pasta trocada: não deixa cópias vazias expulsarem as boas.
    if (!await getSingle(db, 'SELECT 1 FROM readings LIMIT 1')) return null;
    return createBackup(db, BACKUP_DIR, { kind: 'auto', keep });
  });
}

/** Confere ao iniciar e a cada hora, para que reinícios não pulem dias. Devolve a função que para. */
function startDailyBackups(keep) {
  const check = () => backupIfDue(keep)
    .then(file => file && console.log(`Backup diário concluído: ${file}`))
    .catch(error => console.error('O backup diário falhou:', error));
  check();
  const timer = setInterval(check, CHECK_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { backupIfDue, startDailyBackups };
