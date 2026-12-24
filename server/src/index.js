require('dotenv').config({ quiet: true });
const { randomUUID } = require('node:crypto');
const express = require('express');
const cors = require('cors');
const { version } = require('../package.json');
const { loadConfig, configProblem, normalizeEmail } = require('./config');
const { purgeSessions } = require('./db/accounts');
const { accountsDb, closeAll } = require('./db/database');
const { startDailyBackups } = require('./daily-backup');
const { requireSession } = require('./middleware/auth');
const { createRateLimiter } = require('./middleware/rate-limit');
const { requestLog } = require('./middleware/request-log');
const { getSingle } = require('./utils/db-helpers');
const { DAY_MS } = require('./utils/dates');
const { HttpError } = require('./utils/http');
const { createAuthRoutes } = require('./routes/auth');
const accountRoutes = require('./routes/account');
const { createFamilyRoutes } = require('./routes/family');
const readingsRoutes = require('./routes/readings');
const medicationsRoutes = require('./routes/medications');
const syncRoutes = require('./routes/sync');
const itemsRoutes = require('./routes/items');

const config = loadConfig();
const isAllowed = email => config.allowedEmails.includes(normalizeEmail(email));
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

// Antes do limitador e da sessão: é usada pelo Docker e pelo teste de conexão do aplicativo.
app.get('/health', async (req, res) => {
  const timestamp = new Date().toISOString();
  try {
    await accountsDb.read(db => getSingle(db, 'SELECT 1 FROM accounts LIMIT 1'));
    res.json({ status: 'ok', timestamp });
  } catch (error) {
    console.error('Banco de dados indisponível:', error);
    res.status(503).json({ status: 'error', timestamp });
  }
});

app.use(createRateLimiter({ windowMs: config.rateLimitWindowMs, maxRequests: config.rateLimitMaxRequests }));
app.use('/api/auth', createAuthRoutes({ googleClientId: config.googleClientId, isAllowed }));
// Tudo o que vem depois em /api exige sessão e só enxerga o banco da conta dela.
// A única exceção é o resumo de /api/family, que confere o vínculo.
app.use('/api', requireSession(isAllowed));
// Um lote cheio (100 medições com textos no limite) passa de 1 MB.
app.use('/api/sync', express.json({ limit: '5mb' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api', accountRoutes);
app.use('/api/family', createFamilyRoutes(isAllowed));
app.use('/api/readings', readingsRoutes);
app.use('/api/medications', medicationsRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/items', itemsRoutes);

// Sem sessão, então não revela a versão nem as rotas.
app.get('/', (req, res) => {
  res.json({ name: 'BP API' });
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
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, ...(err.code && { code: err.code }), error: err.message });
  }
  const status = err.status || err.statusCode;
  if (status >= 400 && status < 500) {
    let error = 'Solicitação inválida.';
    if (err.type === 'entity.parse.failed') error = 'O conteúdo enviado não é um JSON válido.';
    else if (status === 413) error = 'O conteúdo enviado é grande demais.';
    return res.status(status).json({ success: false, error });
  }
  console.error(`Erro inesperado (${req.id}):`, err);
  res.status(500).json({ success: false, error: 'Ocorreu um erro inesperado no servidor.' });
});

async function start() {
  // Antes de abrir o banco: sem saber quem pode entrar, a API não pode atender ninguém.
  const problem = configProblem(config);
  if (problem) {
    console.error(`O servidor não pôde iniciar: ${problem}`);
    process.exit(1);
  }

  let server = null;
  let stopBackups = () => {};
  let cleanupTimer;
  let shuttingDown = false;

  async function shutdown(exitCode) {
    if (shuttingDown) return;
    shuttingDown = true;
    // O Docker espera 10 segundos antes de matar o processo.
    setTimeout(() => process.exit(1), 9000).unref();
    const backups = stopBackups();
    clearInterval(cleanupTimer);
    if (server) {
      setTimeout(() => server.closeAllConnections(), 4000).unref();
      await new Promise(resolve => server.close(resolve));
    }
    try {
      // Sem esperar, a cópia em curso abriria outros bancos depois do fechamento.
      await backups;
      await closeAll();
    } catch (error) {
      console.error('Não foi possível fechar os bancos corretamente:', error);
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
    await purgeSessions(isAllowed);
  } catch (error) {
    console.error(`O servidor não pôde iniciar: ${error.message}`);
    if (!error.cause) console.error(error);
    process.exit(1);
  }
  if (shuttingDown) return;

  server = app.listen(config.port, () => console.log(`BP API ${version} ouvindo na porta ${config.port}`));
  cleanupTimer = setInterval(() => {
    purgeSessions(isAllowed).catch(error => console.error('A limpeza de sessões falhou:', error));
  }, DAY_MS);
  cleanupTimer.unref();
  if (config.backupDaily) stopBackups = startDailyBackups(config.backupKeep);
}

if (require.main === module) start();

module.exports = app;
