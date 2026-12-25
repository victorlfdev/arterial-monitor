import type { MedicationReminder, ReminderPlan } from '../types';
import { addDays, dayKey, dayNumber, dayToDate } from './dates';

/** Um bit por dia da semana, no índice de Date.getDay(): domingo é 1, sábado é 64. */
export const ALL_WEEKDAYS = 127;

/** O que vale para um lembrete sem plano: todos os dias, com alarme. */
export const DEFAULT_PLAN: Readonly<ReminderPlan> = {
  dose: null, weekdays: ALL_WEEKDAYS, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1,
  everyDays: null, cycleStart: null,
};

/** O que decide em que dias há dose. */
export type Schedule = Pick<ReminderPlan, 'weekdays' | 'endsOn' | 'everyDays' | 'cycleStart'>;

export function hasWeekday(weekdays: number, index: number): boolean {
  return (weekdays & (1 << index)) !== 0;
}

export function toggleWeekday(weekdays: number, index: number): number {
  return weekdays ^ (1 << index);
}

/** O lembrete vale neste dia? Não olha se ele está ligado nem quando começou. */
export function isScheduledOn({ weekdays, endsOn, everyDays, cycleStart }: Schedule, day: string): boolean {
  if (endsOn && day > endsOn) return false;
  if (everyDays && cycleStart) return day >= cycleStart && (dayNumber(day) - dayNumber(cycleStart)) % everyDays === 0;
  return hasWeekday(weekdays, dayToDate(day).getDay());
}

/** O instante do horário neste dia, no relógio deste aparelho. */
export function slotOn(day: string, { hour, minute }: { hour: number; minute: number }): Date {
  const date = dayToDate(day);
  date.setHours(hour, minute, 0, 0);
  return date;
}

/** A próxima vez depois de agora, ou null se já terminou. */
export function nextOccurrence(reminder: Pick<MedicationReminder, 'hour' | 'minute'> & { plan: Schedule }, now: Date): Date | null {
  const today = dayKey(now);
  const { everyDays, cycleStart } = reminder.plan;
  const from = cycleStart && cycleStart > today ? cycleStart : today;
  // Uma volta inteira: hoje pode já ter passado, e a próxima ser só no mesmo dia da semana que vem ou do ciclo.
  for (let offset = 0; offset <= (everyDays ?? 7); offset++) {
    const day = addDays(from, offset);
    const slot = slotOn(day, reminder);
    if (slot > now && isScheduledOn(reminder.plan, day)) return slot;
  }
  return null;
}

interface Time { hour: number; minute: number }

/**
 * O primeiro dia em que um lembrete feito agora pode ser cobrado: hoje, se o horário não passou. Um ciclo
 * marcado para começar mais tarde só conta de lá em diante.
 */
export function firstDay(time: Time, now: Date, plan?: Pick<ReminderPlan, 'cycleStart'>): string {
  const today = dayKey(now);
  const day = slotOn(today, time) > now ? today : addDays(today, 1);
  return plan?.cycleStart && plan.cycleStart > day ? plan.cycleStart : day;
}

/**
 * O último dia de um horário que dura `days` dias a partir de agora. Cada horário conta do seu primeiro dia:
 * de 8 em 8 horas por 7 dias dá 21 doses, mesmo começando à tarde. Passe o plano se houver ciclo.
 */
export function lastDayFor(time: Time, days: number, now: Date, plan?: Pick<ReminderPlan, 'cycleStart'>): string {
  return addDays(firstDay(time, now, plan), days - 1);
}

/** Total de doses de um tratamento de `days` dias que começa agora. */
export function countDoses(times: readonly Time[], plan: Omit<Schedule, 'endsOn'>, days: number, now: Date): number {
  let count = 0;
  for (const time of times) {
    const endsOn = lastDayFor(time, days, now, plan);
    for (let day = firstDay(time, now, plan); day <= endsOn; day = addDays(day, 1)) count += Number(isScheduledOn({ ...plan, endsOn }, day));
  }
  return count;
}

/** Intervalos que dividem o dia em partes iguais: só eles caem sempre nos mesmos horários. */
export const INTERVAL_HOURS = [4, 6, 8, 12, 24] as const;
const DAY_MINUTES = 24 * 60;

/** Os horários de "de 8 em 8 horas" a partir do primeiro, em ordem do relógio. */
export function intervalTimes(first: Time, hours: (typeof INTERVAL_HOURS)[number]): Time[] {
  return Array.from({ length: 24 / hours }, (_, index) => (first.hour * 60 + first.minute + index * hours * 60) % DAY_MINUTES)
    .sort((a, b) => a - b).map(minutes => ({ hour: Math.floor(minutes / 60), minute: minutes % 60 }));
}

/** O intervalo em horas que estes horários formam, ou null. O intervalo não é gravado. */
export function detectInterval(times: readonly Time[]): number | null {
  const hours = INTERVAL_HOURS.find(value => 24 / value === times.length);
  if (!hours || times.length < 2) return null;
  const minutes = times.map(({ hour, minute }) => hour * 60 + minute).sort((a, b) => a - b);
  return minutes.every((value, index) => value === minutes[0] + index * hours * 60) ? hours : null;
}

const SHORT = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
const LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** A semana na tela começa na segunda. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** "Todos os dias", "De segunda a sexta", "Só domingo" ou "Seg., qua. e sex." */
export function describeWeekdays(weekdays: number): string {
  const days = WEEK_ORDER.filter(index => hasWeekday(weekdays, index));
  if (days.length === 7) return 'Todos os dias';
  if (days.length === 0) return 'Nenhum dia';
  if (days.length === 1) return `Só ${LONG[days[0]]}`;
  if (weekdays === 0b0111110) return 'De segunda a sexta';
  const names = days.map(index => SHORT[index]);
  const text = `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
  return text[0].toUpperCase() + text.slice(1);
}

/** "Dia sim, dia não", "A cada 3 dias" ou, sem ciclo, os dias da semana. */
export function describeSchedule({ weekdays, everyDays }: Pick<ReminderPlan, 'weekdays' | 'everyDays'>): string {
  if (!everyDays) return describeWeekdays(weekdays);
  return everyDays === 2 ? 'Dia sim, dia não' : `A cada ${everyDays} dias`;
}
