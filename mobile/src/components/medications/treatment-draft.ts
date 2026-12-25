import { formatTime, plural } from "@/components/settings/format";
import { formatDay, parseCount, parseDate, readTime, two, type TimeErrors, type TimeText } from "@/components/settings/reminder-model";
import { addDays, dayKey, dayNumber } from "@/lib/dates";
import {
  ALL_WEEKDAYS, countDoses, detectInterval, firstDay, INTERVAL_HOURS, intervalTimes, isScheduledOn, lastDayFor, nextOccurrence, slotOn, type Schedule,
} from "@/lib/schedule";
import type { MedicationReminder, ReminderPlan } from "@/types";

/**
 * O que o formulário mostra e como lê o que foi digitado. Cada parte tem um valor inicial, tirado do
 * remédio como ele está agora; o rascunho guarda por cima só o que a pessoa mexeu.
 */

export interface Time { hour: number; minute: number }
/** Com id, é um horário que já existe. */
export interface Slot extends Time { id?: number }
export type IntervalHours = (typeof INTERVAL_HOURS)[number];
type Saved = readonly Pick<MedicationReminder, "id" | "hour" | "minute">[];

export const MAX_TIMES = 6;
const MAX_DAYS = 999;
export const EMPTY_TIME: TimeText = { hour: "", minute: "" };
const toText = ({ hour, minute }: Time): TimeText => ({ hour: two(hour), minute: two(minute) });

export interface Times {
  mode: "fixed" | "interval";
  /** Horários prontos escolhidos, só ao criar */
  presets: number[];
  /** Horários gravados que mudaram, pelo id */
  changed: Readonly<Record<number, TimeText>>;
  /** ids dos que saem */
  removed: number[];
  added: TimeText[];
  hours: IntervalHours | null;
  /** A primeira dose do dia, de onde o intervalo é contado */
  first: TimeText;
}
export interface TimesProblems { rows?: TimeErrors[]; first?: TimeErrors; hours?: string; choice?: string }

export function initialTimes(saved: Saved): Times {
  const hours = detectInterval(saved) as IntervalHours | null;
  return { mode: hours ? "interval" : "fixed", presets: [], changed: {}, removed: [], added: [], hours, first: saved.length ? toText(saved[0]) : EMPTY_TIME };
}

/** Os horários digitáveis, na ordem da tela. */
export function timeRows({ changed, removed, added }: Times, saved: Saved): { id?: number; text: TimeText }[] {
  return [
    ...saved.filter(({ id }) => !removed.includes(id)).map(item => ({ id: item.id, text: changed[item.id] ?? toText(item) })),
    ...added.map(text => ({ text })),
  ];
}

const minutesOf = ({ hour, minute }: Time) => hour * 60 + minute;
const byTime = (a: Time, b: Time) => minutesOf(a) - minutesOf(b);

/** Cada horário gravado passa a ser o mais perto dele: as doses de hoje já marcadas continuam fazendo sentido. */
function keepIds(times: Time[], saved: Saved): Slot[] {
  const pairs = saved.flatMap(({ id, ...from }) => times.map((time, index) => ({ id, index, distance: Math.abs(minutesOf(from) - minutesOf(time)) })))
    .sort((a, b) => a.distance - b.distance);
  const ids = new Map<number, number>();
  for (const { id, index } of pairs) if (!ids.has(index) && ![...ids.values()].includes(id)) ids.set(index, id);
  return times.map((time, index) => (ids.has(index) ? { id: ids.get(index), ...time } : time));
}

