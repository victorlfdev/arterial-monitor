const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('node:crypto');

const initialEnv = { ...process.env };
const opened = [];

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bp-api-'));

/** Carrega o app real de src/index.js com banco e variáveis próprios. */
function loadApp(env = {}) {
  const dataDir = env.DATA_DIR || tempDir();
  Object.assign(process.env, {
    API_TOKEN: '', CORS_ORIGINS: '', TRUST_PROXY: '', BACKUP_KEEP: '', RATE_LIMIT_WINDOW_MS: '', RATE_LIMIT_MAX_REQUESTS: '100000',
    ...env, DATA_DIR: dataDir,
  });
  jest.resetModules();
  const app = require('../src/index');
  const database = require('../src/db/database');
  const context = { app, database, dataDir };
  opened.push(context);
  return context;
}

async function cleanup() {
  for (const { database, dataDir } of opened.splice(0)) {
    await database.closeDb().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  process.env = { ...initialEnv };
}

const upsert = (reading, extra = {}) => ({
  op: 'upsert', client_id: randomUUID(), base_revision: null, reading: { systolic: 120, diastolic: 80, ...reading }, ...extra,
});

module.exports = { loadApp, cleanup, tempDir, upsert };
