import type { DoseMark, MedicationReminder } from '../types';
import { addDays } from './dates';
import { comparableName } from './names';
import { isScheduledOn, slotOn } from './schedule';

/** O app só sabe o que foi marcado: "sem marcação" não quer dizer que a pessoa não tomou. */
export interface AdherenceRow {
  /** key do lembrete; nos excluídos, o nome */
  id: string;
  name: string;
  /** Só nas marcas anteriores à última mudança do lembrete: o dia em que o esquema atual começou */
  before?: string;
  /** null quando o lembrete não existe mais */
  time: { hour: number; minute: number } | null;
  /**
   * Doses previstas no período; null quando não há como saber (lembrete desligado, excluído, ou antigo
   * e nunca marcado): mostre só o total marcado.
   */
  planned: number | null;
  taken: number;
  skipped: number;
  /** null junto com planned */
  unmarked: number | null;
  /** As puladas, da mais antiga para a mais recente */
  skips: { day: string; reason: string | null }[];
}

export interface Adherence {
  /** Os que têm previsão, por horário; depois os outros */
  rows: AdherenceRow[];
  /** Soma só das linhas com previsão, para "marcou 26 de 30" fazer sentido. null se não houver nenhuma. */
  total: { planned: number; taken: number; skipped: number; unmarked: number } | null;
}

/**
 * Doses de `from` a `to`, inclusive. Passe todas as marcações, não só as do período: a primeira delas
 * diz desde quando um lembrete antigo existe.
 */
export function adherence({ reminders, marks, from, to, now }: {
  reminders: readonly MedicationReminder[]; marks: readonly DoseMark[]; from: string; to: string; now: Date;
}): Adherence {
  const byReminder = new Map<string, DoseMark[]>();
  for (const mark of marks) {
    const list = byReminder.get(mark.reminderKey);
    if (list) list.push(mark);
    else byReminder.set(mark.reminderKey, [mark]);
  }
  const summarize = (id: string, name: string, time: AdherenceRow['time'], list: DoseMark[], planned: number | null): AdherenceRow => {
    const skips = list.filter(mark => mark.status === 'skipped').sort((a, b) => (a.day < b.day ? -1 : 1)).map(({ day, reason }) => ({ day, reason }));
    const taken = list.length - skips.length;
    return { id, name, time, planned, taken, skipped: skips.length, unmarked: planned === null ? null : planned - list.length, skips };
  };

  const withPlan: AdherenceRow[] = [];
  const others: AdherenceRow[] = [];
  for (const reminder of reminders) {
    const { key, name, hour, minute, plan } = reminder;
    const all = byReminder.get(key) ?? [];
    byReminder.delete(key);
    const start = plan.since ?? all.reduce<string | null>((first, { day }) => (!first || day < first ? day : first), null);
    if (!reminder.enabled || !start) {
      const inPeriod = all.filter(mark => mark.day >= from && mark.day <= to);
      if (inPeriod.length) others.push(summarize(key, name, { hour, minute }, inPeriod, null));
      continue;
    }
    const first = start > from ? start : from;
    const marked = all.filter(mark => mark.day >= first && mark.day <= to);
    // Uma dose marcada antes da hora, ou em um dia fora do esquema, também era uma dose.
    const planned = new Set(marked.map(mark => mark.day));
    for (let day = first; day <= to && slotOn(day, reminder) <= now; day = addDays(day, 1)) if (isScheduledOn(plan, day)) planned.add(day);
    if (planned.size) withPlan.push(summarize(key, name, { hour, minute }, marked, planned.size));
    // O esquema mudou no meio do período: o que foi marcado antes aparece, sem inventar quantas eram previstas.
    const earlier = all.filter(mark => mark.day >= from && mark.day <= to && mark.day < start);
    if (earlier.length) others.push({ ...summarize(`${key}|antes`, name, { hour, minute }, earlier, null), before: start });
  }

  const removed = new Map<string, DoseMark[]>();
  for (const list of byReminder.values()) {
    for (const mark of list) {
      if (mark.day < from || mark.day > to) continue;
      const id = comparableName(mark.name);
      removed.set(id, [...removed.get(id) ?? [], mark]);
    }
  }
  for (const [id, list] of removed) others.push(summarize(id, list[0].name, null, list, null));

  const minutes = ({ time }: AdherenceRow) => (time ? time.hour * 60 + time.minute : 0);
  withPlan.sort((a, b) => minutes(a) - minutes(b) || a.name.localeCompare(b.name, 'pt-BR'));
  others.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const sum = (field: 'planned' | 'taken' | 'skipped' | 'unmarked') => withPlan.reduce((total, row) => total + (row[field] ?? 0), 0);
  return {
    rows: [...withPlan, ...others],
    total: withPlan.length ? { planned: sum('planned'), taken: sum('taken'), skipped: sum('skipped'), unmarked: sum('unmarked') } : null,
  };
}