/** Os horários válidos, em ordem do relógio, e o que falta corrigir. */
export function readTimes(times: Times, saved: Saved): { slots: Slot[]; problems: TimesProblems } {
  if (times.mode === "interval") {
    const { time, errors } = readTime(times.first);
    const problems = { ...(times.hours ? {} : { hours: "Escolha de quantas em quantas horas." }), ...(time ? {} : { first: errors }) };
    return { problems, slots: time && times.hours ? keepIds(intervalTimes(time, times.hours), saved) : [] };
  }
  const problems: TimesProblems = {};
  const rows = timeRows(times, saved).map(({ id, text }) => ({ id, ...readTime(text) }));
  if (rows.some(({ time }) => !time)) problems.rows = rows.map(({ errors }) => errors);
  const slots = [
    ...times.presets.map((hour): Slot => ({ hour, minute: 0 })),
    ...rows.flatMap(({ id, time }): Slot[] => (time ? [id === undefined ? time : { id, ...time }] : [])),
  ].sort(byTime);
  const twice = slots.find((slot, index) => index > 0 && byTime(slots[index - 1], slot) === 0);
  if (!times.presets.length && !rows.length) problems.choice = "Escolha pelo menos um horário.";
  else if (twice) problems.choice = `O horário ${formatTime(twice)} está repetido.`;
  return { slots, problems };
}

export const sameTimes = (slots: Slot[], saved: Saved) =>
  slots.length === saved.length && saved.every(item => slots.some(slot => slot.id === item.id && byTime(slot, item) === 0));

export interface Days {
  kind: "daily" | "weekdays" | "alternate" | "every";
  weekdays: number;
  /** De quantos em quantos dias, como digitado */
  every: string;
  /** Dia da próxima dose do ciclo, dd/mm/aaaa */
  next: string;
  /** "Outra data" escolhida, mesmo que ainda vazia */
  otherDate: boolean;
}

/** Ainda dá para tomar hoje em algum destes horários? */
export const opensToday = (times: Time[], now: Date) => !times.length || times.some(time => slotOn(dayKey(now), time) > now);

/** O dia da próxima dose, ou null se não há mais nenhuma. */
export function nextDoseDay(times: readonly Time[], plan: Schedule, now: Date): string | null {
  const next = times.flatMap(time => nextOccurrence({ ...time, plan }, now) ?? []).sort((a, b) => a.getTime() - b.getTime())[0];
  return next ? dayKey(next) : null;
}

export function initialDays(plan: Schedule, times: Time[], now: Date): Days {
  const today = dayKey(now);
  // Sem olhar o último dia: ao reabrir um tratamento que terminou, a tela mostra quando o ciclo gravado cairia.
  const next = (plan.everyDays ? nextDoseDay(times, { ...plan, endsOn: null }, now) : null) ?? (opensToday(times, now) ? today : addDays(today, 1));
  return {
    kind: plan.everyDays ? (plan.everyDays === 2 ? "alternate" : "every") : plan.weekdays === ALL_WEEKDAYS ? "daily" : "weekdays",
    weekdays: plan.weekdays, every: plan.everyDays ? String(plan.everyDays) : "", next: formatDay(next), otherDate: false,
  };
}

export interface DaysProblems { weekdays?: string; every?: string; next?: string }
type Repetition = Pick<ReminderPlan, "weekdays" | "everyDays" | "cycleStart">;

/** Os dias escolhidos. `plan` é o gravado: sem mudança de verdade, o ciclo continua contado de onde era. */
export function readDays(days: Days, plan: Schedule, times: Time[], now: Date): { repetition: Repetition; problems: DaysProblems } {
  const weekly = { everyDays: null, cycleStart: null };
  if (days.kind === "daily") return { repetition: { weekdays: ALL_WEEKDAYS, ...weekly }, problems: {} };
  if (days.kind === "weekdays") {
    return { repetition: { weekdays: days.weekdays, ...weekly }, problems: days.weekdays ? {} : { weekdays: "Escolha pelo menos um dia." } };
  }
  const count = days.kind === "alternate" ? 2 : parseCount(days.every, 90);
  const everyDays = count && count >= 2 ? count : null;
  const saved = initialDays(plan, times, now);
  if (plan.everyDays && everyDays === plan.everyDays && days.next === saved.next) {
    return { repetition: { weekdays: ALL_WEEKDAYS, everyDays, cycleStart: plan.cycleStart }, problems: {} };
  }
  const next = parseDate(days.next);
  const today = dayKey(now);
  const problems: DaysProblems = {};
  if (!everyDays) problems.every = "Digite um número inteiro, de 2 a 90.";
  if (!next) problems.next = "Digite uma data que exista, como 31/12/2027.";
  else if (next < today) problems.next = "Essa data já passou.";
  else if (next === today && !opensToday(times, now)) problems.next = "Os horários de hoje já passaram. Escolha amanhã ou outra data.";
  const valid = everyDays && next && !problems.next;
  return { repetition: { weekdays: ALL_WEEKDAYS, ...(valid ? { everyDays, cycleStart: next } : weekly) }, problems };
}

