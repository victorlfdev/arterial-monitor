import { addDays, differenceInCalendarDays, format, parseISO, startOfDay, startOfWeek, subDays } from "date-fns";
import type { Reading } from "@/types";

type Measure = Pick<Reading, "systolic" | "diastolic" | "created_at">;
export type Grouping = "reading" | "day" | "week";
export interface ChartPoint { time: number; systolic: number; diastolic: number; count: number; label: string }

const MAX_RAW = 30;
const MAX_DAYS = 45;
const DAY = 24 * 60 * 60 * 1000;

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Medições do período em ordem de data. Folga de um dia inteiro no início: a tela já filtra. */
export function inWindow<T extends Measure>(readings: T[], days: number, now = new Date()): T[] {
  const start = Number.isFinite(days) && days > 0 ? startOfDay(subDays(now, days)).getTime() : -Infinity;
  return readings
    .filter(item => parseISO(item.created_at).getTime() >= start)
    .sort((a, b) => parseISO(a.created_at).getTime() - parseISO(b.created_at).getTime());
}

/** Poucas medições: um ponto cada. Muitas: média do dia e, em períodos longos, da semana. */
export function buildPoints(sorted: Measure[]): { points: ChartPoint[]; grouping: Grouping } {
  if (sorted.length <= MAX_RAW) {
    return {
      grouping: "reading",
      points: sorted.map(item => {
        const date = parseISO(item.created_at);
        return { time: date.getTime(), systolic: item.systolic, diastolic: item.diastolic, count: 1, label: format(date, "dd/MM 'às' HH:mm") };
      }),
    };
  }
  const group = (key: (date: Date) => Date) => {
    const groups = new Map<number, Measure[]>();
    for (const item of sorted) {
      const start = key(parseISO(item.created_at)).getTime();
      groups.set(start, [...(groups.get(start) ?? []), item]);
    }
    return [...groups];
  };
  let grouping: Grouping = "day";
  let groups = group(startOfDay);
  if (groups.length > MAX_DAYS) {
    grouping = "week";
    groups = group(date => startOfWeek(date, { weekStartsOn: 1 }));
  }
  return {
    grouping,
    points: groups.map(([start, items]) => ({
      time: average(items.map(item => parseISO(item.created_at).getTime())),
      systolic: average(items.map(item => item.systolic)),
      diastolic: average(items.map(item => item.diastolic)),
      count: items.length,
      label: `${grouping === "week" ? "semana de " : ""}${format(start, "dd/MM")}`,
    })),
  };
}

/** Do início do primeiro dia ao fim do último, para cada ponto cair perto da sua data. */
export function timeDomain(points: ChartPoint[]): [number, number] {
  return [startOfDay(points[0].time).getTime(), addDays(startOfDay(points[points.length - 1].time), 1).getTime()];
}

/** Datas dd/MM do primeiro ao último dia, cada uma no meio-dia do dia que nomeia. */
export function dateTicks([start, end]: [number, number], max: number): { time: number; label: string }[] {
  const total = Math.max(1, differenceInCalendarDays(end, start));
  const slots = Math.max(1, Math.min(max, total));
  const ticks = [];
  for (let slot = 0; slot < slots; slot++) {
    const date = addDays(start, slots === 1 ? Math.floor((total - 1) / 2) : Math.round((slot * (total - 1)) / (slots - 1)));
    ticks.push({ time: date.getTime() + DAY / 2, label: format(date, "dd/MM") });
  }
  return ticks;
}

/** Limites em dezenas, com folga, sempre incluindo a referência. Não começa do zero de propósito. */
export function valueDomain(points: ChartPoint[], references: number[]): { min: number; max: number; ticks: number[] } {
  const values = points.flatMap(point => [point.systolic, point.diastolic]).concat(references);
  const min = Math.floor((Math.min(...values) - 5) / 10) * 10;
  const max = Math.ceil((Math.max(...values) + 5) / 10) * 10;
  const step = max - min <= 50 ? 10 : max - min <= 130 ? 20 : 40;
  const ticks = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max; tick += step) ticks.push(tick);
  return { min, max, ticks };
}

export interface Box { left: number; top: number; width: number; height: number }

/** Escolhe, entre as posições candidatas, a que cobre menos linhas e rótulos já postos. */
export function placeLabel(candidates: Box[], obstacles: { x: number; y: number }[], taken: Box[]): Box {
  let best = candidates[0];
  let bestCost = Infinity;
  for (const box of candidates) {
    const hits = obstacles.filter(p => p.x >= box.left - 4 && p.x <= box.left + box.width + 4 && p.y >= box.top - 3 && p.y <= box.top + box.height + 3).length;
    const overlaps = taken.filter(t => t.left < box.left + box.width && box.left < t.left + t.width && t.top < box.top + box.height && box.top < t.top + t.height).length;
    const cost = hits + overlaps * 1000;
    if (cost < bestCost) {
      best = box;
      bestCost = cost;
    }
  }
  return best;
}
