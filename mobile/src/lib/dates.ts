/** Datas por dia local ("yyyy-MM-dd"). As contas entre dias usam UTC para não sofrer com horário de verão. */

const DAY_MS = 86_400_000;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function dayKey(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Número sequencial do dia; dias vizinhos diferem sempre de 1. */
export function dayNumber(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, date) / DAY_MS);
}

export function addDays(day: string, amount: number): string {
  return new Date((dayNumber(day) + amount) * DAY_MS).toISOString().slice(0, 10);
}

/** Meio-dia local do dia: existe em qualquer fuso, mesmo quando a meia-noite é pulada. */
export function dayToDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, 12);
}

/**
 * Lê um horário gravado pelo app ou pelo servidor. O formato do SQLite
 * ("yyyy-MM-dd HH:mm:ss") não traz fuso, mas é sempre UTC.
 */
export function parseInstant(value: string | null | undefined): number {
  if (!value) return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value) ? `${value.replace(' ', 'T')}Z` : value);
}

/** Mesmo instante, em ISO UTC. Um texto ilegível volta intacto. */
export function toIsoInstant(value: string): string {
  const time = parseInstant(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : value;
}
