import type { MedicationReminder, ReminderPlan } from '../types';
import { addDays, dayKey, dayToDate } from './dates';

/** Um bit por dia da semana, no índice de Date.getDay(): domingo é 1, sábado é 64. */
export const ALL_WEEKDAYS = 127;

/** O que vale para um lembrete sem plano: todos os dias, com alarme. */
export const DEFAULT_PLAN: Readonly<ReminderPlan> = {
  dose: null, weekdays: ALL_WEEKDAYS, since: null, endsOn: null, alarm: true, stock: null, stockAt: null, units: 1,
};

export function hasWeekday(weekdays: number, index: number): boolean {
  return (weekdays & (1 << index)) !== 0;
}

export function toggleWeekday(weekdays: number, index: number): number {
  return weekdays ^ (1 << index);
}

/** O lembrete vale neste dia? Não olha se ele está ligado nem quando começou. */
export function isScheduledOn(plan: Pick<ReminderPlan, 'weekdays' | 'endsOn'>, day: string): boolean {
  return hasWeekday(plan.weekdays, dayToDate(day).getDay()) && (!plan.endsOn || day <= plan.endsOn);
}

/** O instante do horário neste dia, no relógio deste aparelho. */
export function slotOn(day: string, { hour, minute }: { hour: number; minute: number }): Date {
  const date = dayToDate(day);
  date.setHours(hour, minute, 0, 0);
  return date;
}

/** A próxima vez depois de agora, ou null se já terminou. */
export function nextOccurrence(reminder: Pick<MedicationReminder, 'hour' | 'minute'> & { plan: Pick<ReminderPlan, 'weekdays' | 'endsOn'> }, now: Date): Date | null {
  const today = dayKey(now);
  // Oito dias: hoje pode já ter passado, e a próxima ser no mesmo dia da semana que vem.
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(today, offset);
    const slot = slotOn(day, reminder);
    if (slot > now && isScheduledOn(reminder.plan, day)) return slot;
  }
  return null;
}

/** O primeiro dia em que um lembrete feito agora pode ser cobrado: hoje, se o horário não passou. */
export function firstDay(time: { hour: number; minute: number }, now: Date): string {
  const today = dayKey(now);
  return slotOn(today, time) > now ? today : addDays(today, 1);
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
