import { longMoment } from "@/components/home/texts";
import { plural } from "@/components/settings/format";
import { joinList } from "@/components/settings/reminder-model";
import { dayKey } from "@/lib/dates";
import type { AsNeeded, Intake } from "@/types";

const MINUTE_MS = 60_000;

/** As tomadas deste remédio nos últimos 7 dias, da mais recente para a mais antiga. */
export const intakesOf = (medication: AsNeeded, intakes: readonly Intake[]) => intakes.filter(intake => intake.medicationKey === medication.key);

const lowerFirst = (text: string) => text[0].toLocaleLowerCase("pt-BR") + text.slice(1);

/** "hoje, às 14:20" */
export const momentInline = (instant: string, now: Date) => lowerFirst(longMoment(instant, now));

/** "Última: hoje, às 14:20", e quantas hoje se houver alguma. `taken` já vem em ordem. */
export function lastTaken(taken: readonly Intake[], now: Date): string[] {
  if (!taken.length) return ["Nenhuma marcada nos últimos 7 dias"];
  const today = taken.filter(({ takenAt }) => dayKey(new Date(takenAt)) === dayKey(now)).length;
  return [`Última: ${momentInline(taken[0].takenAt, now)}`, ...(today ? [`Hoje: ${plural(today, "vez", "vezes")}`] : [])];
}

/** "agora mesmo", "há 40 minutos", "há 3 horas e 20 minutos" */
function ago(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  // Também quando o relógio do outro aparelho está adiantado.
  if (minutes < 1) return "agora mesmo";
  const hours = Math.floor(minutes / 60);
  return `há ${joinList([hours ? plural(hours, "hora", "horas") : "", minutes % 60 ? plural(minutes % 60, "minuto", "minutos") : ""].filter(Boolean))}`;
}

/** Só os fatos, se a última foi há menos tempo que o intervalo que a pessoa anotou; null se não foi. */
export function intervalNotice({ minHours }: AsNeeded, last: Intake | undefined, now: Date): string | null {
  if (minHours === null || !last) return null;
  const elapsed = now.getTime() - Date.parse(last.takenAt);
  if (elapsed >= minHours * 60 * MINUTE_MS) return null;
  return `Você anotou um intervalo de ${plural(minHours, "hora", "horas")}. A última foi ${ago(elapsed)}.`;
}
