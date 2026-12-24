const express = require('express');
const { normalizeEmail } = require('../config');
const { endSession, listSessions, endSessionById, deleteAccount } = require('../db/accounts');
const { HttpError, asyncRoute, asObject } = require('../utils/http');

const router = express.Router();

// GET /api/account
router.get('/account', (req, res) => {
  res.json({ success: true, account: req.account });
});

// DELETE /api/account
router.delete('/account', asyncRoute(async (req, res) => {
  const { email } = asObject(req.body);
  if (typeof email !== 'string' || normalizeEmail(email) !== normalizeEmail(req.account.email)) {
    throw new HttpError(400, 'O e-mail não é o desta conta. Confira e tente de novo.', 'email_mismatch');
  }
  await deleteAccount(req.account);
  res.json({ success: true });
}));

// GET /api/account/sessions
router.get('/account/sessions', asyncRoute(async (req, res) => {
  res.json({ success: true, sessions: await listSessions(req.account.id, req.sessionToken) });
}));

// DELETE /api/account/sessions/:id
router.delete('/account/sessions/:id', asyncRoute(async (req, res) => {
  if (!await endSessionById(req.account.id, req.params.id)) throw new HttpError(404, 'Sessão não encontrada.');
  res.json({ success: true });
}));

// POST /api/auth/logout
router.post('/auth/logout', asyncRoute(async (req, res) => {
  await endSession(req.sessionToken);
  res.json({ success: true });
}));

module.exports = router;
