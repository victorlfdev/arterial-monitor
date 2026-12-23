const { run, getSingle } = require('../utils/db-helpers');
const { nextRevision } = require('./sync-state');

const findItem = (db, kind, key) => getSingle(db, 'SELECT * FROM items WHERE kind = ? AND key = ?', [kind, key]);

/** Grava o item inteiro. `data` nulo é uma exclusão: fica só a marca, sem o conteúdo. Use dentro de write(). */
async function saveItem(db, kind, key, data) {
  await run(db, `INSERT INTO items (kind, key, data, updated_at, revision) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (kind, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, revision = excluded.revision`,
  [kind, key, data, new Date().toISOString(), await nextRevision(db)]);
  return findItem(db, kind, key);
}

module.exports = { findItem, saveItem };
