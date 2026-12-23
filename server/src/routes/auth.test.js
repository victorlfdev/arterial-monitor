const { generateKeyPairSync, createSign } = require('node:crypto');
const request = require('supertest');
const { loadApp, signIn, cleanup, GOOGLE_CLIENT_ID } = require('../../test/helpers');

const newKeys = () => generateKeyPairSync('rsa', {
  modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const google = newKeys();
const stranger = newKeys();
const DAY = 24 * 60 * 60 * 1000;

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function idToken(claims = {}, { key = google.privateKey, header = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: 'RS256', kid: 'k1', ...header })}.${encode({
    iss: 'https://accounts.google.com', aud: GOOGLE_CLIENT_ID, sub: '1001', email: 'ana@example.com', email_verified: true,
    name: 'Ana', iat: now, exp: now + 3600, ...claims })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
}

let app;
let log;
let fetchKeys;
/** Carrega o app com as chaves do "Google" locais; o resto da conferência é o da biblioteca. */
function load(env) {
  const context = loadApp(env);
  fetchKeys = jest.spyOn(require('gaxios').Gaxios.prototype, 'request').mockResolvedValue({
    data: { k1: google.publicKey }, headers: new Headers({ 'cache-control': 'public, max-age=3600' }),
  });
  ({ app } = context);
  return context;
}
beforeEach(() => {
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
  load();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await cleanup();
});

const login = (token, extra = {}) => request(app).post('/api/auth/google').send({ id_token: token, ...extra });
const account = token => request(app).get('/api/account').set('Authorization', `Bearer ${token}`);

test('signs in with a Google token and opens a session', async () => {
  const res = await login(idToken(), { device_name: 'Celular da Ana' });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({
    success: true, token: expect.stringMatching(/^[\w-]{43}$/),
    account: { id: expect.stringMatching(/^[a-f\d-]{36}$/), email: 'ana@example.com', name: 'Ana' },
  });
  expect((await account(res.body.token)).body).toEqual({ success: true, account: res.body.account });
  await login(idToken());
  expect(fetchKeys).toHaveBeenCalledTimes(1);
});

test('the identity is the Google sub, not the e-mail', async () => {
  const first = (await login(idToken())).body.account;
  const renamed = (await login(idToken({ email: 'BIA@example.com', name: undefined }))).body.account;
  expect(renamed).toEqual({ id: first.id, email: 'BIA@example.com', name: null });
  const other = (await login(idToken({ sub: '2002', email: 'bia@example.com' }))).body.account;
  expect(other.id).not.toBe(first.id);
});

test.each([
  ['a signature from another key', () => idToken({}, { key: stranger.privateKey })],
  ['an unknown key id', () => idToken({}, { header: { kid: 'k2' } })],
  ['no signature', () => `${idToken({}, { header: { alg: 'none' } }).split('.').slice(0, 2).join('.')}.`],
  ['another audience', () => idToken({ aud: 'outro.apps.googleusercontent.com' })],
  ['another issuer', () => idToken({ iss: 'https://exemplo.com' })],
  ['an expired token', () => idToken({ iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 })],
  ['an unverified e-mail', () => idToken({ email_verified: false })],
  ['email_verified as text', () => idToken({ email_verified: 'true' })],
  ['no e-mail', () => idToken({ email: undefined })],
  ['no sub', () => idToken({ sub: undefined })],
  ['something that is not a JWT', () => 'abc'],
])('refuses %s', async (_, makeToken) => {
  const token = makeToken();
  const res = await login(token);
  expect(res.status).toBe(401);
  expect(res.body).toEqual({ success: false, code: 'invalid_google_token', error: expect.any(String) });
  expect(log).not.toHaveBeenCalled();
});

test('refuses an e-mail outside the list without creating an account', async () => {
  const res = await login(idToken({ email: 'estranho@example.com' }));
  expect(res.status).toBe(403);
  expect(res.body.code).toBe('not_allowed');
  const { accountsDb } = require('../db/database');
  expect(await accountsDb.read(require('../db/accounts').listAccounts)).toEqual([]);
});

test('is 503 when the Google keys cannot be fetched, and recovers', async () => {
  const token = idToken();
  fetchKeys.mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND'));
  const res = await login(token);
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ success: false, code: 'google_unavailable', error: expect.any(String) });
  expect(log.mock.calls.flat().join(' ')).not.toContain(token);
  fetchKeys.mockResolvedValueOnce({ data: '<html>portal</html>', headers: new Headers() });
  expect((await login(token)).status).toBe(503);
  expect((await login(token)).status).toBe(200);
});

