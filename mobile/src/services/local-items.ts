import { addDays } from '../lib/dates';
import { WEEK_LENGTH } from '../lib/measurementWeek';
import { comparableName } from '../lib/names';
import { ALL_WEEKDAYS } from '../lib/schedule';
import type { LocalDatabase } from './local-schema';

/**
 * Lembretes, planos, ciclos, doses, pulos, remédios sem horário e tomadas, semanas, pausas, nome e dados da pessoa vistos como itens { kind, key, data }.
 *
 * Os dados ficam nas tabelas de sempre; `item_base` guarda a última versão que o servidor tem
 * de cada um. A pendência não é uma marca, é a diferença entre os dois: por isso uma edição feita
 * durante o envio continua pendente. Item com base e sem linha local foi excluído aqui.
 */
export const ITEM_KINDS = [
  // O plano e o ciclo logo depois do lembrete, para subirem no mesmo lote: sem eles, o outro aparelho tocaria em dias errados.
  'profile', 'reminder', 'plan', 'cycle', 'dose', 'week', 'pause', 'about', 'skip', 'sex', 'as_needed', 'intake',
] as const;
/** Um servidor anterior a estes tipos os recusa. Eles esperam a atualização dele, sem parecer um erro. */
const NEWER_KINDS: readonly string[] = ['about', 'plan', 'skip', 'sex', 'cycle', 'as_needed', 'intake'];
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
    case 'about': return `json_object('birth_date', ${column('birth_date')}, 'purpose', ${column('purpose')},
      'pregnant', json(CASE ${column('pregnant')} WHEN 1 THEN 'true' WHEN 0 THEN 'false' ELSE 'null' END))`;
    case 'plan': return `json_object('dose', ${column('dose')}, 'weekdays', ${column('weekdays')}, 'since', ${column('since')},
      'ends_on', ${column('ends_on')}, 'alarm', json(CASE WHEN ${column('alarm')} THEN 'true' ELSE 'false' END),
      'stock', ${column('stock')}, 'stock_at', ${column('stock_at')}, 'units', ${column('units')})`;
    case 'skip': return `json_object('name', ${column('name')}, 'reason', ${column('reason')}, 'skipped_at', ${column('skipped_at')})`;
    case 'sex': return `json_object('sex', ${column('sex')})`;
    case 'cycle': return `json_object('every_days', ${column('every_days')}, 'start', ${column('start')})`;
    case 'as_needed': return `json_object('name', ${column('name')}, 'dose', ${column('dose')}, 'min_hours', ${column('min_hours')})`;
    case 'intake': return `json_object('medication_key', ${column('medication_key')}, 'name', ${column('name')}, 'dose', ${column('dose')},
      'taken_at', ${column('taken_at')})`;
  }
}

const own = (name: string) => name;
const LOCAL_ITEMS = `
  SELECT 'profile' AS kind, 'profile' AS key, ${dataSql('profile', () => 'value')} AS data FROM meta WHERE key = 'profile_name'
  UNION ALL SELECT 'reminder', key, ${dataSql('reminder', own)} FROM medication_reminders
  UNION ALL SELECT 'dose', reminder_key || '|' || day, ${dataSql('dose', own)} FROM medication_doses
  UNION ALL SELECT 'week', key, ${dataSql('week', own)} FROM measurement_weeks
  UNION ALL SELECT 'pause', day, ${dataSql('pause', own)} FROM streak_pauses
  UNION ALL SELECT 'about', 'about', ${dataSql('about', own)} FROM about
  UNION ALL SELECT 'plan', reminder_key, ${dataSql('plan', own)} FROM reminder_plans
  UNION ALL SELECT 'skip', reminder_key || '|' || day, ${dataSql('skip', own)} FROM medication_skips
  UNION ALL SELECT 'sex', 'sex', ${dataSql('sex', () => 'value')} FROM meta WHERE key = 'sex'
  UNION ALL SELECT 'cycle', reminder_key, ${dataSql('cycle', own)} FROM reminder_cycles
  UNION ALL SELECT 'as_needed', key, ${dataSql('as_needed', own)} FROM as_needed
  UNION ALL SELECT 'intake', key, ${dataSql('intake', own)} FROM intakes`;

