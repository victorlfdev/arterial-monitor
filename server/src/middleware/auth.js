const { createHash, timingSafeEqual } = require('node:crypto');

const digest = value => createHash('sha256').update(value).digest();

/** Exige "Authorization: Bearer <token>". Sem token, deixa passar: só nos testes, pois o servidor não inicia sem ele. */
function requireToken(token) {
  if (!token) return (req, res, next) => next();
  const expected = digest(token);
  return (req, res, next) => {
    const [, received] = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '') || [];
    if (received && timingSafeEqual(digest(received.trim()), expected)) return next();
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({ success: false, code: 'unauthorized', error: 'Código de acesso ausente ou incorreto.' });
  };
}

module.exports = { requireToken };
