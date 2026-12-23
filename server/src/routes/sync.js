const express = require('express');
const { findByClientId, insertReading, updateReading, deleteReading } = require('../db/readings');
const { asObject } = require('../utils/http');
const { pullRoute, pushRoute } = require('../utils/sync-protocol');
const { isValidClientId, validateReading, validateReadingUpdate, normalizeReading } = require('../utils/validation');

const router = express.Router();

async function applyUpsert(db, change, existing) {
  const body = asObject(change.reading);
  const validation = existing ? validateReadingUpdate(body, existing) : validateReading({ ...body, client_id: change.client_id });
  if (!validation.valid) return { status: 'invalid', error: validation.error };
  const fields = normalizeReading(body);

  if (!existing) return { status: 'ok', reading: await insertReading(db, fields, change.client_id) };
  if (existing.deleted_at) {
    if (change.restore !== true) return { status: 'deleted', reading: existing };
    return { status: 'ok', reading: await updateReading(db, existing.id, fields) };
  }
  // Reenvio depois de uma resposta perdida: nada a gravar.
  if (Object.entries(fields).every(([name, value]) => existing[name] === value)) return { status: 'ok', reading: existing };
  if (change.base_revision !== existing.revision) return { status: 'conflict', reading: existing };
  return { status: 'ok', reading: await updateReading(db, existing.id, fields) };
}

async function applyDelete(db, existing) {
  if (!existing) return { status: 'ok' };
  return { status: 'ok', reading: existing.deleted_at ? existing : await deleteReading(db, existing.id) };
}

async function applyChange(db, change) {
  if (!isValidClientId(change.client_id)) {
    return { client_id: change.client_id ?? null, status: 'invalid', error: 'O identificador da medição é inválido.' };
  }
  const result = { client_id: change.client_id };
  if (change.base_revision != null && !Number.isSafeInteger(change.base_revision)) {
    return { ...result, status: 'invalid', error: 'A revisão de base é inválida.' };
  }
  if (change.op !== 'upsert' && change.op !== 'delete') {
    return { ...result, status: 'invalid', error: 'Operação desconhecida.' };
  }
  const existing = await findByClientId(db, change.client_id);
  return { ...result, ...(change.op === 'delete' ? await applyDelete(db, existing) : await applyUpsert(db, change, existing)) };
}

// GET /api/sync?after=&limit=
router.get('/', pullRoute('readings'));

// POST /api/sync
router.post('/', pushRoute(applyChange));

module.exports = router;
