const { run, getSingle } = require('../utils/db-helpers');

const getSyncState = db => getSingle(db, 'SELECT database_id, revision FROM sync_state');

/** Contador único do banco: medições e itens nunca repetem uma revisão. Use dentro de write(). */
async function nextRevision(db) {
  await run(db, 'UPDATE sync_state SET revision = revision + 1');
  return (await getSyncState(db)).revision;
}

module.exports = { getSyncState, nextRevision };
