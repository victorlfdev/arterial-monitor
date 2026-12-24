const express = require('express');
const { findItem, saveItem } = require('../db/items');
const { itemKeyError, itemDataError, serializeItem } = require('../utils/item-validation');
const { pullRoute, pushRoute } = require('../utils/sync-protocol');

const router = express.Router();

const toItem = ({ kind, key, data, updated_at, revision }) =>
  ({ kind, key, data: data === null ? null : JSON.parse(data), deleted: data === null, updated_at, revision });

/** Vale a última gravação que chega. O que já está igual não ganha revisão nova. */
async function applyChange(db, { op, kind, key, data }) {
  const result = { kind: kind ?? null, key: key ?? null };
  const error = op !== 'upsert' && op !== 'delete'
    ? 'Operação desconhecida.'
    : itemKeyError(kind, key) || (op === 'upsert' ? itemDataError(kind, data) : null);
  if (error) return { ...result, status: 'invalid', error };

  const existing = await findItem(db, kind, key);
  if (op === 'delete' && !existing) return { ...result, status: 'ok' };
  const content = op === 'delete' ? null : serializeItem(kind, data);
  const item = existing && existing.data === content ? existing : await saveItem(db, kind, key, content);
  // Um app anterior ao 2.2.0 não conhece `skip`: sem isto, desmarcar a dose nele traria de volta um pulo antigo.
  if (kind === 'dose' && content !== null && item !== existing) {
    const skip = await findItem(db, 'skip', key);
    if (skip && skip.data !== null) await saveItem(db, 'skip', key, null);
  }
  return { ...result, status: 'ok', item: toItem(item) };
}

// GET /api/items?after=&limit=
router.get('/', pullRoute('items', toItem));

// POST /api/items
router.post('/', pushRoute(applyChange));

module.exports = router;
