const { randomUUID } = require('node:crypto');
const { run, getSingle, runInsert } = require('../utils/db-helpers');

// Todas as funções daqui que gravam devem rodar dentro de writeDb().

const findByClientId = (db, clientId) => getSingle(db, 'SELECT * FROM readings WHERE client_id = ?', [clientId]);
const findActive = (db, id) => getSingle(db, 'SELECT * FROM readings WHERE id = ? AND deleted_at IS NULL', [id]);
const getSyncState = db => getSingle(db, 'SELECT database_id, revision FROM sync_state');

async function nextRevision(db) {
  await run(db, 'UPDATE sync_state SET revision = revision + 1');
  return (await getSyncState(db)).revision;
}

async function writeFields(db, id, fields) {
  const values = { ...fields, revision: await nextRevision(db) };
  const columns = Object.keys(values);
  await run(db, `UPDATE readings SET ${columns.map(name => `${name} = ?`).join(', ')} WHERE id = ?`, [...Object.values(values), id]);
  return getSingle(db, 'SELECT * FROM readings WHERE id = ?', [id]);
}

async function insertReading(db, fields, clientId = randomUUID()) {
  const now = new Date().toISOString();
  const values = { created_at: now, ...fields, client_id: clientId, updated_at: now, revision: await nextRevision(db) };
  const columns = Object.keys(values);
  const id = await runInsert(db,
    `INSERT INTO readings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(values));
  return getSingle(db, 'SELECT * FROM readings WHERE id = ?', [id]);
}

/** Grava os campos enviados; também traz de volta uma medição excluída. */
const updateReading = (db, id, fields) =>
  writeFields(db, id, { ...fields, updated_at: new Date().toISOString(), deleted_at: null });

/** Marca como excluída sem apagar o conteúdo, para que os outros aparelhos saibam e seja possível desfazer. */
function deleteReading(db, id) {
  const now = new Date().toISOString();
  return writeFields(db, id, { updated_at: now, deleted_at: now });
}

module.exports = { findByClientId, findActive, getSyncState, insertReading, updateReading, deleteReading };