/** Sem revisão, o item ainda não foi visto no banco atual do servidor. */
const PENDING_ITEMS = `
  WITH local AS (${LOCAL_ITEMS}),
    removed AS (SELECT kind, key FROM item_base EXCEPT SELECT kind, key FROM local)
  SELECT local.kind, local.key, local.data FROM local LEFT JOIN item_base AS base ON base.kind = local.kind AND base.key = local.key
    WHERE base.data IS NOT local.data OR base.revision IS NULL
  UNION ALL SELECT kind, key, NULL FROM removed`;

/** Para a pessoa, um lembrete, o plano e o ciclo dele são uma alteração só. */
export async function countPendingItems(db: LocalDatabase): Promise<number> {
  return (await db.getAllAsync<{ count: number }>(
    `SELECT COUNT(DISTINCT CASE WHEN kind IN ('plan', 'cycle') THEN 'reminder' ELSE kind END || ':' || key) AS count FROM (${PENDING_ITEMS})`))[0].count;
}

// Os lembretes sobem antes das doses deles.
const RANK = `CASE kind ${ITEM_KINDS.map((kind, index) => `WHEN '${kind}' THEN ${index}`).join(' ')} END`;

/** Pendências em ordem fixa, a partir da última já tratada. */
export function readPendingItems(db: LocalDatabase, after: PendingItem | null, limit: number): Promise<PendingItem[]> {
  return db.getAllAsync<PendingItem>(
    `SELECT kind, key, data FROM (${PENDING_ITEMS}) WHERE (${RANK}, key) > (?, ?) ORDER BY ${RANK}, key LIMIT ?`,
    [after ? ITEM_KINDS.indexOf(after.kind) : -1, after?.key ?? '', limit]);
}

