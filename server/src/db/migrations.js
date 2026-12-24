const { randomUUID } = require('node:crypto');
const { run, runQuery, getSingle } = require('../utils/db-helpers');
const { parseTimestamp } = require('../utils/dates');

const DEFAULT_MEDICATIONS = ['Losartana', 'Enalapril', 'Atenolol', 'Hidroclorotiazida', 'Amlodipina', 'Outro'];

const READINGS_COLUMNS = ['id', 'client_id', 'systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name',
  'symptoms', 'notes', 'arm', 'created_at', 'updated_at', 'deleted_at', 'revision'];

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#x27;': "'" };

/** Desfaz o escape antigo. Cada edição escapava de novo, por isso repete até estabilizar. */
function decodeEntities(value) {
  if (typeof value !== 'string') return value;
  let current = value;
  let previous;
  do {
    previous = current;
    current = previous.replace(/&(?:lt|gt|amp|quot|#x27);/g, entity => ENTITIES[entity]);
  } while (current !== previous);
  return current;
}

const toIso = value => parseTimestamp(value)?.toISOString() ?? null;

async function tableExists(db, name) {
  return Boolean(await getSingle(db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]));
}

async function readSequence(db, table) {
  if (!await tableExists(db, 'sqlite_sequence')) return 0;
  return (await getSingle(db, 'SELECT seq FROM sqlite_sequence WHERE name = ?', [table]))?.seq ?? 0;
}

async function migrateReadings(db, now) {
  const exists = await tableExists(db, 'readings');
  const rows = exists ? await runQuery(db, 'SELECT * FROM readings ORDER BY id') : [];
  const sequence = await readSequence(db, 'readings');

  // Recriar a tabela também elimina a chave estrangeira errada de medication_used.
  await run(db, `CREATE TABLE readings_v1 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    systolic INTEGER NOT NULL,
    diastolic INTEGER NOT NULL,
    heart_rate INTEGER,
    medication_used INTEGER,
    medication_name TEXT,
    symptoms TEXT,
    notes TEXT,
    arm TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    revision INTEGER NOT NULL
  )`);

  const insert = `INSERT INTO readings_v1 (${READINGS_COLUMNS.join(', ')}) VALUES (${READINGS_COLUMNS.map(() => '?').join(', ')})`;
  const clientIds = new Set();
  let revision = 0;
  for (const row of rows) {
    const clientId = row.client_id && !clientIds.has(row.client_id) ? row.client_id : randomUUID();
    clientIds.add(clientId);
    const updatedAt = toIso(row.updated_at);
    const createdAt = toIso(row.created_at);
    let notes = decodeEntities(row.notes ?? null);
    if (!createdAt && row.created_at) {
      // Nunca descarta o que estava escrito: a data ilegível fica visível nas observações.
      notes = [notes, `Data original: ${row.created_at}`].filter(Boolean).join('\n');
    }
    await run(db, insert, [
      row.id, clientId, row.systolic, row.diastolic, row.heart_rate ?? null,
      row.medication_used == null ? null : Number(Boolean(row.medication_used)),
      decodeEntities(row.medication_name ?? null), decodeEntities(row.symptoms ?? null), notes, row.arm || null,
      createdAt ?? updatedAt ?? now, updatedAt ?? createdAt ?? now, null, ++revision,
    ]);
  }
  const { count } = await getSingle(db, 'SELECT COUNT(*) AS count FROM readings_v1');
  if (count !== rows.length) throw new Error(`A migração copiou ${count} de ${rows.length} medições.`);

  if (exists) await run(db, 'DROP TABLE readings');
  await run(db, 'ALTER TABLE readings_v1 RENAME TO readings');
  // Sem isto, o ID de uma medição apagada no passado poderia ser usado de novo.
  await run(db, "DELETE FROM sqlite_sequence WHERE name = 'readings'");
  await run(db, "INSERT INTO sqlite_sequence (name, seq) VALUES ('readings', ?)", [Math.max(sequence, rows.at(-1)?.id ?? 0)]);

  await run(db, 'CREATE INDEX idx_readings_created ON readings(created_at)');
  await run(db, 'CREATE INDEX idx_readings_sync ON readings(updated_at)');
  await run(db, 'CREATE UNIQUE INDEX idx_readings_client ON readings(client_id)');
  await run(db, 'CREATE UNIQUE INDEX idx_readings_revision ON readings(revision)');
  return revision;
}

async function migrateMedications(db, now) {
  await run(db, `CREATE TABLE IF NOT EXISTS medications (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT)`);
  const rows = await runQuery(db, 'SELECT id, name, created_at FROM medications ORDER BY id');
  const kept = new Map();
  for (const row of rows) {
    if (typeof row.name !== 'string') continue;
    const name = decodeEntities(row.name).trim() || row.name;
    const createdAt = toIso(row.created_at) ?? row.created_at;
    const same = kept.get(name);
    if (!same) {
      kept.set(name, { id: row.id, createdAt });
      continue;
    }
    // O mesmo nome gravado com e sem escape é um só remédio: fica o primeiro, com a data mais antiga.
    if (createdAt && (!same.createdAt || createdAt < same.createdAt)) same.createdAt = createdAt;
    await run(db, 'DELETE FROM medications WHERE id = ?', [row.id]);
  }
  for (const [name, { id, createdAt }] of kept) {
    await run(db, 'UPDATE medications SET name = ?, created_at = ? WHERE id = ?', [name, createdAt, id]);
  }
  if (rows.length === 0) {
    for (const name of DEFAULT_MEDICATIONS) {
      await run(db, 'INSERT INTO medications (name, created_at) VALUES (?, ?)', [name, now]);
    }
  }
}

/** Versão 1: sincronização por revisão, exclusão reversível e textos sem escape de HTML. */
async function toVersion1(db) {
  const now = new Date().toISOString();
  const revision = await migrateReadings(db, now);
  await migrateMedications(db, now);
  await run(db, `CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1), database_id TEXT NOT NULL, revision INTEGER NOT NULL)`);
  await run(db, 'INSERT INTO sync_state (id, database_id, revision) VALUES (1, ?, ?)', [randomUUID(), revision]);
}

/** Versão 2: lembretes, doses, semanas, pausas e nome. `data` é um JSON; nulo marca um item excluído. */
async function toVersion2(db) {
  await run(db, `CREATE TABLE items (
    kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT, updated_at TEXT NOT NULL, revision INTEGER NOT NULL,
    PRIMARY KEY (kind, key))`);
  await run(db, 'CREATE UNIQUE INDEX idx_items_revision ON items(revision)');
}

// A posição na lista é a versão. Só acrescente itens; nunca altere os já publicados.
const MIGRATIONS = [toVersion1, toVersion2];

async function accountsToVersion1(db) {
  await run(db, `CREATE TABLE accounts (
    id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT,
    created_at TEXT NOT NULL, last_login_at TEXT NOT NULL)`);
  // Só o SHA-256 do token: quem ler o arquivo ou uma cópia não consegue entrar.
  await run(db, `CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device_name TEXT, created_at TEXT NOT NULL, last_used_at TEXT NOT NULL)`);
}

/** Versão 2: um id público para cada sessão (o hash do token nunca sai do servidor) e os vínculos de família. */
async function accountsToVersion2(db) {
  await run(db, 'ALTER TABLE sessions ADD COLUMN id TEXT');
  for (const { token_hash: hash } of await runQuery(db, 'SELECT token_hash FROM sessions')) {
    await run(db, 'UPDATE sessions SET id = ? WHERE token_hash = ?', [randomUUID(), hash]);
  }
  await run(db, 'CREATE UNIQUE INDEX idx_sessions_id ON sessions(id)');
  // O convite é para um e-mail. Ao aceitar, guest_id prende o vínculo àquela conta: um e-mail pode mudar de dono.
  await run(db, `CREATE TABLE family_links (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    guest_email TEXT NOT NULL, guest_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
    share_names INTEGER NOT NULL, share_readings INTEGER NOT NULL, created_at TEXT NOT NULL,
    UNIQUE (owner_id, guest_email))`);
  await run(db, 'CREATE INDEX idx_family_guest ON family_links(guest_email)');
}

// Versões de contas.db, com a mesma regra.
const ACCOUNT_MIGRATIONS = [accountsToVersion1, accountsToVersion2];

async function hasData(db) {
  for (const table of ['readings', 'medications', 'items', 'accounts']) {
    if (await tableExists(db, table) && await getSingle(db, `SELECT 1 FROM ${table} LIMIT 1`)) return true;
  }
  return false;
}

module.exports = { MIGRATIONS, ACCOUNT_MIGRATIONS, hasData, decodeEntities };
