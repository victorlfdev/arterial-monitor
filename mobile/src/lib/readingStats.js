import { differenceInCalendarDays, format, isValid, parseISO, startOfDay } from 'date-fns';

export function readingStreaks(readings, today = new Date()) {
  const uniqueDays = new Map();
  for (const reading of readings) {
    const date = parseISO(reading.created_at);
    if (isValid(date) && date <= today) uniqueDays.set(format(date, 'yyyy-MM-dd'), startOfDay(date));
  }
  const days = [...uniqueDays.values()].sort((a, b) => b - a);
  let longest = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && differenceInCalendarDays(days[i - 1], days[i]) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  let current = 0;
  // Yesterday's streak stays active until the user has had today to measure.
  if (days.length && differenceInCalendarDays(today, days[0]) <= 1) {
    current = 1;
    for (let i = 1; i < days.length && differenceInCalendarDays(days[i - 1], days[i]) === 1; i++) current++;
  }
  return { current, longest };
}

export function summarizeReadings(readings) {
  const summarize = field => {
    const values = readings.map(reading => reading[field]).filter(value => typeof value === 'number' && Number.isFinite(value));
    if (!values.length) return { avg: null, min: null, max: null };
    return { avg: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10, min: Math.min(...values), max: Math.max(...values) };
  };
  return { count: readings.length, systolic: summarize('systolic'), diastolic: summarize('diastolic'), heart_rate: summarize('heart_rate') };
}
