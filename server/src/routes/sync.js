const express = require('express');
const { exclusiveDb, writeDb } = require('../db/database');
const { findByClientId, getSyncState, insertReading, updateReading, deleteReading } = require('../db/readings');
const { runQuery } = require('../utils/db-helpers');
const { HttpError, asyncRoute, asObject } = require('../utils/http');
const { isValidClientId, validateReading, validateReadingUpdate, normalizeReading } = require('../utils/validation');

const MAX_PAGE = 500;
const MAX_CHANGES = 100;
const router = express.Router();

function integerParam(value, fallback, name) {
  if (value === undefined) return fallback;
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number)) throw new HttpError(400, `Parâmetro ${name} inválido.`);
  return number;
}

// GET /api/sync?after=&limit=
router.get('/', asyncRoute(async (req, res) => {
  const after = integerParam(req.query.after, 0, 'after');
  const limit = Math.min(Math.max(integerParam(req.query.limit, MAX_PAGE, 'limit'), 1), MAX_PAGE);
  const { state, rows } = await exclusiveDb(async db => ({
    state: await getSyncState(db),
    rows: await runQuery(db, 'SELECT * FROM readings WHERE revision > ? ORDER BY revision ASC LIMIT ?', [after, limit + 1]),
  }));
  const data = rows.slice(0, limit);
  res.json({
    success: true,
    database_id: state.database_id,
    latest_revision: state.revision,
    data,
    next: data.length ? data[data.length - 1].revision : after,
    has_more: rows.length > limit,
  });
}));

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

async function applyChange(db, input) {
  const change = asObject(input);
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

// POST /api/sync
router.post('/', asyncRoute(async (req, res) => {
  const { database_id: expected = null, changes } = asObject(req.body);
  if (expected !== null && typeof expected !== 'string') throw new HttpError(400, 'O campo database_id é inválido.');
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) {
    throw new HttpError(400, `Envie uma lista changes com até ${MAX_CHANGES} itens.`);
  }
  const { databaseId, results } = await writeDb(async db => {
    const { database_id: databaseId } = await getSyncState(db);
    if (expected !== null && expected !== databaseId) return { databaseId, results: null };
    const applied = [];
    for (const change of changes) applied.push(await applyChange(db, change));
    return { databaseId, results: applied };
  });
  if (!results) {
    return res.status(409).json({
      success: false, code: 'database_changed', database_id: databaseId, error: 'O banco de dados do servidor mudou.',
    });
  }
  res.json({ success: true, database_id: databaseId, results });
}));

module.exports = router;
