/** "08:30" vira hora e minuto; null se não for um horário. */
export function readTime(text: string): { hour: number; minute: number } | null {
  const [, hour, minute] = /^(\d{1,2}):(\d{2})$/.exec(text.trim())?.map(Number) ?? [];
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

export const TIME_ERROR = "Digite um horário válido, como 08:00.";
