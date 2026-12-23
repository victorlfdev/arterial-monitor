const { OAuth2Client } = require('google-auth-library');
const { HttpError } = require('./utils/http');

const KEYS_TIMEOUT_MS = 8000;

const invalidToken = () => new HttpError(401, 'O Google não confirmou o seu login. Tente entrar de novo.', 'invalid_google_token');

/** Devolve a função que confere um ID token do Google e extrai { sub, email, name }. */
function createGoogleVerifier(clientId) {
  const client = new OAuth2Client({ clientId, transporterOptions: { timeout: 5000 } });

  // Separado da conferência do token para distinguir falha de rede (503) de token ruim (401).
  async function getKeys() {
    let timer;
    try {
      const { certs } = await Promise.race([
        client.getFederatedSignonCertsAsync(),
        // A biblioteca repete tentativas; o celular não pode esperar por todas.
        new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('tempo esgotado')), KEYS_TIMEOUT_MS); }),
      ]);
      if (!certs || typeof certs !== 'object' || Object.keys(certs).length === 0) throw new Error('resposta sem chaves');
      return certs;
    } catch (error) {
      console.error(`Não foi possível obter as chaves do Google: ${error.message}`);
      throw new HttpError(503, 'O servidor não conseguiu falar com o Google. Tente de novo em alguns minutos.', 'google_unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  return async idToken => {
    const certs = await getKeys();
    let payload;
    try {
      payload = (await client.verifySignedJwtWithCertsAsync(idToken, certs, clientId, client.issuers)).getPayload();
    } catch {
      // A mensagem da biblioteca traz o token inteiro: não pode ir para o log.
      throw invalidToken();
    }
    const { sub, email, email_verified: verified, name } = payload;
    if (typeof sub !== 'string' || !sub || typeof email !== 'string' || !email || verified !== true) throw invalidToken();
    return { sub, email, name: typeof name === 'string' && name.trim() ? name.trim() : null };
  };
}

module.exports = { createGoogleVerifier };
