import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { addDays, dayKey, dayToDate } from "@/lib/dates";
import { slotOn } from "@/lib/schedule";

export interface Time { hour: number; minute: number }
/** A que a hora digitada se refere: o horário da dose no dia dela, ou a tomada que já estava marcada. */
export interface TimeAnchor extends Time { day: string }

const HOUR_MS = 3_600_000;

export const timeOf = (date: Date): Time => ({ hour: date.getHours(), minute: date.getMinutes() });

/**
 * O dia de uma hora digitada, que não traz data. Vale o mais próximo do horário da dose: 0h10 de uma dose
 * das 23h é do dia seguinte. Atrasar é mais comum que adiantar, então `late` (3 numa dose, 1 numa tomada
 * já marcada) diz quantas vezes um adiantamento pesa mais. `chosen` é o dia que a pessoa escolheu.
 * `days` são todos os que servem. null = a hora ainda não chegou.
 */
export function resolveTaken(anchor: TimeAnchor, time: Time, now: Date, late: number, chosen: string | null = null): { at: Date; day: string; days: string[] } | null {
  const slot = slotOn(anchor.day, anchor).getTime();
  // Os mesmos limites de markDose: até 24 h antes e 48 h depois.
  const possible = [-1, 0, 1, 2].map(offset => {
    const day = addDays(anchor.day, offset);
    const at = slotOn(day, time);
    const distance = at.getTime() - slot;
    return { day, at, distance, cost: distance < 0 ? -distance * late : distance };
  }).filter(({ distance }) => distance >= -24 * HOUR_MS && distance <= 48 * HOUR_MS);
  const past = possible.filter(({ at }) => at <= now);
  const nearest = (list: typeof possible) => [...list].sort((a, b) => a.cost - b.cost)[0];
  let found = past.find(({ day }) => day === chosen) ?? nearest(possible);
  if (found && found.at > now) {
    // "9:00" de uma dose das 8h, digitado às 8h30, é engano, e não ontem.
    if (found.at.getTime() - now.getTime() <= 6 * HOUR_MS) return null;
    // Já às 21h, "8:00" de uma dose das 20h só pode ser a de hoje cedo.
    found = nearest(past.filter(({ day, distance }) => day === anchor.day || distance >= -6 * HOUR_MS));
  }
  return found ? { at: found.at, day: found.day, days: past.map(({ day }) => day) } : null;
}

/** "Hoje", "Ontem" ou "Segunda-feira, 21 de dezembro" */
export function dayTitle(day: string, today: string): string {
  if (day === today) return "Hoje";
  if (day === addDays(today, -1)) return "Ontem";
  const text = format(dayToDate(day), "EEEE, d 'de' MMMM", { locale: ptBR });
  return text[0].toUpperCase() + text.slice(1);
}

/** dayTitle para o meio de uma frase. */
export const dayInline = (day: string, today: string) => dayTitle(day, today).toLocaleLowerCase("pt-BR");

/** Com a data, para conferir: "hoje, 22/12" ou "segunda-feira, 21/12" */
export function dayWithDate(day: string, now: Date): string {
  const today = dayKey(now);
  const name = day === today ? "hoje" : day === addDays(today, -1) ? "ontem" : format(dayToDate(day), "EEEE", { locale: ptBR });
  return `${name}, ${day.slice(8)}/${day.slice(5, 7)}`;
}
