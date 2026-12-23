import type { MeasurementWeek, Reading } from '../types';
import { addDays, dayNumber, parseInstant } from './dates';
import { averagePressure, periodOf, type Period } from './readingStats';

/** Protocolo: 3 medidas de manhã e 3 à noite, por 4 a 6 dias, em até 7 dias corridos. */
export const READINGS_PER_PERIOD = 3;
export const WEEK_LENGTH = 7;
export const MIN_COMPLETE_DAYS = 4;
export const FULL_COMPLETE_DAYS = 6;

export interface WeekProgressDay {
  day: string;
  morning: number;
  evening: number;
  complete: boolean;
}

export interface WeekProgress {
  days: WeekProgressDay[];
  completeDays: number;
  totalReadings: number;
  status: 'active' | 'ready' | 'complete' | 'expired';
  average: { systolic: number; diastolic: number } | null;
  next: { period: Period; remaining: number } | null;
}

export function weekProgress(
  week: Pick<MeasurementWeek, 'started_on' | 'ended_on'>,
  readings: readonly Pick<Reading, 'created_at' | 'systolic' | 'diastolic'>[],
  now: Date = new Date(),
): WeekProgress {
  const lastDay = addDays(week.started_on, WEEK_LENGTH - 1);
  const closedOn = week.ended_on && week.ended_on < lastDay ? week.ended_on : lastDay;
  const days: WeekProgressDay[] = Array.from({ length: WEEK_LENGTH }, (_, index) => ({
    day: addDays(week.started_on, index), morning: 0, evening: 0, complete: false,
  }));
  const first = dayNumber(week.started_on);
  const used: Pick<Reading, 'systolic' | 'diastolic'>[] = [];
  for (const reading of readings) {
    const time = parseInstant(reading.created_at);
    if (!Number.isFinite(time) || time > now.getTime()) continue;
    const { day, period } = periodOf(new Date(time));
    if (!period || day < week.started_on || day > closedOn) continue;
    days[dayNumber(day) - first][period]++;
    used.push(reading);
  }
  for (const day of days) day.complete = day.morning >= READINGS_PER_PERIOD && day.evening >= READINGS_PER_PERIOD;

  const completeDays = days.filter(day => day.complete).length;
  const { day: today, period } = periodOf(now);
  const over = !!week.ended_on || today > closedOn;
  const status = completeDays >= FULL_COMPLETE_DAYS ? 'complete'
    : completeDays >= MIN_COMPLETE_DAYS ? 'ready'
      : over ? 'expired' : 'active';

  let next: WeekProgress['next'] = null;
  if (!over && status !== 'complete') {
    const current = days[dayNumber(today) - first];
    const missing = (slot: Period) => READINGS_PER_PERIOD - (current?.[slot] ?? 0);
    if (period === 'morning' && missing('morning') > 0) next = { period: 'morning', remaining: missing('morning') };
    else if (missing('evening') > 0) next = { period: 'evening', remaining: missing('evening') };
    else if (today < closedOn) next = { period: 'morning', remaining: READINGS_PER_PERIOD };
  }

  const average = averagePressure(used);
  return {
    days, completeDays, totalReadings: used.length, status,
    average: average && { systolic: average.systolic, diastolic: average.diastolic },
    next,
  };
}

/** Quantas semanas chegaram ao mínimo de dias completos do protocolo. */
export function countCompletedWeeks(
  weeks: readonly MeasurementWeek[],
  readings: readonly Pick<Reading, 'created_at' | 'systolic' | 'diastolic'>[],
  now: Date = new Date(),
): number {
  return weeks.filter(week => weekProgress(week, readings, now).completeDays >= MIN_COMPLETE_DAYS).length;
}
