const { randomUUID } = require('node:crypto');
const fs = require('fs');
const { normalizeEmail } = require('../config');
const { accountsDb, personDb, AccountRemovedError } = require('./database');
const { run, runQuery, getSingle } = require('../utils/db-helpers');
const { DAY_MS } = require('../utils/dates');
const { HttpError } = require('../utils/http');

const MAX_LINKS = 10;
const HOUR_MS = 60 * 60 * 1000;

const SELECT_LINKS = `SELECT family_links.*, owner.email AS owner_email, owner.name AS owner_name, guest.name AS guest_name
  FROM family_links JOIN accounts AS owner ON owner.id = owner_id LEFT JOIN accounts AS guest ON guest.id = guest_id`;

const findLink = (db, id) => getSingle(db, `${SELECT_LINKS} WHERE family_links.id = ?`, [id]);
const notFound = () => new HttpError(404, 'Compartilhamento não encontrado.');

const isOwner = (link, account) => link?.owner_id === account.id;
/** Antes de aceitar vale o e-mail; depois, também a conta que aceitou. */
const isGuest = (link, account) => link?.guest_email === normalizeEmail(account.email)
  && (link.guest_id === null || link.guest_id === account.id);

const shared = link => ({
  status: link.guest_id ? 'accepted' : 'pending', share_names: Boolean(link.share_names), share_readings: Boolean(link.share_readings),
});
// O nome da pessoa convidada só aparece depois que ela aceita.
const forOwner = link => ({ id: link.id, email: link.guest_email, name: link.guest_name, ...shared(link) });
const forGuest = link => ({ id: link.id, email: link.owner_email, name: link.owner_name, ...shared(link) });

// A conta pode ter sido excluída depois de a sessão ser conferida.
async function assertAccount(db, { id }) {
  if (!await getSingle(db, 'SELECT 1 FROM accounts WHERE id = ?', [id])) throw new AccountRemovedError();
}

/** Quem saiu de ALLOWED_EMAILS não consegue mais parar de compartilhar, então o acesso dos convidados também para. */
async function listFamily(account, isAllowed) {
  const rows = await accountsDb.read(db => runQuery(db,
    `${SELECT_LINKS} WHERE owner_id = ? OR guest_email = ? ORDER BY family_links.created_at, family_links.id`, [account.id, normalizeEmail(account.email)]));
  return {
    sharing: rows.filter(link => isOwner(link, account)).map(forOwner),
    following: rows.filter(link => isGuest(link, account) && isAllowed(link.owner_email)).map(forGuest),
  };
}

