const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('node:crypto');
const request = require('supertest');

const initialEnv = { ...process.env };
const opened = [];
const GOOGLE_CLIENT_ID = '123-teste.apps.googleusercontent.com';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bp-api-'));

/** Carrega o app real de src/index.js com banco e variáveis próprios. */
function loadApp(env = {}) {
  const dataDir = env.DATA_DIR || tempDir();
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID, ALLOWED_EMAILS: 'ana@example.com, bia@example.com', CORS_ORIGINS: '', TRUST_PROXY: '', BACKUP_KEEP: '', RATE_LIMIT_WINDOW_MS: '', RATE_LIMIT_MAX_REQUESTS: '100000',
    ...env, DATA_DIR: dataDir,
  });
  jest.resetModules();
  const app = require('../src/index');
  const database = require('../src/db/database');
  const context = { app, database, dataDir };
  opened.push(context);
  return context;
}

/** Abre uma sessão sem o Google. `api` é o supertest já com o token; `db` é o banco da pessoa. */
async function signIn({ app, database }, email = 'ana@example.com') {
  // Já aponta para os módulos do último loadApp.
  const { token, account } = await require('../src/db/accounts').signIn({ sub: `teste:${email}`, email });
  const api = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(method =>
    [method, url => request(app)[method](url).set('Authorization', `Bearer ${token}`)]));
  return { api, token, account, db: database.personDb(account.id) };
}

async function cleanup() {
  for (const { database, dataDir } of opened.splice(0)) {
    await database.closeAll().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  process.env = { ...initialEnv };
}

const upsert = (reading, extra = {}) => ({
  op: 'upsert', client_id: randomUUID(), base_revision: null, reading: { systolic: 120, diastolic: 80, ...reading }, ...extra,
});

module.exports = { GOOGLE_CLIENT_ID, loadApp, signIn, cleanup, tempDir, upsert };
