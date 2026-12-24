const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { accountsDb, removePerson } = require('./database');
const { normalizeEmail } = require('../config');
const { run, runQuery, getSingle } = require('../utils/db-helpers');
const { DAY_MS } = require('../utils/dates');

const SESSION_MAX_IDLE_MS = 180 * DAY_MS;

const hashToken = token => createHash('sha256').update(token).digest('hex');
const isoAgo = ms => new Date(Date.now() - ms).toISOString();
const toAccount = ({ id, email, name }) => ({ id, email, name });

/** Cria ou atualiza a conta e abre uma sessão. A identidade é o sub do Google: o e-mail pode mudar de dono. */
async function signIn({ sub, email, name = null, deviceName = null }) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  const account = await accountsDb.write(async db => {
    await run(db, `INSERT INTO accounts (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_login_at = excluded.last_login_at`,
    [randomUUID(), sub, email, name, now, now]);
    const row = await getSingle(db, 'SELECT id, email, name FROM accounts WHERE google_sub = ?', [sub]);
    await run(db, 'INSERT INTO sessions (id, token_hash, account_id, device_name, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)',
      [randomUUID(), hashToken(token), row.id, deviceName, now, now]);
    return toAccount(row);
  });
  return { token, account };
}

/** Conta da sessão, ou null se o token não existe ou ficou 180 dias sem uso. */
async function findAccountByToken(token) {
  const hash = hashToken(token);
  const row = await accountsDb.read(db => getSingle(db, `SELECT accounts.id, email, name, last_used_at
    FROM sessions JOIN accounts ON accounts.id = account_id WHERE token_hash = ? AND last_used_at > ?`,
  [hash, isoAgo(SESSION_MAX_IDLE_MS)]));
  if (!row) return null;
  if (row.last_used_at <= isoAgo(DAY_MS)) {
    await accountsDb.write(db => run(db, 'UPDATE sessions SET last_used_at = ? WHERE token_hash = ?', [new Date().toISOString(), hash]));
  }
  return toAccount(row);
}

const endSession = token => accountsDb.write(db => run(db, 'DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]));

/** Sessões da conta que ainda valem, a mais recente primeiro. `token` é o da requisição. */
async function listSessions(accountId, token) {
  const rows = await accountsDb.read(db => runQuery(db, `SELECT id, device_name, created_at, last_used_at, token_hash = ? AS current
    FROM sessions WHERE account_id = ? AND last_used_at > ? ORDER BY last_used_at DESC, id`,
  [hashToken(token), accountId, isoAgo(SESSION_MAX_IDLE_MS)]));
  return rows.map(row => ({ ...row, current: Boolean(row.current) }));
}

/** Encerra uma sessão da própria conta. Devolve false se ela não existe. */
const endSessionById = (accountId, id) => accountsDb.write(async db =>
  (await run(db, 'DELETE FROM sessions WHERE id = ? AND account_id = ?', [id, accountId])).changes > 0);

/** Apaga os dados e as cópias da pessoa e depois a conta. As sessões e os vínculos vão junto, em cascata. */
const deleteAccount = ({ id, email }) => removePerson(id, () => accountsDb.write(async db => {
  await run(db, 'DELETE FROM family_links WHERE guest_id IS NULL AND guest_email = ?', [normalizeEmail(email)]);
  await run(db, 'DELETE FROM accounts WHERE id = ?', [id]);
}));

const listAccounts = db => runQuery(db, 'SELECT id, email, name FROM accounts ORDER BY created_at, id');

/** Apaga as sessões vencidas e as de quem saiu da lista, para que não voltem se o e-mail for autorizado de novo. */
async function purgeSessions(isAllowed) {
  await accountsDb.write(async db => {
    await run(db, 'DELETE FROM sessions WHERE last_used_at <= ?', [isoAgo(SESSION_MAX_IDLE_MS)]);
    for (const { id, email } of await listAccounts(db)) {
      if (!isAllowed(email)) await run(db, 'DELETE FROM sessions WHERE account_id = ?', [id]);
    }
  });
}

module.exports = { signIn, findAccountByToken, endSession, listSessions, endSessionById, deleteAccount, listAccounts, purgeSessions };
