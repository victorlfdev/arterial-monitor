import type { Achievement } from "@/lib/achievements";
import type { weeklyGoal } from "@/lib/readingStats";
import type { IconName } from "@/components/ui/Icon";
import { plural } from "./history-data";

export interface Goal {
  id: string;
  title: string;
  description: string;
  icon: IconName;
  current: number;
  target: number;
  /** "Faltam 2 dias seguidos" */
  remaining: string;
}

const units: Record<string, [one: string, many: string]> = {
  "first-reading": ["medição", "medições"],
  "readings-50": ["medição", "medições"],
  "full-day": ["dia com as duas medições", "dias com as duas medições"],
  "measurement-week": ["semana guiada", "semanas guiadas"],
  "first-dose": ["dose", "doses"],
  "doses-30": ["dose", "doses"],
};
const streakUnit: [string, string] = ["dia seguido", "dias seguidos"];

const missing = (count: number, [one, many]: [string, string]) => `${count === 1 ? "Falta" : "Faltam"} ${plural(count, one, many)}`;

/**
 * O que ainda dá para alcançar, do mais perto ao mais longe. A meta da semana fica de fora:
 * ela já é o destaque da tela. Metas de dias seguidos contam a sequência de agora, não o
 * recorde: quem recomeçou precisa saber quantos dias faltam de verdade.
 */
export function nextGoals(all: readonly Achievement[], currentStreak: number): Goal[] {
  return all
    .filter(item => !item.unlocked && item.id !== "weekly-goal")
    .map(item => {
      const streak = item.id.startsWith("streak-");
      const current = streak ? Math.min(currentStreak, item.target) : item.current;
      return { ...item, current, remaining: missing(item.target - current, streak ? streakUnit : units[item.id] ?? ["passo", "passos"]) };
    })
    .sort((a, b) => b.current / b.target - a.current / a.target);
}

export function weekMessage({ days, measuredDays, goal, reached }: ReturnType<typeof weeklyGoal>): string {
  if (reached) return "Meta da semana cumprida!";
  const left = goal - measuredDays;
  const available = days.filter(day => !day.any && (day.isToday || day.isFuture)).length;
  return left <= available
    ? `${missing(left, ["dia", "dias"])} até domingo.`
    : `Nesta semana não dá mais para chegar a ${goal} dias, e tudo bem. Na segunda-feira começa outra.`;
}

export function streakMessage(input: { current: number; longest: number; measuredToday: boolean; pausedToday: boolean }): string {
  const { current, longest, measuredToday, pausedToday } = input;
  if (!longest) return "Sua sequência começa com a primeira medição.";
  if (!current) return `Recomece quando puder. Sua maior sequência continua guardada: ${plural(longest, "dia", "dias")}.`;
  const record = longest > current ? ` Sua maior sequência: ${plural(longest, "dia", "dias")}.` : "";
  if (measuredToday) return `Hoje já conta.${record}`;
  if (pausedToday) return `Hoje está em pausa. Sua sequência continua daqui na próxima medição.${record}`;
  return `Meça hoje para chegar a ${plural(current + 1, "dia", "dias")}.${record}`;
}
