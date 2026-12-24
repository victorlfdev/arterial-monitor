import type { FamilySummary } from '../types';
import { addDays, dayKey, dayNumber } from './dates';
import { isScheduledOn, slotOn } from './schedule';

const LATE_MS = 2 * 3_600_000;
/** Depois disto o aviso não ajuda mais. Também evita uma enxurrada na primeira conferida. */
const TOO_OLD_MS = 12 * 3_600_000;

export interface OverdueDose {
  /** vínculo|lembrete|dia: cada dose avisa uma única vez */
  id: string;
  message: string;
}

const clock = (hour: number, minute: number) => `${hour}h${minute ? String(minute).padStart(2, '0') : ''}`;

/** Doses previstas há mais de 2 horas e ainda sem marcação. O horário é o deste aparelho. */
export function overdueDoses(
  linkId: string, summary: FamilySummary, { now, notified, hideNames = false }: { now: Date; notified: ReadonlySet<string>; hideNames?: boolean },
): OverdueDose[] {
  const marked = new Set(summary.doses.map(dose => `${dose.reminderKey}|${dose.day}`));
  const person = summary.person.name?.trim() || summary.person.email;
  const today = dayKey(now);
  return [addDays(today, -1), today].flatMap(day => summary.reminders.flatMap(reminder => {
    const id = `${linkId}|${reminder.key}|${day}`;
    const late = now.getTime() - slotOn(day, reminder).getTime();
    if (late <= LATE_MS || late > TOO_OLD_MS || marked.has(`${reminder.key}|${day}`) || notified.has(id)) return [];
    if (!isScheduledOn(reminder, day) || (reminder.since && day < reminder.since)) return [];
    const what = hideNames || !reminder.name ? 'A dose' : reminder.name;
    return [{ id, message: `${what} das ${clock(reminder.hour, reminder.minute)} ainda não foi marcada por ${person}.` }];
  }));
}

/** Descarta os avisos de dias que não são mais conferidos. */
export function recentNotices(ids: readonly string[], now: Date): string[] {
  const oldest = dayNumber(dayKey(now)) - 3;
  return ids.filter(id => dayNumber(id.slice(id.lastIndexOf('|') + 1)) >= oldest);
}
