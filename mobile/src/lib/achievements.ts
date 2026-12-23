import type { Reading } from '../types';
import { parseInstant } from './dates';
import { periodOf, readingStreaks, weekStart, WEEKLY_GOAL } from './readingStats';

/** Nomes existentes em components/ui/Icon. */
export type AchievementIcon = 'heart' | 'calendar' | 'flame' | 'sun' | 'flag' | 'trophy' | 'medkit';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: AchievementIcon;
  /** 0..1 */
  progress: number;
  current: number;
  target: number;
  unlocked: boolean;
}

/** Conquistas de constância. Nunca dependem do valor da pressão. */
export function achievements(input: {
  readings: readonly Pick<Reading, 'created_at'>[];
  pauses: readonly string[];
  weeksCompleted: number;
  dosesTaken: number;
  today?: Date;
}): Achievement[] {
  const today = input.today ?? new Date();
  const periodsByDay = new Map<string, Set<string>>();
  let count = 0;
  for (const reading of input.readings) {
    const time = parseInstant(reading.created_at);
    if (!Number.isFinite(time) || time > today.getTime()) continue;
    count++;
    const { day, period } = periodOf(new Date(time));
    const periods = periodsByDay.get(day) ?? new Set();
    if (period) periods.add(period);
    periodsByDay.set(day, periods);
  }
  const daysByWeek = new Map<string, number>();
  let hasFullDay = 0;
  for (const [day, periods] of periodsByDay) {
    if (periods.size === 2) hasFullDay = 1;
    const week = weekStart(day);
    daysByWeek.set(week, (daysByWeek.get(week) ?? 0) + 1);
  }
  const bestWeek = Math.max(0, ...daysByWeek.values());
  const { longest } = readingStreaks(input.readings, today, input.pauses);

  const item = (
    id: string, icon: AchievementIcon, title: string, description: string, value: number, target: number,
  ): Achievement => {
    const current = Math.min(value, target);
    return { id, title, description, icon, current, target, progress: current / target, unlocked: current >= target };
  };
  return [
    item('first-reading', 'heart', 'Primeira medição', 'Registre sua primeira medição.', count, 1),
    item('full-day', 'sun', 'Manhã e noite', 'Meça de manhã e à noite no mesmo dia.', hasFullDay, 1),
    item('streak-3', 'flame', '3 dias seguidos', 'Meça a pressão em 3 dias seguidos.', longest, 3),
    item('weekly-goal', 'calendar', 'Meta da semana', 'Meça em 5 dias da mesma semana.', bestWeek, WEEKLY_GOAL),
    item('streak-7', 'flame', '7 dias seguidos', 'Meça a pressão em 7 dias seguidos.', longest, 7),
    item('readings-50', 'heart', '50 medições', 'Registre 50 medições.', count, 50),
    item('measurement-week', 'flag', 'Semana de medição', 'Complete pelo menos 4 dias da semana guiada.', input.weeksCompleted, 1),
    item('streak-30', 'trophy', '30 dias seguidos', 'Meça a pressão em 30 dias seguidos.', longest, 30),
    item('first-dose', 'medkit', 'Primeira dose marcada', 'Marque um remédio como tomado.', input.dosesTaken, 1),
    item('doses-30', 'medkit', '30 doses marcadas', 'Marque 30 doses de remédio como tomadas.', input.dosesTaken, 30),
  ];
}
