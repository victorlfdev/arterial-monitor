const express = require('express');
const { normalizeEmail } = require('../config');
const { listFamily, invite, updateLink, acceptLink, deleteLink, getSummary } = require('../db/family');
const { HttpError, asyncRoute, asObject } = require('../utils/http');

function readShares(body) {
  const { share_names: shareNames, share_readings: shareReadings } = body;
  for (const [name, value] of Object.entries({ share_names: shareNames, share_readings: shareReadings })) {
    if (value !== undefined && typeof value !== 'boolean') throw new HttpError(400, `O campo ${name} deve ser true ou false.`);
  }
  return { shareNames, shareReadings };
}

/** Quem não é parte do vínculo recebe sempre 404, igual a um id que não existe. */
function createFamilyRoutes(isAllowed) {
  const router = express.Router();

  // GET /api/family
  router.get('/', asyncRoute(async (req, res) => {
    res.json({ success: true, ...await listFamily(req.account, isAllowed) });
  }));

  // POST /api/family
  router.post('/', asyncRoute(async (req, res) => {
    const body = asObject(req.body);
    const { shareNames, shareReadings } = readShares(body);
    if (typeof body.email !== 'string' || !body.email.trim()) throw new HttpError(400, 'Informe o e-mail de quem vai acompanhar.');
    if (shareNames === undefined || shareReadings === undefined) throw new HttpError(400, 'Informe share_names e share_readings.');
    const email = normalizeEmail(body.email);
    if (email === normalizeEmail(req.account.email)) throw new HttpError(400, 'Este é o seu próprio e-mail. Informe o de outra pessoa.', 'own_email');
    if (!isAllowed(email)) {
      throw new HttpError(400, 'Este e-mail não está autorizado neste servidor. Peça a quem cuida dele para incluir a pessoa.', 'not_allowed');
    }
    const { created, link } = await invite(req.account, { email, shareNames, shareReadings });
    res.status(created ? 201 : 200).json({ success: true, link });
  }));

  // PATCH /api/family/:id
  router.patch('/:id', asyncRoute(async (req, res) => {
    const shares = readShares(asObject(req.body));
    if (shares.shareNames === undefined && shares.shareReadings === undefined) throw new HttpError(400, 'Nenhum campo para atualizar.');
    res.json({ success: true, link: await updateLink(req.account, req.params.id, shares) });
  }));

  // POST /api/family/:id/accept
  router.post('/:id/accept', asyncRoute(async (req, res) => {
    res.json({ success: true, link: await acceptLink(req.account, req.params.id, isAllowed) });
  }));

  // DELETE /api/family/:id
  router.delete('/:id', asyncRoute(async (req, res) => {
    await deleteLink(req.account, req.params.id);
    res.json({ success: true });
  }));

  // GET /api/family/:id/summary
  router.get('/:id/summary', asyncRoute(async (req, res) => {
    res.json({ success: true, ...await getSummary(req.account, req.params.id, isAllowed) });
  }));

  return router;
}

module.exports = { createFamilyRoutes };
