const { findAccountByToken } = require('../db/accounts');
const { personDb } = require('../db/database');

/**
 * Exige "Authorization: Bearer <token>" e liga a requisição à conta da sessão.
 * As rotas só chegam às medições por req.db; sem passar por aqui, elas falham.
 */
function requireSession(isAllowed) {
  return async (req, res, next) => {
    try {
      const [, token] = /^Bearer +([\w-]{43})$/i.exec(req.headers.authorization || '') || [];
      const account = token ? await findAccountByToken(token) : null;
      if (!account || !isAllowed(account.email)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return res.status(401).json({ success: false, code: 'unauthorized', error: 'Sua sessão terminou. Entre de novo com o Google.' });
      }
      req.sessionToken = token;
      req.account = account;
      req.db = personDb(account.id);
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { requireSession };
