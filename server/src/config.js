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

function loadConfig(env = process.env) {
  return {
    port: positiveInt(env.PORT, 3001),
    apiToken: (env.API_TOKEN || '').trim(),
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: trustProxy(env.TRUST_PROXY),
    rateLimitWindowMs: positiveInt(env.RATE_LIMIT_WINDOW_MS, 900000),
    rateLimitMaxRequests: positiveInt(env.RATE_LIMIT_MAX_REQUESTS, 600),
    backupDaily: !['false', '0', 'off', 'no'].includes((env.BACKUP_DAILY || '').trim().toLowerCase()),
    backupKeep: positiveInt(env.BACKUP_KEEP, 14),
  };
}

module.exports = { loadConfig };
