import { addDays } from '../lib/dates';
import { WEEK_LENGTH } from '../lib/measurementWeek';
import { comparableName } from '../lib/names';
import type { LocalDatabase } from './local-schema';

/**
 * Lembretes, doses, semanas, pausas e nome vistos como itens { kind, key, data }.
 *
 * Os dados ficam nas tabelas de sempre; `item_base` guarda a última versão que o servidor tem
 * de cada um. A pendência não é uma marca, é a diferença entre os dois: por isso uma edição feita
 * durante o envio continua pendente. Item com base e sem linha local foi excluído aqui.
 */
export const ITEM_KINDS = ['profile', 'reminder', 'dose', 'week', 'pause'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export type ItemData = Record<string, string | number | boolean | null>;

export interface RemoteItem {
  kind: ItemKind;
  key: string;
  /** null = excluído. */
  data: ItemData | null;
  updated_at: string;
  revision: number;
}

export interface PendingItem {
  kind: ItemKind;
  key: string;
  /** Conteúdo em JSON; null = exclusão. */
  data: string | null;
}

/** Texto do conteúdo, sempre montado pelo SQLite e na mesma ordem: comparar os textos basta. */
function dataSql(kind: ItemKind, column: (name: string) => string): string {
  switch (kind) {
    case 'profile': return `json_object('name', ${column('name')})`;
    case 'reminder': return `json_object('name', ${column('name')}, 'hour', ${column('hour')}, 'minute', ${column('minute')},
      'enabled', json(CASE WHEN ${column('enabled')} THEN 'true' ELSE 'false' END))`;
    case 'dose': return `json_object('name', ${column('name')}, 'taken_at', ${column('taken_at')})`;
    case 'week': return `json_object('started_on', ${column('started_on')}, 'ended_on', ${column('ended_on')})`;
    case 'pause': return "'{}'";
  }
}

const own = (name: string) => name;
const LOCAL_ITEMS = `
  SELECT 'profile' AS kind, 'profile' AS key, ${dataSql('profile', () => 'value')} AS data FROM meta WHERE key = 'profile_name'
  UNION ALL SELECT 'reminder', key, ${dataSql('reminder', own)} FROM medication_reminders
  UNION ALL SELECT 'dose', reminder_key || '|' || day, ${dataSql('dose', own)} FROM medication_doses
  UNION ALL SELECT 'week', key, ${dataSql('week', own)} FROM measurement_weeks
  UNION ALL SELECT 'pause', day, ${dataSql('pause', own)} FROM streak_pauses`;

/** Sem revisão, o item ainda não foi visto no banco atual do servidor. */
const PENDING_ITEMS = `
  WITH local AS (${LOCAL_ITEMS}),
    removed AS (SELECT kind, key FROM item_base EXCEPT SELECT kind, key FROM local)
  SELECT local.kind, local.key, local.data FROM local LEFT JOIN item_base AS base ON base.kind = local.kind AND base.key = local.key
    WHERE base.data IS NOT local.data OR base.revision IS NULL
  UNION ALL SELECT kind, key, NULL FROM removed`;

export async function countPendingItems(db: LocalDatabase): Promise<number> {
  return (await db.getAllAsync<{ count: number }>(`SELECT COUNT(*) AS count FROM (${PENDING_ITEMS})`))[0].count;
}

// Os lembretes sobem antes das doses deles.
const RANK = `CASE kind ${ITEM_KINDS.map((kind, index) => `WHEN '${kind}' THEN ${index}`).join(' ')} END`;

/** Pendências em ordem fixa, a partir da última já tratada. */
export function readPendingItems(db: LocalDatabase, after: PendingItem | null, limit: number): Promise<PendingItem[]> {
  return db.getAllAsync<PendingItem>(
    `SELECT kind, key, data FROM (${PENDING_ITEMS}) WHERE (${RANK}, key) > (?, ?) ORDER BY ${RANK}, key LIMIT ?`,
    [after ? ITEM_KINDS.indexOf(after.kind) : -1, after?.key ?? '', limit]);
}

/**
 * Chame ao excluir, mesmo o que parece nunca ter subido: o envio pode ter chegado ao servidor
 * sem que a resposta voltasse, e o item reapareceria.
 */
export async function markItemDeleted(db: LocalDatabase, kind: ItemKind, key: string): Promise<void> {
  await db.runAsync("INSERT INTO item_base (kind, key, data) VALUES (?, ?, '') ON CONFLICT(kind, key) DO NOTHING", [kind, key]);
}

interface ItemState {
  kind: ItemKind;
  key: string;
  local: string | null;
  base: string | null;
  revision: number | null;
  updated_at: string | null;
}

const stateKey = (item: { kind: string; key: string }) => `${item.kind}:${item.key}`;

async function readStates(db: LocalDatabase, items: { kind: ItemKind; key: string }[]): Promise<Map<string, ItemState>> {
  const rows = await db.getAllAsync<ItemState>(
    `WITH local AS (${LOCAL_ITEMS}),
       wanted AS (SELECT json_extract(value, '$.kind') AS kind, json_extract(value, '$.key') AS key FROM json_each(?))
     SELECT wanted.kind, wanted.key, local.data AS local, base.data AS base, base.revision, base.updated_at FROM wanted
       LEFT JOIN local ON local.kind = wanted.kind AND local.key = wanted.key
       LEFT JOIN item_base AS base ON base.kind = wanted.kind AND base.key = wanted.key`,
    [JSON.stringify(items.map(({ kind, key }) => ({ kind, key })))]);
  return new Map(rows.map(row => [stateKey(row), row]));
}

const field = (name: string) => `json_extract(value, '$.data.${name}')`;
const KEY = "json_extract(value, '$.key')";
const REMINDER_KEY = `substr(${KEY}, 1, instr(${KEY}, '|') - 1)`;
const DOSE_DAY = `substr(${KEY}, instr(${KEY}, '|') + 1)`;

const WRITE: Record<ItemKind, string> = {
  profile: `INSERT INTO meta (key, value) SELECT 'profile_name', ${field('name')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  // Regravar pela key preserva o id local, que identifica o aviso agendado.
  reminder: `INSERT INTO medication_reminders (key, name, hour, minute, enabled)
    SELECT ${KEY}, ${field('name')}, ${field('hour')}, ${field('minute')}, ${field('enabled')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET name = excluded.name, hour = excluded.hour, minute = excluded.minute, enabled = excluded.enabled`,
  dose: `INSERT INTO medication_doses (reminder_key, day, taken_at, name)
    SELECT ${REMINDER_KEY}, ${DOSE_DAY}, ${field('taken_at')}, ${field('name')} FROM json_each(?) WHERE true
    ON CONFLICT(reminder_key, day) DO UPDATE SET taken_at = excluded.taken_at, name = excluded.name`,
  week: `INSERT INTO measurement_weeks (key, started_on, ended_on)
    SELECT ${KEY}, ${field('started_on')}, ${field('ended_on')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET started_on = excluded.started_on, ended_on = excluded.ended_on`,
  pause: `INSERT INTO streak_pauses (day) SELECT ${KEY} FROM json_each(?) WHERE true ON CONFLICT(day) DO NOTHING`,
};

const REMOVE: Record<ItemKind, string> = {
  profile: "DELETE FROM meta WHERE key = 'profile_name' AND EXISTS (SELECT 1 FROM json_each(?))",
  reminder: `DELETE FROM medication_reminders WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
  dose: `DELETE FROM medication_doses WHERE (reminder_key, day) IN (SELECT ${REMINDER_KEY}, ${DOSE_DAY} FROM json_each(?))`,
  week: `DELETE FROM measurement_weeks WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
  pause: `DELETE FROM streak_pauses WHERE day IN (SELECT ${KEY} FROM json_each(?))`,
};

interface Outcome {
  /** Só o app o conhecia por aqui: veio de outro aparelho. */
  fresh: boolean;
  item: RemoteItem;
}

async function writeOutcomes(db: LocalDatabase, { adopt = [], link = [], drop = [], forget = [] }:
  { adopt?: Outcome[]; link?: RemoteItem[]; drop?: RemoteItem[]; forget?: RemoteItem[] }): Promise<void> {
  for (const kind of ITEM_KINDS) {
    const rows = adopt.filter(({ item }) => item.kind === kind).map(({ item }) => item);
    if (rows.length) await db.runAsync(WRITE[kind], [JSON.stringify(rows)]);
    const gone = drop.filter(item => item.kind === kind);
    if (gone.length) await db.runAsync(REMOVE[kind], [JSON.stringify(gone)]);
    const bases = [...adopt, ...link.map(item => ({ item, fresh: false }))].filter(({ item }) => item.kind === kind)
      .map(({ item, fresh }) => ({ ...item, fresh: fresh ? 1 : 0 }));
    if (bases.length) {
      await db.runAsync(
        `INSERT INTO item_base (kind, key, data, revision, updated_at, fresh)
         SELECT '${kind}', ${KEY}, ${dataSql(kind, field)}, json_extract(value, '$.revision'), json_extract(value, '$.updated_at'),
           json_extract(value, '$.fresh') FROM json_each(?) WHERE true
         ON CONFLICT(kind, key) DO UPDATE SET data = excluded.data, revision = excluded.revision, updated_at = excluded.updated_at,
           fresh = MAX(fresh, excluded.fresh)`, [JSON.stringify(bases)]);
    }
    const unknown = [...drop, ...forget].filter(item => item.kind === kind);
    if (unknown.length) {
      await db.runAsync(`DELETE FROM item_base WHERE kind = ? AND key IN (SELECT ${KEY} FROM json_each(?))`, [kind, JSON.stringify(unknown)]);
    }
  }
}

/** Aplica o que veio do servidor. A alteração feita aqui e ainda não enviada vence. Devolve se algo mudou nos dados. */
export async function applyRemoteItems(db: LocalDatabase, items: RemoteItem[]): Promise<boolean> {
  if (!items.length) return false;
  const states = await readStates(db, items);
  const adopt: Outcome[] = [];
  const link: RemoteItem[] = [];
  const drop: RemoteItem[] = [];
  const forget: RemoteItem[] = [];
  for (const item of items) {
    const { local, base, revision, updated_at: known } = states.get(stateKey(item))!;
    if (revision !== null && item.revision <= revision) continue; // O nosso próprio envio.
    let pending = local === null ? base !== null : local !== base;
    // Sem edição aqui, mas o servidor voltou no tempo (backup): a versão que já conhecíamos dele é a mais nova.
    if (!pending && base !== null && revision === null && known !== null) pending = known > item.updated_at;
    if (item.data) {
      if (pending) link.push(item);
      else adopt.push({ item, fresh: local === null });
    } else if (pending || local === null) forget.push(item);
    else drop.push(item);
  }
  await writeOutcomes(db, { adopt, link, drop, forget });
  return adopt.length + drop.length > 0;
}

export type ItemPushResult = { kind: string; key: string; error?: string } & (
  | { status: 'ok'; item: RemoteItem | null }
  | { status: 'invalid' }
);

/** Aplica as respostas de um lote. O que mudou durante o envio continua diferente da base, portanto pendente. */
export async function applyItemResults(db: LocalDatabase, sent: PendingItem[], results: ItemPushResult[]): Promise<{ accepted: number; rejected: number }> {
  const states = await readStates(db, sent);
  const adopt: Outcome[] = [];
  const link: RemoteItem[] = [];
  const forget: RemoteItem[] = [];
  let rejected = 0;
  sent.forEach((snapshot, index) => {
    const result = results[index];
    if (result.status === 'invalid') rejected++;
    else if (snapshot.data === null) forget.push({ kind: snapshot.kind, key: snapshot.key, data: null, updated_at: '', revision: 0 });
    // Guarda aqui o que o servidor gravou, para não reenviar para sempre se ele normalizar algo.
    else if (states.get(stateKey(snapshot))!.local === snapshot.data) adopt.push({ item: result.item!, fresh: false });
    else link.push(result.item!);
  });
  await writeOutcomes(db, { adopt, link, forget });
  return { accepted: sent.length - rejected, rejected };
}

/** O servidor é outro, ou voltou de um backup: as bases ficam, mas não valem mais como prova do que ele tem. */
export async function unlinkItems(db: LocalDatabase): Promise<void> {
  await db.runAsync('UPDATE item_base SET revision = NULL, fresh = 0');
}

// ---------------------------------------------------------------- Duplicatas

interface ReminderRow { id: number; key: string; name: string; hour: number; minute: number; enabled: number }
interface WeekRow { id: number; key: string; started_on: string; ended_on: string | null }

/** Linhas que chegaram de outro aparelho e linhas daqui que o servidor nunca viu. */
async function readCandidates<T>(db: LocalDatabase, kind: 'reminder' | 'week', table: string): Promise<{ fresh: T[]; unsent: T[] }> {
  const fresh = await db.getAllAsync<T>(
    `SELECT r.* FROM ${table} AS r JOIN item_base AS b ON b.kind = ? AND b.key = r.key WHERE b.fresh = 1 ORDER BY r.key`, [kind]);
  const unsent = fresh.length ? await db.getAllAsync<T>(
    `SELECT r.* FROM ${table} AS r WHERE NOT EXISTS (SELECT 1 FROM item_base AS b WHERE b.kind = ? AND b.key = r.key) ORDER BY r.id`, [kind]) : [];
  return { fresh, unsent };
}

/** O mesmo remédio no mesmo horário, criado em dois aparelhos antes de sincronizar, tocaria duas vezes. */
async function mergeReminders(db: LocalDatabase): Promise<boolean> {
  const { fresh, unsent } = await readCandidates<ReminderRow>(db, 'reminder', 'medication_reminders');
  let merged = false;
  for (const local of unsent) {
    const remote = fresh.find(item => item.hour === local.hour && item.minute === local.minute
      && comparableName(item.name) === comparableName(local.name));
    if (!remote) continue;
    merged = true;
    // O id mais antigo é o que já tem o aviso agendado e o que uma tela aberta conhece.
    const kept = Math.min(local.id, remote.id);
    // Na dúvida, avisar: juntar não pode calar um lembrete que estava ligado.
    remote.enabled = local.enabled || remote.enabled ? 1 : 0;
    await db.runAsync('DELETE FROM medication_reminders WHERE id = ?', [Math.max(local.id, remote.id)]);
    await db.runAsync('UPDATE medication_reminders SET key = ?, name = ?, hour = ?, minute = ?, enabled = ? WHERE id = ?',
      [remote.key, remote.name, remote.hour, remote.minute, remote.enabled, kept]);
    remote.id = kept;
    await db.runAsync(
      `INSERT INTO medication_doses (reminder_key, day, taken_at, name)
       SELECT ?, day, taken_at, name FROM medication_doses WHERE reminder_key = ? ON CONFLICT(reminder_key, day) DO NOTHING`,
      [remote.key, local.key]);
    await db.runAsync('DELETE FROM medication_doses WHERE reminder_key = ?', [local.key]);
    await markItemDeleted(db, 'reminder', local.key);
  }
  return merged;
}

async function mergeWeeks(db: LocalDatabase): Promise<boolean> {
  const { fresh, unsent } = await readCandidates<WeekRow>(db, 'week', 'measurement_weeks');
  let merged = false;
  // Quem encerra e recomeça no mesmo dia tem duas semanas com esse início: primeiro casa aberta com aberta.
  for (const strict of [true, false]) {
    for (const remote of [...fresh]) {
      const index = unsent.findIndex(item => item.started_on === remote.started_on && (!strict || !item.ended_on === !remote.ended_on));
      if (index < 0) continue;
      const [local] = unsent.splice(index, 1);
      fresh.splice(fresh.indexOf(remote), 1);
      merged = true;
      await db.runAsync('DELETE FROM measurement_weeks WHERE id = ?', [Math.max(local.id, remote.id)]);
      await db.runAsync('UPDATE measurement_weeks SET key = ?, started_on = ?, ended_on = ? WHERE id = ?',
        [remote.key, remote.started_on, remote.ended_on ?? local.ended_on, Math.min(local.id, remote.id)]);
      await markItemDeleted(db, 'week', local.key);
    }
  }
  return merged;
}

/** Só uma semana fica aberta. O fim das outras sai só dos dados, para todo aparelho chegar ao mesmo. */
async function closeOlderWeeks(db: LocalDatabase): Promise<boolean> {
  const [newest, ...older] = await db.getAllAsync<WeekRow>(
    'SELECT * FROM measurement_weeks WHERE ended_on IS NULL ORDER BY started_on DESC, key DESC');
  for (const week of older) {
    const lastDay = addDays(week.started_on, WEEK_LENGTH - 1);
    await db.runAsync('UPDATE measurement_weeks SET ended_on = ? WHERE id = ?',
      [newest.started_on < lastDay ? newest.started_on : lastDay, week.id]);
  }
  return older.length > 0;
}

/**
 * Chame quando o servidor já mostrou tudo. Só então a falta de base prova que um item nunca
 * subiu: o que já sincronizou não é unido, porque outro aparelho pode usar aquela key.
 */
export async function settleDuplicates(db: LocalDatabase): Promise<boolean> {
  const reminders = await mergeReminders(db);
  const merged = await mergeWeeks(db);
  const closed = await closeOlderWeeks(db);
  await db.runAsync('UPDATE item_base SET fresh = 0 WHERE fresh = 1');
  return reminders || merged || closed;
}