/** Repetir o convite devolve o que existe, sem mudar o que ele mostra. */
const invite = (account, { email, shareNames, shareReadings }) => accountsDb.write(async db => {
  await assertAccount(db, account);
  const links = await runQuery(db, `${SELECT_LINKS} WHERE owner_id = ?`, [account.id]);
  const existing = links.find(link => link.guest_email === email);
  if (existing) return { created: false, link: forOwner(existing) };
  if (links.length >= MAX_LINKS) throw new HttpError(400, `Você pode compartilhar com até ${MAX_LINKS} pessoas.`, 'limit_reached');
  const id = randomUUID();
  await run(db, 'INSERT INTO family_links (id, owner_id, guest_email, share_names, share_readings, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, account.id, email, Number(shareNames), Number(shareReadings), new Date().toISOString()]);
  return { created: true, link: forOwner(await findLink(db, id)) };
});

const updateLink = (account, id, { shareNames, shareReadings }) => accountsDb.write(async db => {
  const link = await findLink(db, id);
  if (!isOwner(link, account)) throw notFound();
  await run(db, 'UPDATE family_links SET share_names = ?, share_readings = ? WHERE id = ?',
    [Number(shareNames ?? link.share_names), Number(shareReadings ?? link.share_readings), id]);
  return forOwner(await findLink(db, id));
});

const acceptLink = (account, id, isAllowed) => accountsDb.write(async db => {
  await assertAccount(db, account);
  const link = await findLink(db, id);
  if (!isGuest(link, account) || !isAllowed(link.owner_email)) throw notFound();
  await run(db, 'UPDATE family_links SET guest_id = ? WHERE id = ?', [account.id, id]);
  return forGuest(await findLink(db, id));
});

const deleteLink = (account, id) => accountsDb.write(async db => {
  const link = await findLink(db, id);
  if (!isOwner(link, account) && !isGuest(link, account)) throw notFound();
  await run(db, 'DELETE FROM family_links WHERE id = ?', [id]);
});

async function findAccepted(account, id, isAllowed) {
  const link = await accountsDb.read(db => findLink(db, id));
  if (!isGuest(link, account) || !link.guest_id || !isAllowed(link.owner_email)) throw notFound();
  return link;
}

/**
 * Os últimos 3 dias. O dia de uma dose é o do aparelho e o servidor não sabe o fuso:
 * a janela serve de UTC-12 a UTC+14, então às vezes traz um dia a mais.
 */
function recentDays(now = Date.now()) {
  const day = time => new Date(time).toISOString().slice(0, 10);
  return [day(now - 12 * HOUR_MS - 2 * DAY_MS), day(now + 14 * HOUR_MS)];
}

/** Só as colunas do resumo: motivo, sintomas e notas nem saem do banco da pessoa. */
async function readSummary(db) {
  const reminders = await runQuery(db, `SELECT reminder.key, reminder.data, plan.data AS plan, cycle.data AS cycle FROM items AS reminder
    LEFT JOIN items AS plan ON plan.kind = 'plan' AND plan.key = reminder.key
    LEFT JOIN items AS cycle ON cycle.kind = 'cycle' AND cycle.key = reminder.key
    WHERE reminder.kind = 'reminder' AND reminder.data IS NOT NULL`);
  // A chave é uuid|dia: o dia começa no caractere 38.
  const marks = await runQuery(db, `SELECT kind, substr(key, 1, 36) AS reminder_key, substr(key, 38) AS day,
    COALESCE(json_extract(data, '$.taken_at'), json_extract(data, '$.skipped_at')) AS at
    FROM items WHERE kind IN ('dose', 'skip') AND data IS NOT NULL AND substr(key, 38) BETWEEN ? AND ? ORDER BY day, reminder_key, kind`, recentDays());
  const reading = await getSingle(db, `SELECT created_at, systolic, diastolic FROM readings
    WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`);
  // Os remédios "se necessário" não são compartilhados: nem a hora em que um deles foi tomado pode aparecer aqui.
  const { updated_at: updatedAt } = await getSingle(db, `SELECT MAX(updated_at) AS updated_at FROM
    (SELECT updated_at FROM items WHERE kind NOT IN ('as_needed', 'intake') UNION ALL SELECT updated_at FROM readings)`);
  return { reminders, marks, reading, updatedAt };
}

const EMPTY = { reminders: [], marks: [], reading: null, updatedAt: null };

async function readOwner(ownerId) {
  const database = personDb(ownerId);
  // Quem nunca sincronizou não tem banco; olhar o resumo não deve criá-lo.
  if (!fs.existsSync(database.file)) return EMPTY;
  try {
    return await database.read(readSummary);
  } catch (error) {
    // O 401 da conta excluída encerraria a sessão de quem só acompanha.
    if (error instanceof AccountRemovedError) throw notFound();
    throw error;
  }
}

async function getSummary(account, id, isAllowed) {
  const { owner_id: ownerId } = await findAccepted(account, id, isAllowed);
  const { reminders, marks, reading, updatedAt } = await readOwner(ownerId);
  // Confere de novo: a dona pode ter mudado ou desfeito o vínculo durante a leitura.
  const link = await findAccepted(account, id, isAllowed);

  const active = reminders.map(row => ({
    key: row.key, ...JSON.parse(row.data), plan: row.plan && JSON.parse(row.plan), cycle: row.cycle && JSON.parse(row.cycle),
  })).filter(row => row.enabled);
  const keys = new Set(active.map(row => row.key));
  // Na ordem da consulta, 'dose' vem antes de 'skip': se houver as duas, vale a dose.
  const doses = new Map();
  for (const { kind, reminder_key, day, at } of marks) {
    const mark = `${reminder_key}|${day}`;
    if (keys.has(reminder_key) && !doses.has(mark)) doses.set(mark, { reminder_key, day, status: kind === 'dose' ? 'taken' : 'skipped', at });
  }
  return {
    person: { name: link.owner_name, email: link.owner_email },
    updated_at: updatedAt,
    reminders: active.map(({ key, name, hour, minute, plan, cycle }) => ({
      key, name: link.share_names ? name : null, hour, minute,
      weekdays: plan?.weekdays ?? 127, since: plan?.since ?? null, ends_on: plan?.ends_on ?? null,
      every_days: cycle?.every_days ?? null, cycle_start: cycle?.start ?? null,
    })).sort((a, b) => a.hour - b.hour || a.minute - b.minute || (a.key < b.key ? -1 : 1)),
    doses: [...doses.values()],
    last_reading: reading ? {
      created_at: reading.created_at,
      systolic: link.share_readings ? reading.systolic : null, diastolic: link.share_readings ? reading.diastolic : null,
    } : null,
  };
}

module.exports = { listFamily, invite, updateLink, acceptLink, deleteLink, getSummary };
