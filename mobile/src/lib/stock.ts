import type { MedicationReminder } from '../types';
import { addDays, dayNumber } from './dates';
import { hasWeekday, isScheduledOn, WEEK_ORDER } from './schedule';

/**
 * Em quantos dias falta comprimido para uma dose de algum destes horários, que têm o mesmo esquema; 0 = já
 * falta para hoje. null se a pessoa não controla ou se o tratamento termina antes. `marked` tem "key|dia"
 * das doses já marcadas ou puladas.
 */
export function daysUntilNone(
  reminders: readonly Pick<MedicationReminder, 'key' | 'plan'>[], left: number | null, today: string, marked: ReadonlySet<string>,
): number | null {
  const { units, everyDays, cycleStart, weekdays } = reminders[0].plan;
  const daysPerRound = everyDays ? 1 : WEEK_ORDER.filter(index => hasWeekday(weekdays, index)).length;
  if (left === null || !daysPerRound) return null;
  const perRound = daysPerRound * reminders.length;
  const endless = reminders.some(({ plan }) => !plan.endsOn);
  let doses = Math.floor(left / units);
  let day = cycleStart && cycleStart > today ? cycleStart : today;
  // Só até amanhã pode haver dose já marcada, ou horário que ainda não começou: depois, pula semanas ou ciclos inteiros.
  const steady = addDays(day, 2);
  while (endless || reminders.some(({ plan }) => day <= plan.endsOn!)) {
    if (day === steady) {
      const rounds = Math.floor(doses / perRound);
      doses -= rounds * perRound;
      if (rounds) {
        day = addDays(day, rounds * (everyDays ?? 7));
        continue;
      }
    }
    for (const { key, plan } of reminders) {
      if (!isScheduledOn(plan, day) || (plan.since && plan.since > day) || marked.has(`${key}|${day}`)) continue;
      if (doses-- <= 0) return dayNumber(day) - dayNumber(today);
    }
    day = addDays(day, 1);
  }
  return null;
}
