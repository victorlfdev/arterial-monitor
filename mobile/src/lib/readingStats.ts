import type { Reading } from '../types';
import { addDays, dayKey, dayNumber, dayToDate, parseInstant } from './dates';

export type Period = 'morning' | 'evening';

type Timed = Pick<Reading, 'created_at'>;
type Measured = Timed & Pick<Reading, 'systolic' | 'diastolic'>;
type Range = { avg: number | null; min: number | null; max: number | null };

/**
 * Manhã: 04:00–11:59. Noite: 17:00–03:59, e a madrugada pertence à noite do dia
 * anterior. À tarde não há período, mas a medição conta para o dia.
 */
export function periodOf(date: Date): { period: Period | null; day: string } {
  const hour = date.getHours();
  const today = dayKey(date);
  if (hour < 4) return { period: 'evening', day: addDays(today, -1) };
  if (hour < 12) return { period: 'morning', day: today };
  if (hour < 17) return { period: null, day: today };
  return { period: 'evening', day: today };
}

function* measuredPeriods<T extends Timed>(readings: readonly T[], until: Date) {
  for (const reading of readings) {
    const time = parseInstant(reading.created_at);
    if (Number.isFinite(time) && time <= until.getTime()) yield { reading, ...periodOf(new Date(time)) };
  }
}

/** Dias seguidos com medição. Um dia pausado não quebra nem soma. */
export function readingStreaks(
  readings: readonly Timed[],
  today: Date = new Date(),
  pauses: readonly string[] = [],
): { current: number; longest: number } {
  const measured = new Set<number>();
  for (const { day } of measuredPeriods(readings, today)) measured.add(dayNumber(day));
  if (!measured.size) return { current: 0, longest: 0 };

  const paused = new Set(pauses.map(dayNumber).filter(day => !measured.has(day)));
  // Um intervalo só é contínuo se todos os dias sem medição foram pausados.
  const onlyPausesBetween = (from: number, to: number) => {
    if (to - from - 1 > paused.size) return false;
    for (let day = from + 1; day < to; day++) if (!paused.has(day)) return false;
    return true;
  };

  const days = [...measured].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && onlyPausesBetween(days[i - 1], days[i]) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  // Hoje ainda não acabou: a sequência continua viva até o dia passar sem medição.
  const now = dayNumber(periodOf(today).day);
  const last = days[days.length - 1];
  return { current: last === now || onlyPausesBetween(last, now) ? run : 0, longest };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function summarize(values: number[]): Range {
  if (!values.length) return { avg: null, min: null, max: null };
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    sum += value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { avg: round1(sum / values.length), min, max };
}

export function summarizeReadings(readings: readonly Pick<Reading, 'systolic' | 'diastolic' | 'heart_rate'>[]): {
  count: number;
  systolic: Range;
  diastolic: Range;
  heart_rate: Range;
} {
  const values = (field: 'systolic' | 'diastolic' | 'heart_rate') =>
    readings.map(reading => reading[field]).filter((value): value is number => Number.isFinite(value));
  return {
    count: readings.length,
    systolic: summarize(values('systolic')),
    diastolic: summarize(values('diastolic')),
    heart_rate: summarize(values('heart_rate')),
  };
}

/** Medições dos últimos `days` dias do calendário, contando hoje. */
export function filterByDays<T extends Timed>(readings: readonly T[], days: number, now: Date = new Date()): T[] {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).getTime();
  return readings.filter(reading => parseInstant(reading.created_at) >= first);
}

export type PeriodAverage = { count: number; systolic: number; diastolic: number };

export function averagePressure(readings: readonly Pick<Reading, 'systolic' | 'diastolic'>[]): PeriodAverage | null {
  if (!readings.length) return null;
  let systolic = 0;
  let diastolic = 0;
  for (const reading of readings) {
    systolic += reading.systolic;
    diastolic += reading.diastolic;
  }
  return { count: readings.length, systolic: round1(systolic / readings.length), diastolic: round1(diastolic / readings.length) };
}

export function periodAverages(readings: readonly Measured[]): {
  morning: PeriodAverage | null;
  evening: PeriodAverage | null;
} {
  const groups: Record<Period, Measured[]> = { morning: [], evening: [] };
  for (const reading of readings) {
    const time = parseInstant(reading.created_at);
    const period = Number.isFinite(time) ? periodOf(new Date(time)).period : null;
    if (period) groups[period].push(reading);
  }
  return { morning: averagePressure(groups.morning), evening: averagePressure(groups.evening) };
}

/** Segunda-feira da semana que contém o dia. */
export function weekStart(day: string): string {
  return addDays(day, -((dayToDate(day).getDay() + 6) % 7));
}

export interface WeekDay {
  day: string;
  date: Date;
  morning: boolean;
  evening: boolean;
  any: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export const WEEKLY_GOAL = 5;

/** Semana atual, de segunda a domingo. A meta é medir em 5 dias. */
export function weeklyGoal(
  readings: readonly Timed[],
  today: Date = new Date(),
): { days: WeekDay[]; measuredDays: number; goal: 5; reached: boolean } {
  const current = periodOf(today).day;
  const monday = weekStart(current);
  const days: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(monday, index);
    return {
      day, date: dayToDate(day), morning: false, evening: false, any: false,
      isToday: day === current, isFuture: day > current,
    };
  });
  const byDay = new Map(days.map(day => [day.day, day]));
  for (const { day, period } of measuredPeriods(readings, today)) {
    const entry = byDay.get(day);
    if (!entry) continue;
    entry.any = true;
    if (period) entry[period] = true;
  }
  const measuredDays = days.filter(day => day.any).length;
  return { days, measuredDays, goal: WEEKLY_GOAL, reached: measuredDays >= WEEKLY_GOAL };
}

export function todayStatus(readings: readonly Timed[], now: Date = new Date()): { morning: boolean; evening: boolean } {
  const today = periodOf(now).day;
  const status = { morning: false, evening: false };
  for (const { day, period } of measuredPeriods(readings, now)) {
    if (day === today && period) status[period] = true;
  }
  return status;
}
