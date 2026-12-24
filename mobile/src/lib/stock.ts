import type { ReminderPlan } from '../types';
import { addDays, dayNumber } from './dates';
import { isScheduledOn } from './schedule';

/** Comprimidos que restam. `taken` são as doses marcadas desde `stockAt`. null = a pessoa não controla. */
export function stockLeft(plan: Pick<ReminderPlan, 'stock' | 'units'>, taken: number): number | null {
  return plan.stock === null ? null : Math.max(0, plan.stock - plan.units * taken);
}

/**
 * Em quantos dias falta comprimido para uma dose; 0 = já falta para a de hoje. null se a pessoa não
 * controla ou se o tratamento termina antes. `doneToday`: a dose de hoje já foi marcada ou pulada.
 */
export function daysUntilOut(
  plan: Pick<ReminderPlan, 'weekdays' | 'endsOn' | 'units'>, left: number | null, today: string, doneToday: boolean,
): number | null {
  if (left === null || !plan.weekdays) return null;
  let doses = Math.floor(left / plan.units);
  let day = doneToday ? addDays(today, 1) : today;
  let perWeek = 0;
  for (let index = 0; index < 7; index++) perWeek += (plan.weekdays >> index) & 1;
  const weeks = Math.floor(doses / perWeek);
  day = addDays(day, weeks * 7);
  doses -= weeks * perWeek;
  while (!plan.endsOn || day <= plan.endsOn) {
    if (isScheduledOn(plan, day) && doses-- <= 0) return dayNumber(day) - dayNumber(today);
    day = addDays(day, 1);
  }
  return null;
}
