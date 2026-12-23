require('dotenv').config({ quiet: true });
const { randomUUID } = require('node:crypto');
const express = require('express');
const cors = require('cors');
const { version } = require('../package.json');
const { loadConfig } = require('./config');
const { getDb, closeDb } = require('./db/database');
const { getSyncState } = require('./db/readings');
const { startDailyBackups } = require('./daily-backup');
const { requireToken } = require('./middleware/auth');
const { createRateLimiter } = require('./middleware/rate-limit');
const { requestLog } = require('./middleware/request-log');
const { getSingle } = require('./utils/db-helpers');
const { HttpError } = require('./utils/http');
const readingsRoutes = require('./routes/readings');
const medicationsRoutes = require('./routes/medications');
const syncRoutes = require('./routes/sync');

const config = loadConfig();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use((req, res, next) => {
  const received = req.headers['x-request-id'];
  req.id = /^[\w-]{1,64}$/.test(received || '') ? received : randomUUID();
  res.setHeader('X-Request-ID', req.id);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
});

app.use(requestLog());
// Só navegadores usam CORS; o aplicativo no celular não depende disto.
app.use(cors({
  origin: config.corsOrigins.includes('*') ? '*' : config.corsOrigins.length > 0 && config.corsOrigins,
  exposedHeaders: ['Retry-After', 'X-Request-ID'],
}));

app.use((req, res, next) => {
  try {
    decodeURIComponent(req.path);
    next();
  } catch {
    res.status(400).json({ success: false, error: 'Endereço inválido.' });
  }
});

// Antes do limitador e do token: é usada pelo Docker e pelo teste de conexão do aplicativo.
app.get('/health', async (req, res) => {
  const timestamp = new Date().toISOString();
  try {
    const db = await getDb();
    await getSingle(db, 'SELECT 1');
    const { database_id } = await getSyncState(db);
    res.json({ status: 'ok', timestamp, database_id });
  } catch (error) {
    console.error('Banco de dados indisponível:', error);
    res.status(503).json({ status: 'error', timestamp });
  }
});

app.use(createRateLimiter({ windowMs: config.rateLimitWindowMs, maxRequests: config.rateLimitMaxRequests }));
app.use('/api', requireToken(config.apiToken));
// Um lote cheio (100 medições com textos no limite) passa de 1 MB.
app.use('/api/sync', express.json({ limit: '5mb' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api/readings', readingsRoutes);
app.use('/api/medications', medicationsRoutes);
app.use('/api/sync', syncRoutes);

const endpoints = {
  health: 'GET /health',
  readings: 'GET/POST /api/readings, GET/PUT/DELETE /api/readings/:id, GET /api/readings/stats',
  medications: 'GET/POST /api/medications, GET/PUT/DELETE /api/medications/:id',
  sync: 'GET/POST /api/sync',
};
app.get(['/', '/docs'], (req, res) => {
  res.json({ name: 'BP API', version, endpoints });
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Endereço não encontrado.' });
});

// O Express reconhece o tratador de erros pelos quatro parâmetros.
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode;
  if (status >= 400 && status < 500) {
    let error = 'Solicitação inválida.';
    if (err.type === 'entity.parse.failed') error = 'O conteúdo enviado não é um JSON válido.';
    else if (status === 413) error = 'O conteúdo enviado é grande demais.';
    else if (err instanceof HttpError) error = err.message;
    return res.status(status).json({ success: false, error });
  }
  console.error(`Erro inesperado (${req.id}):`, err);
  res.status(500).json({ success: false, error: 'Ocorreu um erro inesperado no servidor.' });
});

async function start() {
  let server = null;
  let stopBackups = () => {};
  let shuttingDown = false;

  async function shutdown(exitCode) {
    if (shuttingDown) return;
    shuttingDown = true;
    // O Docker espera 10 segundos antes de matar o processo.
    setTimeout(() => process.exit(1), 9000).unref();
    stopBackups();
    if (server) {
      setTimeout(() => server.closeAllConnections(), 4000).unref();
      await new Promise(resolve => server.close(resolve));
    }
    try {
      await closeDb();
    } catch (error) {
      console.error('Não foi possível fechar o banco corretamente:', error);
      exitCode = 1;
    }
    process.exit(exitCode);
  }

  process.on('uncaughtException', error => {
    console.error('Erro não tratado:', error);
    shutdown(1);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  try {
    await getDb();
  } catch (error) {
    console.error(`O servidor não pôde iniciar: ${error.message}`);
    if (!error.cause) console.error(error);
    process.exit(1);
  }
  if (shuttingDown) return;

  if (!config.apiToken) {
    console.warn('AVISO: API_TOKEN não está definido. Qualquer pessoa com acesso a esta rede pode ler e alterar as medições.');
  }
  server = app.listen(config.port, () => console.log(`BP API ${version} ouvindo na porta ${config.port}`));
  if (config.backupDaily) stopBackups = startDailyBackups(config.backupKeep);
}

if (require.main === module) start();

module.exports = app;
