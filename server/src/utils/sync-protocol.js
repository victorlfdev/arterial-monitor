const { getSyncState } = require('../db/sync-state');
const { runQuery } = require('./db-helpers');
const { HttpError, asyncRoute, asObject } = require('./http');

const MAX_PAGE = 500;
const MAX_CHANGES = 100;

function integerParam(value, fallback, name) {
  if (value === undefined) return fallback;
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number)) throw new HttpError(400, `Parâmetro ${name} inválido.`);
  return number;
}

/** GET ?after=&limit= : linhas de `table` em ordem de revisão, incluindo as excluídas. */
const pullRoute = (table, toData = row => row) => asyncRoute(async (req, res) => {
  const after = integerParam(req.query.after, 0, 'after');
  const limit = Math.min(Math.max(integerParam(req.query.limit, MAX_PAGE, 'limit'), 1), MAX_PAGE);
  const { state, rows } = await req.db.read(async db => ({
    state: await getSyncState(db),
    rows: await runQuery(db, `SELECT * FROM ${table} WHERE revision > ? ORDER BY revision ASC LIMIT ?`, [after, limit + 1]),
  }));
  const data = rows.slice(0, limit);
  res.json({
    success: true,
    database_id: state.database_id,
    latest_revision: state.revision,
    data: data.map(toData),
    next: data.length ? data[data.length - 1].revision : after,
    has_more: rows.length > limit,
  });
});

/** POST { database_id, changes }: aplica o lote em uma transação e responde na mesma ordem. */
const pushRoute = applyChange => asyncRoute(async (req, res) => {
  const { database_id: expected = null, changes } = asObject(req.body);
  if (expected !== null && typeof expected !== 'string') throw new HttpError(400, 'O campo database_id é inválido.');
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) {
    throw new HttpError(400, `Envie uma lista changes com até ${MAX_CHANGES} itens.`);
  }
  const { databaseId, results } = await req.db.write(async db => {
    const { database_id: databaseId } = await getSyncState(db);
    if (expected !== null && expected !== databaseId) return { databaseId, results: null };
    const applied = [];
    for (const change of changes) applied.push(await applyChange(db, asObject(change)));
    return { databaseId, results: applied };
  });
  if (!results) {
    return res.status(409).json({
      success: false, code: 'database_changed', database_id: databaseId, error: 'O banco de dados do servidor mudou.',
    });
  }
  res.json({ success: true, database_id: databaseId, results });
});

module.exports = { pullRoute, pushRoute };