test('refuses malformed bodies', async () => {
  for (const body of [{}, [], { id_token: 1 }, { id_token: '' }, { id_token: 'x', device_name: 1 }, { id_token: 'x', device_name: 'a'.repeat(81) }]) {
    expect((await request(app).post('/api/auth/google').send(body)).status).toBe(400);
  }
  expect((await login('a'.repeat(20000))).status).toBe(413);
  expect(fetchKeys).not.toHaveBeenCalled();
});

test('limits login attempts by IP without blocking the rest', async () => {
  const { api } = await signIn(load());
  for (let i = 0; i < 20; i++) expect((await login('abc')).status).toBe(401);
  const res = await login(idToken());
  expect(res.status).toBe(429);
  expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  expect((await api.get('/api/account')).status).toBe(200);
});

test('logout ends only the session in use', async () => {
  const [a, b] = [(await login(idToken())).body.token, (await login(idToken())).body.token];
  const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${a}`).send({});
  expect([res.status, res.body]).toEqual([200, { success: true }]);
  expect((await account(a)).body.code).toBe('unauthorized');
  expect((await account(b)).status).toBe(200);
  expect((await request(app).post('/api/auth/logout').send({})).status).toBe(401);
});

test('removing an e-mail from the list blocks its open sessions, for good', async () => {
  const before = load();
  const ana = await signIn(before);
  const bia = await signIn(before, 'bia@example.com');
  await before.database.closeAll();
  const restart = async ALLOWED_EMAILS => { load({ DATA_DIR: before.dataDir, ALLOWED_EMAILS }); };
  await restart(' BIA@Example.com ');
  expect((await account(ana.token)).body.code).toBe('unauthorized');
  expect((await account(bia.token)).status).toBe(200);
  // É o que o servidor faz ao iniciar.
  await require('../db/accounts').purgeSessions(email => email === 'bia@example.com');
  await require('../db/database').closeAll();
  await restart('ana@example.com,bia@example.com');
  expect((await account(ana.token)).status).toBe(401);
  expect((await account(bia.token)).status).toBe(200);
});

describe('session storage', () => {
  const row = db => db.read(connection => new Promise((resolve, reject) =>
    connection.get('SELECT * FROM sessions', (error, value) => (error ? reject(error) : resolve(value)))));

  test('keeps only the hash and records the use once a day', async () => {
    const context = load();
    const { token } = await signIn(context);
    const { accountsDb } = context.database;
    const created = await row(accountsDb);
    expect(created.token_hash).toMatch(/^[a-f\d]{64}$/);
    expect(JSON.stringify(created)).not.toContain(token);
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start + DAY / 2);
    await account(token);
    expect((await row(accountsDb)).last_used_at).toBe(created.last_used_at);
    clock.mockRestore();
    await setLastUse(accountsDb, 2 * DAY);
    const old = (await row(accountsDb)).last_used_at;
    await account(token);
    expect((await row(accountsDb)).last_used_at > old).toBe(true);
  });

  const setLastUse = (db, ago) => db.write(connection => new Promise((resolve, reject) => connection.run(
    'UPDATE sessions SET last_used_at = ?', [new Date(Date.now() - ago).toISOString()], error => (error ? reject(error) : resolve()))));

  test('expires after 180 days without use and is cleaned up', async () => {
    const context = load();
    const { token } = await signIn(context);
    const { accountsDb } = context.database;
    await setLastUse(accountsDb, 179 * DAY);
    expect((await account(token)).status).toBe(200);
    await setLastUse(accountsDb, 180 * DAY + 1000);
    expect((await account(token)).status).toBe(401);
    await require('../db/accounts').purgeSessions(() => true);
    expect(await row(accountsDb)).toBeUndefined();
  });
});