export interface Duration {
  kind: "never" | "days" | "until";
  /** Quantos dias, como digitado */
  days: string;
  /** Último dia, dd/mm/aaaa */
  until: string;
}

export const initialDuration = ({ endsOn }: Pick<ReminderPlan, "endsOn">): Duration =>
  ({ kind: endsOn ? "until" : "never", days: "", until: endsOn ? formatDay(endsOn) : "" });

export interface DurationRead {
  /** Último dia do horário que acaba por último; null = sem fim, ou ainda com erro */
  endsOn: string | null;
  days?: number;
  /** Doses de agora até o fim; null = sem fim, ou longe demais para contar */
  total: number | null;
  problem?: string;
}

/**
 * Até quando vai o tratamento e quantas doses faltam, contando de agora. `saved` são os lembretes gravados,
 * se a pessoa não mexeu na duração: o último dia de cada horário pode ser um antes do que aparece na tela.
 */
export function readDuration(duration: Duration, repetition: Repetition, times: Slot[], now: Date, saved: readonly MedicationReminder[] = []): DurationRead {
  const open: DurationRead = { endsOn: null, total: null };
  if (duration.kind === "never") return open;
  if (duration.kind === "days") {
    const days = parseCount(duration.days, MAX_DAYS);
    if (!days) return { ...open, problem: `Digite um número inteiro, de 1 a ${MAX_DAYS}.` };
    const endsOn = times.map(time => lastDayFor(time, days, now, repetition)).sort().at(-1) ?? null;
    const total = countDoses(times, repetition, days, now);
    return { endsOn, days, total, problem: times.length && !total ? "Nesse tempo não há nenhuma dose. Confira os dias em Mais opções." : undefined };
  }
  const endsOn = parseDate(duration.until);
  if (!endsOn) return { ...open, problem: "Digite uma data que exista, como 31/12/2027." };
  const lastDay = ({ id }: Slot) => saved.find(item => item.id === id)?.plan.endsOn ?? endsOn;
  // Cada horário tem o seu primeiro dia.
  const spans = times.map(time => ({ time, days: dayNumber(lastDay(time)) - dayNumber(firstDay(time, now, repetition)) + 1 }));
  const total = spans.some(({ days }) => days > MAX_DAYS) ? null : spans.reduce((sum, { time, days }) => sum + countDoses([time], repetition, days, now), 0);
  return { endsOn, total, problem: times.length && total === 0 ? "Até essa data não há mais nenhum dia e horário deste remédio." : undefined };
}

/** "21 doses, até 02/01/2027"; null sem data para acabar. */
export function describeEnd({ endsOn, total }: DurationRead): string | null {
  if (!endsOn) return null;
  return total === null ? `Até ${formatDay(endsOn)}` : `${plural(total, "dose", "doses")}, até ${formatDay(endsOn)}`;
}

/** "hoje", "amanhã" ou a data. */
export function describeDay(day: string, now: Date): string {
  const today = dayKey(now);
  return day === today ? "hoje" : day === addDays(today, 1) ? "amanhã" : formatDay(day);
}

/** Dois esquemas têm dose no mesmo dia, neste horário, no próximo ano? Dias alternados entre duas doses diferentes não têm. */
export function overlaps(time: Time, a: Schedule, b: Schedule, now: Date): boolean {
  const from = firstDay(time, now);
  return Array.from({ length: 366 }, (_, index) => addDays(from, index)).some(day => isScheduledOn(a, day) && isScheduledOn(b, day));
}
