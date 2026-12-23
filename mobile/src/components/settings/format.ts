import { format, isToday, isValid, isYesterday } from "date-fns";

/** "hoje às 14:32", "ontem às 08:05" ou "em 03/12/2026 às 08:05". */
export function formatWhen(value: string | null): string | null {
  const date = value ? new Date(value) : null;
  if (!date || !isValid(date)) return null;
  const day = isToday(date) ? "hoje" : isYesterday(date) ? "ontem" : `em ${format(date, "dd/MM/yyyy")}`;
  return `${day} às ${format(date, "HH:mm")}`;
}

export function formatTime({ hour, minute }: { hour: number; minute: number }): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;
