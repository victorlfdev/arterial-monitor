import type { FamilyReminder, FamilySummary } from '../types';
import { dayKey } from './dates';
import { isScheduledOn, slotOn } from './schedule';

export interface FamilyDose {
  key: string;
  /** null = a pessoa não compartilha os nomes */
  name: string | null;
  hour: number;
  minute: number;
  /** 'unmarked': passou da hora sem marcação, o que não quer dizer que não tomou. 'later': ainda não chegou a hora. */
  status: 'taken' | 'skipped' | 'unmarked' | 'later';
  /** Instante UTC da marcação */
  at: string | null;
}

/** As doses de hoje, na data deste aparelho: o servidor manda até 3 dias porque não sabe o fuso. */
export function dosesToday({ reminders, doses }: Pick<FamilySummary, 'reminders' | 'doses'>, now: Date): FamilyDose[] {
  const today = dayKey(now);
  const marks = new Map(doses.filter(dose => dose.day === today).map(dose => [dose.reminderKey, dose]));
  const expected = (reminder: FamilyReminder) => isScheduledOn(reminder, today) && (!reminder.since || reminder.since <= today);
  return reminders
    // Uma dose marcada fora do esquema também aconteceu.
    .filter(reminder => marks.has(reminder.key) || expected(reminder))
    .map(reminder => {
      const { key, name, hour, minute } = reminder;
      const mark = marks.get(key);
      return { key, name, hour, minute, status: mark?.status ?? (slotOn(today, reminder) > now ? 'later' as const : 'unmarked' as const), at: mark?.at ?? null };
    })
    .sort((a, b) => a.hour - b.hour || a.minute - b.minute);
}
