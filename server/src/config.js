function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

function list(value) {
  return (value || '').split(',').map(item => item.trim()).filter(Boolean);
}

// "true" vale por um proxy: confiar em todos permitiria forjar o IP do cliente.
function trustProxy(value) {
  const text = (value || '').trim();
  if (!text || text === 'false' || text === '0') return false;
  if (text === 'true') return 1;
  return /^\d+$/.test(text) ? Number(text) : text;
}

const normalizeEmail = email => email.trim().toLowerCase();

/** Explica o que falta para o login com Google funcionar, ou devolve null. Nunca repete os e-mails, que iriam para o log. */
function configProblem({ googleClientId, allowedEmails }) {
  if (!googleClientId) return 'GOOGLE_CLIENT_ID não está definido.';
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
    return 'GOOGLE_CLIENT_ID é inválido: use o ID do cliente OAuth do tipo Web, que termina em .apps.googleusercontent.com.';
  }
  if (allowedEmails.length === 0) return 'ALLOWED_EMAILS não está definido.';
  const wrong = allowedEmails.findIndex(email => !/^(?!')[^\s@"<>;]+@[^\s@"<>;']+\.[^\s@"<>;']+$/.test(email));
  if (wrong >= 0) return `ALLOWED_EMAILS é inválido: o item ${wrong + 1} não é um e-mail. Separe os e-mails por vírgula.`;
  return null;
}

function loadConfig(env = process.env) {
  return {
    port: positiveInt(env.PORT, 3001),
    googleClientId: (env.GOOGLE_CLIENT_ID || '').trim(),
    allowedEmails: list(env.ALLOWED_EMAILS).map(normalizeEmail),
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: trustProxy(env.TRUST_PROXY),
    rateLimitWindowMs: positiveInt(env.RATE_LIMIT_WINDOW_MS, 900000),
    rateLimitMaxRequests: positiveInt(env.RATE_LIMIT_MAX_REQUESTS, 600),
    backupDaily: !['false', '0', 'off', 'no'].includes((env.BACKUP_DAILY || '').trim().toLowerCase()),
    backupKeep: positiveInt(env.BACKUP_KEEP, 14),
  };
}

module.exports = { loadConfig, configProblem, normalizeEmail };
