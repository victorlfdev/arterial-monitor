import type { DoseMark, MedicationReminder, ReminderPlan } from '../types';
import { dayNumber, doseDay } from './dates';
import { comparableName } from './names';
import { daysUntilNone } from './stock';

/** Um remédio como na receita: os lembretes que só diferem na hora. É calculado, não gravado. */
export interface Treatment {
  /** key do primeiro lembrete */
  id: string;
  name: string;
  /** Por horário */
  reminders: MedicationReminder[];
  /** O que é comum a todos; endsOn é o maior. `since` é o do primeiro, e o estoque sai de treatmentStock. */
  plan: ReminderPlan;
  enabled: boolean;
}

/**
 * Junta os horários do mesmo tratamento. O último dia pode diferir em 1: quem começa à tarde toma a
 * primeira dose da manhã só no dia seguinte. Doses diferentes conforme o dia (varfarina) ficam separadas.
 */
export function groupReminders(reminders: readonly MedicationReminder[]): Treatment[] {
  const groups = new Map<string, MedicationReminder[][]>();
  const day = ({ plan }: MedicationReminder) => (plan.endsOn ? dayNumber(plan.endsOn) : 0);
  for (const reminder of [...reminders].sort((a, b) => day(a) - day(b))) {
    const { name, enabled, plan } = reminder;
    const id = JSON.stringify([
      comparableName(name), plan.dose && comparableName(plan.dose), plan.weekdays, plan.everyDays, plan.cycleStart, plan.units, plan.alarm, enabled, !plan.endsOn,
    ]);
    const group = groups.get(id) ?? [];
    groups.set(id, group);
    // Em ordem do último dia: basta comparar com o primeiro de cada parte.
    const last = group.at(-1);
    if (last && day(reminder) - day(last[0]) <= 1) last.push(reminder);
    else group.push([reminder]);
  }
  const byTime = (a: MedicationReminder, b: MedicationReminder) => a.hour - b.hour || a.minute - b.minute || (a.key < b.key ? -1 : 1);
  return [...groups.values()].flat().map((list): Treatment => {
    const { endsOn } = list.at(-1)!.plan;
    const [first] = list.sort(byTime);
    return { id: first.key, name: first.name, reminders: list, plan: { ...first.plan, endsOn, stock: null, stockAt: null }, enabled: first.enabled };
  }).sort((a, b) => byTime(a.reminders[0], b.reminders[0]));
}

type StockMark = Pick<DoseMark, 'reminderKey' | 'status' | 'at'>;

/**
 * Comprimidos que restam para o tratamento; null se a pessoa não controla. O estoque pode estar em um só
 * horário ou, nos dados antigos, em cada um: a dose de um horário sem estoque próprio sai da soma desde a
 * primeira contagem.
 */
export function treatmentStock({ reminders }: Pick<Treatment, 'reminders'>, marks: readonly StockMark[]): number | null {
  const counted = reminders.filter(({ plan }) => plan.stock !== null);
  if (!counted.length) return null;
  const oldest = counted.map(({ plan }) => plan.stockAt!).sort()[0];
  const total = reminders.reduce((sum, { key, plan }) => {
    const since = plan.stockAt ?? oldest;
    return sum + (plan.stock ?? 0) - plan.units * marks.filter(mark => mark.reminderKey === key && mark.status === 'taken' && mark.at >= since).length;
  }, 0);
  return Math.max(0, total);
}

/** Em quantos dias falta comprimido para alguma dose; 0 = já falta para hoje. null como em daysUntilNone. */
export function treatmentDaysUntilOut(treatment: Treatment, marks: readonly DoseMark[], now: Date): number | null {
  const marked = new Set(marks.map(({ reminderKey, day }) => `${reminderKey}|${day}`));
  return daysUntilNone(treatment.reminders, treatmentStock(treatment, marks), doseDay(4, now), marked);
}
