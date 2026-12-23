import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { addDays, dayKey, parseInstant } from "@/lib/dates";
import { FULL_COMPLETE_DAYS, MIN_COMPLETE_DAYS, type WeekProgress } from "@/lib/measurementWeek";
import { periodOf, type Period } from "@/lib/readingStats";

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function greeting(now: Date, name: string): string {
  const hour = now.getHours();
  const hello = hour < 5 || hour >= 18 ? "Boa noite" : hour < 12 ? "Bom dia" : "Boa tarde";
  return name ? `${hello}, ${name}` : hello;
}

/** "Hoje, às 07:30", "Ontem, às 21:10" ou "Sexta-feira, 18 de dezembro, às 07:30". */
export function longMoment(createdAt: string, now: Date): string {
  const time = parseInstant(createdAt);
  if (!Number.isFinite(time)) return "Data desconhecida";
  const date = new Date(time);
  const day = dayKey(date);
  const today = dayKey(now);
  const sameYear = date.getFullYear() === now.getFullYear();
  const name = day === today ? "Hoje"
    : day === addDays(today, -1) ? "Ontem"
      : format(date, sameYear ? "EEEE, d 'de' MMMM" : "d 'de' MMMM 'de' yyyy", { locale: ptBR });
  return `${name[0].toUpperCase()}${name.slice(1)}, às ${format(date, "HH:mm")}`;
}

export const periodName = (period: Period) => (period === "morning" ? "de manhã" : "à noite");

/** O próximo passo da semana guiada, em palavras. `now` = dá para medir agora. */
export function weekStep(progress: WeekProgress, now: Date): { now: boolean; text: string } | null {
  const { next } = progress;
  if (!next) return null;
  const { period } = periodOf(now);
  if (next.period === period) {
    const { remaining } = next;
    const missing = `${remaining === 1 ? "Falta" : "Faltam"} ${plural(remaining, "medida", "medidas")} ${periodName(period)}.`;
    return { now: true, text: remaining === 3 ? `Faça 3 medidas ${periodName(period)}, com 1 minuto entre elas.` : `${missing} Espere 1 minuto antes de medir.` };
  }
  if (next.period === "evening") {
    const done = progress.days.find(day => day.day === dayKey(now))?.morning ?? 0;
    return { now: false, text: `${done >= 3 ? "Medidas da manhã completas. " : ""}Próximas medidas: hoje à noite, a partir das 17h.` };
  }
  return { now: false, text: `Medidas da noite completas. Próximas medidas: ${now.getHours() >= 12 ? "amanhã de manhã" : "de manhã, a partir das 4h"}.` };
}

/** Primeiro os 4 dias que já valem; depois, os 6 do protocolo inteiro. */
export function weekTarget(progress: WeekProgress): number {
  return progress.completeDays < MIN_COMPLETE_DAYS ? MIN_COMPLETE_DAYS : FULL_COMPLETE_DAYS;
}

export function weekDaysLabel(progress: WeekProgress): string {
  return `${progress.completeDays} de ${weekTarget(progress)} dias completos`;
}
