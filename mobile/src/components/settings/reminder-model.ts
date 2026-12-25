import { isRealDay } from "@/lib/age";
import { ALL_WEEKDAYS, describeSchedule, detectInterval } from "@/lib/schedule";
import type { ReminderPlan } from "@/types";
import { formatTime } from "./format";

export interface TimeText { hour: string; minute: string }
export interface TimeErrors { hour?: string; minute?: string }

export const two = (value: number) => String(value).padStart(2, "0");

/** Número inteiro de 0 a max, ou null. */
export function parseCount(text: string, max: number): number | null {
  const value = /^\d{1,4}$/.test(text.trim()) ? Number(text) : NaN;
  return value <= max ? value : null;
}

export function readTime(text: TimeText): { time: { hour: number; minute: number } | null; errors: TimeErrors } {
  const hour = parseCount(text.hour, 23);
  const minute = parseCount(text.minute, 59);
  return {
    time: hour === null || minute === null ? null : { hour, minute },
    errors: { hour: hour === null ? "De 0 a 23." : undefined, minute: minute === null ? "De 0 a 59." : undefined },
  };
}

/** Põe as barras enquanto a pessoa digita: "1001" vira "10/01". */
export function maskDate(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}

/** "10/01/2027" para "2027-01-10"; null se a data não existir. */
export function parseDate(text: string): string | null {
  const [, day, month, year] = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(text.trim()) ?? [];
  const value = `${year}-${month}-${day}`;
  return isRealDay(value) ? value : null;
}

export const formatDay = (day: string) => day.split("-").reverse().join("/");

type Days = Pick<ReminderPlan, "weekdays" | "everyDays">;

/** describeSchedule para o meio de uma frase. */
export function scheduleInline(plan: Days): string {
  const text = describeSchedule(plan);
  return text[0].toLowerCase() + text.slice(1);
}

/** "08:00", "08:00 e 20:00" ou "08:00, 12:00 e 20:00" */
export const joinList = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;

/** "Todos os dias, às 08:00", ou "De 8 em 8 horas: 06:00, 14:00 e 22:00" quando os horários dividem o dia. */
export function describeTimes(times: { hour: number; minute: number }[], plan: Days): string[] {
  const at = joinList(times.map(formatTime));
  const hours = detectInterval(times);
  const days = describeSchedule(plan);
  if (!hours) return [`${days}, às ${at}`];
  return [`De ${hours} em ${hours} horas: ${at}`, ...(plan.everyDays || plan.weekdays !== ALL_WEEKDAYS ? [days] : [])];
}
