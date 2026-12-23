const express = require('express');
const { endSession } = require('../db/accounts');
const { asyncRoute } = require('../utils/http');

const router = express.Router();

// GET /api/account
router.get('/account', (req, res) => {
  res.json({ success: true, account: req.account });
});

// POST /api/auth/logout
router.post('/auth/logout', asyncRoute(async (req, res) => {
  await endSession(req.sessionToken);
  res.json({ success: true });
}));

module.exports = router;