/** Todos os itens deste arquivo, para a cópia de segurança. */
export function readAllItems(db: LocalDatabase): Promise<{ kind: ItemKind; key: string; data: string }[]> {
  return db.getAllAsync(`SELECT kind, key, data FROM (${LOCAL_ITEMS}) ORDER BY ${RANK}, key`);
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
const MARK_DAY = `substr(${KEY}, instr(${KEY}, '|') + 1)`;

const WRITE: Record<ItemKind, string> = {
  profile: `INSERT INTO meta (key, value) SELECT 'profile_name', ${field('name')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  // Regravar pela key preserva o id local, que identifica o aviso agendado.
  reminder: `INSERT INTO medication_reminders (key, name, hour, minute, enabled)
    SELECT ${KEY}, ${field('name')}, ${field('hour')}, ${field('minute')}, ${field('enabled')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET name = excluded.name, hour = excluded.hour, minute = excluded.minute, enabled = excluded.enabled`,
  dose: `INSERT INTO medication_doses (reminder_key, day, taken_at, name)
    SELECT ${REMINDER_KEY}, ${MARK_DAY}, ${field('taken_at')}, ${field('name')} FROM json_each(?) WHERE true
    ON CONFLICT(reminder_key, day) DO UPDATE SET taken_at = excluded.taken_at, name = excluded.name`,
  week: `INSERT INTO measurement_weeks (key, started_on, ended_on)
    SELECT ${KEY}, ${field('started_on')}, ${field('ended_on')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET started_on = excluded.started_on, ended_on = excluded.ended_on`,
  pause: `INSERT INTO streak_pauses (day) SELECT ${KEY} FROM json_each(?) WHERE true ON CONFLICT(day) DO NOTHING`,
  about: `INSERT INTO about (id, birth_date, purpose, pregnant)
    SELECT 1, ${field('birth_date')}, ${field('purpose')}, ${field('pregnant')} FROM json_each(?) WHERE true
    ON CONFLICT(id) DO UPDATE SET birth_date = excluded.birth_date, purpose = excluded.purpose, pregnant = excluded.pregnant`,
  plan: `INSERT INTO reminder_plans (reminder_key, dose, weekdays, since, ends_on, alarm, stock, stock_at, units)
    SELECT ${KEY}, ${field('dose')}, ${field('weekdays')}, ${field('since')}, ${field('ends_on')}, ${field('alarm')},
      ${field('stock')}, ${field('stock_at')}, ${field('units')} FROM json_each(?) WHERE true
    ON CONFLICT(reminder_key) DO UPDATE SET dose = excluded.dose, weekdays = excluded.weekdays, since = excluded.since,
      ends_on = excluded.ends_on, alarm = excluded.alarm, stock = excluded.stock, stock_at = excluded.stock_at, units = excluded.units`,
  skip: `INSERT INTO medication_skips (reminder_key, day, name, reason, skipped_at)
    SELECT ${REMINDER_KEY}, ${MARK_DAY}, ${field('name')}, ${field('reason')}, ${field('skipped_at')} FROM json_each(?) WHERE true
    ON CONFLICT(reminder_key, day) DO UPDATE SET name = excluded.name, reason = excluded.reason, skipped_at = excluded.skipped_at`,
  sex: `INSERT INTO meta (key, value) SELECT 'sex', ${field('sex')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  cycle: `INSERT INTO reminder_cycles (reminder_key, every_days, start) SELECT ${KEY}, ${field('every_days')}, ${field('start')} FROM json_each(?) WHERE true
    ON CONFLICT(reminder_key) DO UPDATE SET every_days = excluded.every_days, start = excluded.start`,
  as_needed: `INSERT INTO as_needed (key, name, dose, min_hours)
    SELECT ${KEY}, ${field('name')}, ${field('dose')}, ${field('min_hours')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET name = excluded.name, dose = excluded.dose, min_hours = excluded.min_hours`,
  intake: `INSERT INTO intakes (key, medication_key, name, dose, taken_at)
    SELECT ${KEY}, ${field('medication_key')}, ${field('name')}, ${field('dose')}, ${field('taken_at')} FROM json_each(?) WHERE true
    ON CONFLICT(key) DO UPDATE SET medication_key = excluded.medication_key, name = excluded.name, dose = excluded.dose, taken_at = excluded.taken_at`,
};

const REMOVE: Record<ItemKind, string> = {
  profile: "DELETE FROM meta WHERE key = 'profile_name' AND EXISTS (SELECT 1 FROM json_each(?))",
  reminder: `DELETE FROM medication_reminders WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
  dose: `DELETE FROM medication_doses WHERE (reminder_key, day) IN (SELECT ${REMINDER_KEY}, ${MARK_DAY} FROM json_each(?))`,
  week: `DELETE FROM measurement_weeks WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
  pause: `DELETE FROM streak_pauses WHERE day IN (SELECT ${KEY} FROM json_each(?))`,
  about: 'DELETE FROM about WHERE EXISTS (SELECT 1 FROM json_each(?))',
  plan: `DELETE FROM reminder_plans WHERE reminder_key IN (SELECT ${KEY} FROM json_each(?))`,
  skip: `DELETE FROM medication_skips WHERE (reminder_key, day) IN (SELECT ${REMINDER_KEY}, ${MARK_DAY} FROM json_each(?))`,
  sex: "DELETE FROM meta WHERE key = 'sex' AND EXISTS (SELECT 1 FROM json_each(?))",
  cycle: `DELETE FROM reminder_cycles WHERE reminder_key IN (SELECT ${KEY} FROM json_each(?))`,
  as_needed: `DELETE FROM as_needed WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
  intake: `DELETE FROM intakes WHERE key IN (SELECT ${KEY} FROM json_each(?))`,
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
    // Restaurado de uma cópia e nunca visto no servidor desde então: quem restaurou quer de volta o que tinha excluído.
    } else if (pending || local === null || (revision === null && known === null)) forget.push(item);
    else drop.push(item);
  }
  await keepPlans(db, drop, forget);
  await writeOutcomes(db, { adopt, link, drop, forget });
  for (const { kind, key } of drop) if (kind === 'reminder') await deletePlan(db, key);
  return adopt.length + drop.length > 0;
}

/**
 * Um plano só é excluído junto com o lembrete. Se este continua aqui, porque foi editado, o plano também
 * fica e volta a subir: sem ele, o remédio tocaria em dias errados. O ciclo segue a mesma regra, mas também
 * sai sozinho, quando a pessoa troca "a cada 3 dias" por outros dias.
 */
async function keepPlans(db: LocalDatabase, drop: RemoteItem[], forget: RemoteItem[]): Promise<void> {
  const parts = drop.filter(item => item.kind === 'plan' || item.kind === 'cycle');
  if (!parts.length) return;
  const states = await readStates(db, parts.flatMap(({ key }) => [{ kind: 'reminder', key }, { kind: 'plan', key }] as const));
  const has = (items: RemoteItem[], kind: ItemKind, key: string) => items.some(item => item.kind === kind && item.key === key);
  /** Excluído no servidor nesta página ou em uma anterior, que já apagou a base. */
  const isGone = (kind: ItemKind, key: string) => has(drop, kind, key) || has(forget, kind, key) || states.get(stateKey({ kind, key }))!.base === null;
  for (const part of parts) {
    if (states.get(stateKey({ kind: 'reminder', key: part.key }))!.local === null || has(drop, 'reminder', part.key)) continue;
    if (part.kind === 'cycle' && !isGone('reminder', part.key) && !isGone('plan', part.key)) continue;
    drop.splice(drop.indexOf(part), 1);
    forget.push(part);
  }
}

/** O plano e o ciclo saem junto com o lembrete, inclusive quando quem o excluiu foi uma versão do app que não os conhece. */
export async function deletePlan(db: LocalDatabase, key: string): Promise<void> {
  const removed = await db.runAsync('DELETE FROM reminder_plans WHERE reminder_key = ?', [key]);
  if (removed.changes) await markItemDeleted(db, 'plan', key);
  await deleteCycle(db, key);
}

export async function deleteCycle(db: LocalDatabase, key: string): Promise<void> {
  const removed = await db.runAsync('DELETE FROM reminder_cycles WHERE reminder_key = ?', [key]);
  if (removed.changes) await markItemDeleted(db, 'cycle', key);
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
  const accepted = results.filter(result => result.status === 'ok').length;
  sent.forEach((snapshot, index) => {
    const result = results[index];
    if (result.status === 'invalid') rejected += Number(!NEWER_KINDS.includes(snapshot.kind));
    else if (snapshot.data === null) forget.push({ kind: snapshot.kind, key: snapshot.key, data: null, updated_at: '', revision: 0 });
    // Guarda aqui o que o servidor gravou, para não reenviar para sempre se ele normalizar algo.
    else if (states.get(stateKey(snapshot))!.local === snapshot.data) adopt.push({ item: result.item!, fresh: false });
    else link.push(result.item!);
  });
  await writeOutcomes(db, { adopt, link, forget });
  return { accepted, rejected };
}

/** O servidor é outro, ou voltou de um backup: as bases ficam, mas não valem mais como prova do que ele tem. */
export async function unlinkItems(db: LocalDatabase): Promise<void> {
  await db.runAsync('UPDATE item_base SET revision = NULL, fresh = 0');
}

/**
 * Acrescenta itens de uma cópia de segurança; os que já existem ficam como estão. A base sem revisão
 * faz cada um subir, e deixa vencer o que o servidor tiver de mais novo.
 */
export async function addItems(db: LocalDatabase, items: { kind: ItemKind; key: string; data: ItemData }[]): Promise<number> {
  const states = await readStates(db, [...items, ...items.filter(({ kind }) => kind === 'cycle').map(({ key }) => ({ kind: 'reminder' as const, key }))]);
  const isMissing = (item: { kind: string; key: string }) => states.get(stateKey(item))!.local === null;
  const missing = [...new Map(items.map(item => [stateKey(item), item])).values()].filter(item => isMissing(item)
    // Um lembrete que já está aqui sem ciclo é assim de propósito: a cópia não pode mudar os dias dele.
    && (item.kind !== 'cycle' || isMissing({ kind: 'reminder', key: item.key })));
  for (const kind of ITEM_KINDS) {
    const rows = missing.filter(item => item.kind === kind);
    if (!rows.length) continue;
    await db.runAsync(WRITE[kind], [JSON.stringify(rows)]);
    await db.runAsync(
      `INSERT INTO item_base (kind, key, data) SELECT '${kind}', ${KEY}, ${dataSql(kind, field)} FROM json_each(?) WHERE true
       ON CONFLICT(kind, key) DO UPDATE SET data = excluded.data, revision = NULL, updated_at = NULL, fresh = 0`, [JSON.stringify(rows)]);
  }
  await closeOlderWeeks(db);
  return missing.length;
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

interface CycleRow { reminder_key: string; every_days: number; start: string }
interface PlanRow {
  reminder_key: string; dose: string | null; weekdays: number; since: string | null; ends_on: string | null; alarm: number;
  stock: number | null; stock_at: string | null; units: number;
}

const defaultPlan = (key: string): PlanRow => ({
  reminder_key: key, dose: null, weekdays: ALL_WEEKDAYS, since: null, ends_on: null, alarm: 1, stock: null, stock_at: null, units: 1,
});

/** Um com ciclo e outro sem, ou ciclos que começam em dias diferentes: juntar mudaria os dias de um dos dois. */
const sameCycle = (local: CycleRow | undefined, remote: CycleRow | undefined) =>
  local?.every_days === remote?.every_days && local?.start === remote?.start;

/** Remédios como a varfarina têm doses diferentes conforme o dia: dose diferente, ou dias que não se cruzam, não é repetição. */
function canMerge(local: PlanRow | undefined, remote: PlanRow | undefined): boolean {
  const sameDose = !local?.dose || !remote?.dose || comparableName(local.dose) === comparableName(remote.dose);
  return sameDose && ((local?.weekdays ?? ALL_WEEKDAYS) & (remote?.weekdays ?? ALL_WEEKDAYS)) !== 0;
}

/** Na dúvida, avisar: juntar não pode calar um dia, um alarme ou o fim de um tratamento mais longo. */
function mergePlans(key: string, local: PlanRow, remote: PlanRow): PlanRow {
  const stock = remote.stock === null && local.stock !== null ? local : remote;
  return {
    reminder_key: key, dose: remote.dose ?? local.dose, weekdays: local.weekdays | remote.weekdays,
    since: local.since && remote.since ? (local.since < remote.since ? local.since : remote.since) : null,
    ends_on: local.ends_on && remote.ends_on ? (local.ends_on > remote.ends_on ? local.ends_on : remote.ends_on) : null,
    alarm: local.alarm || remote.alarm ? 1 : 0, stock: stock.stock, stock_at: stock.stock_at, units: stock.units,
  };
}

async function writePlanRow(db: LocalDatabase, plan: PlanRow): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO reminder_plans (reminder_key, dose, weekdays, since, ends_on, alarm, stock, stock_at, units) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [plan.reminder_key, plan.dose, plan.weekdays, plan.since, plan.ends_on, plan.alarm, plan.stock, plan.stock_at, plan.units]);
}

/** O mesmo remédio no mesmo horário, criado em dois aparelhos antes de sincronizar, tocaria duas vezes. */
async function mergeReminders(db: LocalDatabase): Promise<boolean> {
  const { fresh, unsent } = await readCandidates<ReminderRow>(db, 'reminder', 'medication_reminders');
  if (!unsent.length) return false;
  const plans = new Map((await db.getAllAsync<PlanRow>('SELECT * FROM reminder_plans')).map(plan => [plan.reminder_key, plan]));
  const cycles = new Map((await db.getAllAsync<CycleRow>('SELECT * FROM reminder_cycles')).map(cycle => [cycle.reminder_key, cycle]));
  let merged = false;
  for (const local of unsent) {
    const localPlan = plans.get(local.key);
    const remote = fresh.find(item => item.hour === local.hour && item.minute === local.minute
      && comparableName(item.name) === comparableName(local.name) && canMerge(localPlan, plans.get(item.key))
      && sameCycle(cycles.get(local.key), cycles.get(item.key)));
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
    const remotePlan = plans.get(remote.key);
    if (localPlan || remotePlan) {
      const plan = mergePlans(remote.key, localPlan ?? defaultPlan(local.key), remotePlan ?? defaultPlan(remote.key));
      await writePlanRow(db, plan);
      plans.set(remote.key, plan);
    }
    // O ciclo é igual ao do que fica.
    await deletePlan(db, local.key);
    for (const [table, columns] of [['medication_doses', 'taken_at, name'], ['medication_skips', 'skipped_at, name, reason']]) {
      await db.runAsync(
        `INSERT INTO ${table} (reminder_key, day, ${columns})
         SELECT ?, day, ${columns} FROM ${table} WHERE reminder_key = ? ON CONFLICT(reminder_key, day) DO NOTHING`,
        [remote.key, local.key]);
      await db.runAsync(`DELETE FROM ${table} WHERE reminder_key = ?`, [local.key]);
    }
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
