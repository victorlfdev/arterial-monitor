import { addDays, dayKey } from './dates';

const OLDEST = 130;

/** Uma data real (yyyy-MM-dd). */
export function isRealDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
}

/** Anos completos hoje; null sem data ou com data impossível. Quem nasceu em 29/2 faz anos em 1/3 nos anos comuns. */
export function ageOn(birthDate: string | null, now: Date): number | null {
  if (!isRealDay(birthDate)) return null;
  const today = dayKey(now);
  const age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
  return age >= 0 && age <= OLDEST ? age : null;
}
