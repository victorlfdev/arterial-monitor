const express = require('express');
const { exclusiveDb, writeDb } = require('../db/database');
const { runQuery, getSingle, runInsert, run } = require('../utils/db-helpers');
const { HttpError, asyncRoute, asObject } = require('../utils/http');
const { MAX_MEDICATION_NAME_LENGTH } = require('../utils/validation');

const router = express.Router();

async function findMedication(db, id) {
  const medication = await getSingle(db, 'SELECT id, name, created_at FROM medications WHERE id = ?', [id]);
  if (!medication) throw new HttpError(404, 'Medicamento não encontrado.');
  return medication;
}

function readName(body) {
  const { name } = asObject(body);
  if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Informe o nome do medicamento.');
  if (name.trim().length > MAX_MEDICATION_NAME_LENGTH) {
    throw new HttpError(400, `O nome do medicamento deve ter no máximo ${MAX_MEDICATION_NAME_LENGTH} caracteres.`);
  }
  return name.trim();
}

// Comparação em JavaScript porque o NOCASE do SQLite ignora letras acentuadas.
const comparable = name => String(name).normalize('NFC').toLocaleLowerCase('pt-BR');

async function assertUnique(db, name, exceptId = null) {
  const others = await runQuery(db, 'SELECT id, name FROM medications');
  if (others.some(other => other.id !== exceptId && comparable(other.name) === comparable(name))) {
    throw new HttpError(409, 'Já existe um medicamento com esse nome.');
  }
}

// GET /api/medications
router.get('/', asyncRoute(async (req, res) => {
  const data = await exclusiveDb(db => runQuery(db, 'SELECT id, name, created_at FROM medications ORDER BY name ASC'));
  res.json({ success: true, data });
}));

// GET /api/medications/:id
router.get('/:id', asyncRoute(async (req, res) => {
  res.json({ success: true, data: await exclusiveDb(db => findMedication(db, req.params.id)) });
}));

// POST /api/medications
router.post('/', asyncRoute(async (req, res) => {
  const name = readName(req.body);
  const data = await writeDb(async db => {
    await assertUnique(db, name);
    return findMedication(db, await runInsert(db, 'INSERT INTO medications (name, created_at) VALUES (?, ?)', [name, new Date().toISOString()]));
  });
  res.status(201).json({ success: true, data });
}));

// PUT /api/medications/:id
router.put('/:id', asyncRoute(async (req, res) => {
  const data = await writeDb(async db => {
    const { id } = await findMedication(db, req.params.id);
    const name = readName(req.body);
    await assertUnique(db, name, id);
    await run(db, 'UPDATE medications SET name = ? WHERE id = ?', [name, id]);
    return findMedication(db, id);
  });
  res.json({ success: true, data });
}));

// DELETE /api/medications/:id
router.delete('/:id', asyncRoute(async (req, res) => {
  await writeDb(async db => {
    const { id } = await findMedication(db, req.params.id);
    await run(db, 'DELETE FROM medications WHERE id = ?', [id]);
  });
  res.json({ success: true, message: 'Medicamento excluído.' });
}));

module.exports = router;
