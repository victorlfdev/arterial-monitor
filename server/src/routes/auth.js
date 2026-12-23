const express = require('express');
const { signIn } = require('../db/accounts');
const { createGoogleVerifier } = require('../google');
const { createRateLimiter } = require('../middleware/rate-limit');
const { HttpError, asyncRoute, asObject } = require('../utils/http');

const MAX_DEVICE_NAME_LENGTH = 80;

/** Única parte de /api que atende sem sessão. */
function createAuthRoutes({ googleClientId, isAllowed }) {
  const router = express.Router();
  const verify = createGoogleVerifier(googleClientId);

  // POST /api/auth/google
  router.post('/google', createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20 }), express.json({ limit: '16kb' }), asyncRoute(async (req, res) => {
    const { id_token: idToken, device_name: deviceName } = asObject(req.body);
    if (typeof idToken !== 'string' || !idToken) throw new HttpError(400, 'Falta o token de login do Google.');
    if (deviceName != null && (typeof deviceName !== 'string' || deviceName.length > MAX_DEVICE_NAME_LENGTH)) {
      throw new HttpError(400, `O nome do aparelho deve ser um texto de até ${MAX_DEVICE_NAME_LENGTH} caracteres.`);
    }
    const identity = await verify(idToken);
    if (!isAllowed(identity.email)) {
      throw new HttpError(403, 'Este e-mail não está autorizado neste servidor. Peça a quem cuida dele para incluir você.', 'not_allowed');
    }
    res.json({ success: true, ...await signIn({ ...identity, deviceName: deviceName?.trim() || null }) });
  }));

  return router;
}

module.exports = { createAuthRoutes };
