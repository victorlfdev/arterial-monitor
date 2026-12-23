import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { classifyPressure, type PressureTone } from "@/lib/bpClassification";
import { addDays, dayKey, dayToDate, parseInstant } from "@/lib/dates";
import type { Reading } from "@/types";

export const periods = [7, 30, 90] as const;
export type PeriodDays = (typeof periods)[number];

export interface Filters {
  tone: "all" | PressureTone;
  medication: "all" | "with" | "without";
  order: "date" | "pressure";
}
export const noFilters: Filters = { tone: "all", medication: "all", order: "date" };

/** A ordem não esconde nada, por isso não conta como filtro. */
export const activeFilters = ({ tone, medication }: Filters) => Number(tone !== "all") + Number(medication !== "all");

export interface HistorySection {
  key: string;
  title: string;
  data: Reading[];
}

/** 5059 vira "5.059". */
export const formatCount = (count: number) => String(count).replace(/\B(?=(\d{3})+$)/g, ".");
export const plural = (count: number, one: string, many: string) => `${formatCount(count)} ${count === 1 ? one : many}`;
export const measures = (count: number) => plural(count, "medição", "medições");

function dayTitle(day: string, today: string): string {
  if (day === today) return "Hoje";
  if (day === addDays(today, -1)) return "Ontem";
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : " 'de' yyyy";
  const date = dayToDate(day);
  // O "EEE" do date-fns em português escreve "sábado" por extenso.
  const weekday = format(date, "EEEE", { locale: ptBR }).slice(0, 3);
  return `${weekday}., ${format(date, `d 'de' MMMM${year}`, { locale: ptBR })}`;
}

/** `readings` já vem da mais recente para a mais antiga, e o agrupamento preserva essa ordem. */
export function historySections(readings: readonly Reading[], filters: Filters, today: string): HistorySection[] {
  const matching = readings.filter(reading => {
    if (filters.tone !== "all" && classifyPressure(reading.systolic, reading.diastolic).tone !== filters.tone) return false;
    if (filters.medication === "with") return reading.medication_used === 1;
    if (filters.medication === "without") return reading.medication_used === 0;
    return true;
  });
  if (!matching.length) return [];
  if (filters.order === "pressure") {
    matching.sort((a, b) => b.systolic - a.systolic || b.diastolic - a.diastolic);
    return [{ key: "pressure", title: "Da maior para a menor pressão", data: matching }];
  }
  const sections = new Map<string, HistorySection>();
  for (const reading of matching) {
    const time = parseInstant(reading.created_at);
    const day = Number.isFinite(time) ? dayKey(new Date(time)) : "";
    const section = sections.get(day);
    if (section) section.data.push(reading);
    else sections.set(day, { key: day, title: day ? dayTitle(day, today) : "Data desconhecida", data: [reading] });
  }
  return [...sections.values()];
}
