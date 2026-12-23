const express = require('express');
const { exclusiveDb, writeDb } = require('../db/database');
const { findByClientId, findActive, insertReading, updateReading, deleteReading } = require('../db/readings');
const { runQuery, getSingle } = require('../utils/db-helpers');
const { parseTimestamp, isDateOnly, DAY_MS } = require('../utils/dates');
const { HttpError, asyncRoute, asObject } = require('../utils/http');
const { validateReading, validateReadingUpdate, normalizeReading } = require('../utils/validation');

const router = express.Router();
const SORT_COLUMNS = ['created_at', 'systolic', 'diastolic'];

function parseFilterDate(value, name) {
  const date = parseTimestamp(value);
  if (!date) throw new HttpError(400, `Data inválida em ${name}. Use AAAA-MM-DD ou o formato ISO 8601.`);
  return date;
}

/** Condições comuns à lista e às estatísticas. Datas gravadas são ISO UTC, então a comparação de texto vale. */
function baseFilters({ date_from, date_to }) {
  const clauses = ['deleted_at IS NULL'];
  const params = [];
  if (date_from) {
    clauses.push('created_at >= ?');
    params.push(parseFilterDate(date_from, 'date_from').toISOString());
  }
  if (date_to) {
    const date = parseFilterDate(date_to, 'date_to');
    const wholeDay = isDateOnly(date_to);
    clauses.push(wholeDay ? 'created_at < ?' : 'created_at <= ?');
    params.push((wholeDay ? new Date(date.getTime() + DAY_MS) : date).toISOString());
  }
  return { clauses, params };
}

async function findOr404(db, id) {
  const reading = await findActive(db, id);
  if (!reading) throw new HttpError(404, 'Medição não encontrada.');
  return reading;
}

function assertValid(validation) {
  if (!validation.valid) throw new HttpError(400, validation.error);
}

// GET /api/readings
router.get('/', asyncRoute(async (req, res) => {
  const { limit, order = 'desc', medication_name, arm, sort_by, since, offset, after_id } = req.query;
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 1000);
  const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);
  const { clauses, params } = baseFilters(req.query);

  if (after_id !== undefined) {
    const cursor = Number(after_id);
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new HttpError(400, 'Cursor de medições inválido.');
    clauses.push('id > ?');
    params.push(cursor);
  }
  if (since) {
    clauses.push('updated_at >= ?');
    params.push(parseFilterDate(since, 'since').toISOString());
  }
  for (const [column, value] of Object.entries({ medication_name, arm })) {
    if (!value) continue;
    if (typeof value !== 'string') throw new HttpError(400, `Filtro ${column} inválido.`);
    clauses.push(`${column} = ?`);
    params.push(value);
  }

  const direction = order === 'asc' ? 'ASC' : 'DESC';
  let column = SORT_COLUMNS.includes(order) ? order : 'created_at';
  if (sort_by) column = SORT_COLUMNS.includes(sort_by) ? sort_by : 'systolic';
  const orderBy = after_id !== undefined ? 'id ASC' : `${column} ${direction}, id DESC`;

  const data = await exclusiveDb(db => runQuery(db,
    `SELECT * FROM readings WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, parsedLimit, parsedOffset]));
  res.json({ success: true, data, count: data.length });
}));

// GET /api/readings/stats
router.get('/stats', asyncRoute(async (req, res) => {
  const { clauses, params } = baseFilters(req.query);
  const columns = ['systolic', 'diastolic', 'heart_rate'];
  const row = await exclusiveDb(db => getSingle(db, `SELECT COUNT(*) AS count, ${columns.map(name =>
    `ROUND(AVG(${name}), 1) AS avg_${name}, MIN(${name}) AS min_${name}, MAX(${name}) AS max_${name}`).join(', ')}
    FROM readings WHERE ${clauses.join(' AND ')}`, params));
  const data = { count: row.count };
  for (const name of columns) data[name] = { avg: row[`avg_${name}`], min: row[`min_${name}`], max: row[`max_${name}`] };
  res.json({ success: true, data });
}));

// GET /api/readings/:id
router.get('/:id', asyncRoute(async (req, res) => {
  res.json({ success: true, data: await exclusiveDb(db => findOr404(db, req.params.id)) });
}));

// POST /api/readings
router.post('/', asyncRoute(async (req, res) => {
  const body = asObject(req.body);
  assertValid(validateReading(body));
  const { created, reading } = await writeDb(async db => {
    // O client_id torna seguro repetir um envio cuja resposta se perdeu. Uma medição
    // excluída volta com deleted_at preenchido: reenviar não desfaz a exclusão.
    const existing = body.client_id && await findByClientId(db, body.client_id);
    if (existing) return { created: false, reading: existing };
    return { created: true, reading: await insertReading(db, normalizeReading(body), body.client_id || undefined) };
  });
  res.status(created ? 201 : 200).json({ success: true, data: reading });
}));

// PUT /api/readings/:id
router.put('/:id', asyncRoute(async (req, res) => {
  const body = asObject(req.body);
  const data = await writeDb(async db => {
    const reading = await findOr404(db, req.params.id);
    assertValid(validateReadingUpdate(body, reading));
    const fields = normalizeReading(body);
    if (Object.keys(fields).length === 0) throw new HttpError(400, 'Nenhum campo para atualizar.');
    return updateReading(db, reading.id, fields);
  });
  res.json({ success: true, data });
}));

// DELETE /api/readings/:id
router.delete('/:id', asyncRoute(async (req, res) => {
  await writeDb(async db => deleteReading(db, (await findOr404(db, req.params.id)).id));
  res.json({ success: true, message: 'Medição excluída.' });
}));

module.exports = router;
