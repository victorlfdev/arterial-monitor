import type { MeasurementWeek, MedicationReminder, Reading } from '../types';
import { HOME_AVERAGE_THRESHOLD, REFERENCE_NOTE, assessHomeAverage, classifyPressure } from './bpClassification';
import { addDays, dayKey, dayToDate, parseInstant } from './dates';
import { WEEK_LENGTH } from './measurementWeek';
import { periodOf, summarizeReadings, type PeriodAverage } from './readingStats';

export interface ReportInput {
  readings: readonly Reading[];
  from: Date;
  to: Date;
  /** Semana de medição guiada: a média geral usa só manhã e noite, como no protocolo. */
  guidedWeek?: boolean;
  name?: string;
  reminders?: readonly MedicationReminder[];
  now?: Date;
}

/** Os últimos dias do calendário, contando hoje, ou uma semana guiada. */
export type ReportPeriod = { days: number } | { week: Pick<MeasurementWeek, 'started_on' | 'ended_on'> };
export type ReportRange = Pick<ReportInput, 'from' | 'to' | 'guidedWeek'>;

export function reportRange(period: ReportPeriod, now: Date = new Date()): ReportRange {
  // Uma medição pode estar alguns minutos à frente do relógio; ela também entra.
  const limit = now.getTime() + 5 * 60_000;
  if ('days' in period) {
    return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (period.days - 1)), to: new Date(limit) };
  }
  // O dia de medição vai das 4h às 4h: a madrugada pertence à noite anterior.
  const at4 = (day: string) => {
    const date = dayToDate(day);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 4);
  };
  const { started_on: first, ended_on: ended } = period.week;
  const planned = addDays(first, WEEK_LENGTH - 1);
  const last = ended && ended < planned ? ended : planned;
  return { from: at4(first), to: new Date(Math.min(limit, at4(addDays(last, 1)).getTime() - 1)), guidedWeek: true };
}

type Point = { time: number; reading: Reading };

/** Média em números inteiros, como no visor do aparelho. A comparação usa o mesmo número que a pessoa lê. */
export function wholeAverage(readings: readonly Pick<Reading, 'systolic' | 'diastolic'>[]): PeriodAverage | null {
  if (!readings.length) return null;
  const mean = (field: 'systolic' | 'diastolic') =>
    Math.round(readings.reduce((sum, reading) => sum + reading[field], 0) / readings.length);
  return { count: readings.length, systolic: mean('systolic'), diastolic: mean('diastolic') };
}

/** O conteúdo do relatório. A prévia na tela e o PDF usam esta mesma conta. */
export function summarizeReport({ readings, from, to, guidedWeek }: ReportRange & { readings: readonly Reading[] }) {
  const points: Point[] = readings
    .map(reading => ({ time: parseInstant(reading.created_at), reading }))
    .filter(({ time }) => time >= from.getTime() && time <= to.getTime())
    .sort((a, b) => a.time - b.time);
  const of = (period: 'morning' | 'evening' | null) =>
    points.filter(({ time }) => periodOf(new Date(time)).period === period).map(point => point.reading);
  const morning = of('morning');
  const evening = of('evening');
  return {
    points,
    count: points.length,
    overall: wholeAverage(guidedWeek ? [...morning, ...evening] : points.map(point => point.reading)),
    morning: wholeAverage(morning),
    evening: wholeAverage(evening),
    /** Medições da tarde, que na semana guiada ficam fora da média. */
    outside: points.length - morning.length - evening.length,
  };
}

/** Um remédio por linha, com todos os horários. */
export function groupReminders(reminders: readonly MedicationReminder[]): { name: string; times: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const { name, hour, minute } of [...reminders].sort((a, b) => a.hour * 60 + a.minute - b.hour * 60 - b.minute)) {
    groups.set(name, [...(groups.get(name) ?? []), `${two(hour)}:${two(minute)}`]);
  }
  return [...groups].map(([name, times]) => ({ name, times }));
}

/** Primeiro e último dia que o relatório cobre. */
export function reportDays({ from, to, guidedWeek }: ReportRange, now: Date): { first: Date; last: Date } {
  const end = new Date(Math.min(to.getTime(), Math.max(now.getTime(), from.getTime())));
  return { first: from, last: guidedWeek ? dayToDate(periodOf(end).day) : end };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

const two = (value: number) => String(value).padStart(2, '0');
const formatDate = (date: Date) => `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()}`;
const formatTime = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;
const formatNumber = (value: number | null) => (value === null ? '–' : String(value).replace('.', ','));
const REFERENCE = `${HOME_AVERAGE_THRESHOLD.systolic}/${HOME_AVERAGE_THRESHOLD.diastolic}`;
const ARM = { left: 'Esquerdo', right: 'Direito' };

/** Muitas medições virariam um borrão: nesse caso, um ponto por dia. */
const MAX_CHART_POINTS = 45;
const DAY_MS = 86_400_000;

function chartPoints(points: Point[]) {
  const raw = points.map(({ time, reading }) => ({ time, systolic: reading.systolic, diastolic: reading.diastolic }));
  if (raw.length <= MAX_CHART_POINTS) return { daily: false, plotted: raw };
  const days = new Map<string, typeof raw>();
  for (const point of raw) {
    const day = dayKey(new Date(point.time));
    const group = days.get(day);
    if (group) group.push(point);
    else days.set(day, [point]);
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    daily: true,
    plotted: [...days].map(([day, group]) => ({
      time: dayToDate(day).getTime(),
      systolic: mean(group.map(point => point.systolic)),
      diastolic: mean(group.map(point => point.diastolic)),
    })),
  };
}

function chart(points: Point[]): string {
  const { daily, plotted } = chartPoints(points);
  if (plotted.length < 2) return '';
  const width = 700;
  const height = 200;
  const box = { left: 34, right: 78, top: 10, bottom: 26 };
  const right = width - box.right;
  let low: number = HOME_AVERAGE_THRESHOLD.diastolic;
  let high: number = HOME_AVERAGE_THRESHOLD.systolic;
  for (const point of plotted) {
    low = Math.min(low, point.diastolic);
    high = Math.max(high, point.systolic);
  }
  low = Math.floor((low - 5) / 20) * 20;
  high = Math.ceil((high + 5) / 20) * 20;
  // Do início do primeiro dia ao fim do último: cada ponto fica perto da data que o nomeia.
  const noon = (time: number) => dayToDate(dayKey(new Date(time))).getTime();
  const firstNoon = noon(plotted[0].time);
  const days = Math.round((noon(plotted[plotted.length - 1].time) - firstNoon) / DAY_MS);
  const start = firstNoon - DAY_MS / 2;
  const span = (days + 1) * DAY_MS;
  const x = (time: number) => (box.left + ((time - start) / span) * (right - box.left)).toFixed(1);
  const y = (value: number) => (box.top + ((high - value) / (high - low)) * (height - box.top - box.bottom)).toFixed(1);

  const grid: string[] = [];
  for (let value = low; value <= high; value += 20) {
    grid.push(`<line x1="${box.left}" x2="${right}" y1="${y(value)}" y2="${y(value)}" stroke="#ddd"/>` +
      `<text x="${box.left - 6}" y="${y(value)}" dy="4" text-anchor="end">${value}</text>`);
  }
  const references = Object.values(HOME_AVERAGE_THRESHOLD).map(value =>
    `<line x1="${box.left}" x2="${right}" y1="${y(value)}" y2="${y(value)}" stroke="#000" stroke-dasharray="1.5 3.5"/>` +
    `<text x="${right + 6}" y="${y(value)}" dy="4">Ref. ${value}</text>`);
  const series = (field: 'systolic' | 'diastolic') => {
    const line = plotted.map(point => ({ x: x(point.time), y: y(point[field]) }));
    const solid = field === 'systolic';
    const marks = line.map(point => (solid
      ? `<circle cx="${point.x}" cy="${point.y}" r="2.6"/>`
      : `<rect x="${(Number(point.x) - 2.4).toFixed(1)}" y="${(Number(point.y) - 2.4).toFixed(1)}" width="4.8" height="4.8" fill="#fff" stroke="#000"/>`));
    return `<polyline points="${line.map(point => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="#000" stroke-width="1.3"${solid ? '' : ' stroke-dasharray="5 2.5"'}/>${marks.join('')}`;
  };
  const slots = Math.min(6, days);
  const dates = Array.from({ length: slots + 1 }, (_, index) => {
    const time = firstNoon + (slots ? Math.round((days * index) / slots) : 0) * DAY_MS;
    const date = new Date(time);
    return `<text x="${x(time)}" y="${height - 6}" text-anchor="middle">${two(date.getDate())}/${two(date.getMonth() + 1)}</text>`;
  });
  return `<section class="keep">
<h2>Evolução</h2>
<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico da pressão no período">
${grid.join('')}${references.join('')}
${series('systolic')}
${series('diastolic')}
${dates.join('')}
</svg>
<p class="small">● linha contínua: sistólica. □ linha tracejada: diastólica. Pontilhado: referência residencial (${REFERENCE}). ${daily ? 'Cada ponto é a média do dia.' : 'Cada ponto é uma medição.'}</p>
</section>`;
}

function averageRow(label: string, average: PeriodAverage | null): string {
  if (!average) return `<tr><th scope="row">${label}</th><td colspan="3">Sem medições</td></tr>`;
  return `<tr><th scope="row">${label}</th><td class="value">${average.systolic}/${average.diastolic}</td><td>${average.count}</td>` +
    `<td>${assessHomeAverage(average.systolic, average.diastolic).label}</td></tr>`;
}

/** Até a versão 2, o app já vinha com "Não" marcado: pular a pergunta gravava "não tomou". */
const MEDICATION_ANSWER_SINCE = Date.UTC(2026, 11, 23);
const doubtfulMedication = ({ time, reading }: Point) => reading.medication_used === 0 && time < MEDICATION_ANSWER_SINCE;

function readingRow(point: Point): string {
  const { time, reading } = point;
  const date = new Date(time);
  const medication = reading.medication_used === 0 ? (doubtfulMedication(point) ? 'Não*' : 'Não') : reading.medication_name || (reading.medication_used ? 'Sim' : '–');
  const notes = [reading.symptoms, reading.notes].map(text => text?.trim()).filter(Boolean).join('. ');
  return `<tr><td class="fixed">${formatDate(date)} ${formatTime(date)}</td><td class="fixed"><b>${reading.systolic}/${reading.diastolic}</b></td>` +
    `<td>${formatNumber(reading.heart_rate)}</td><td>${classifyPressure(reading.systolic, reading.diastolic).label}</td>` +
    `<td>${reading.arm ? ARM[reading.arm] : '–'}</td><td>${escapeHtml(medication)}</td><td>${escapeHtml(notes)}</td></tr>`;
}

/** Relatório para o médico: A4, preto no branco, em um único arquivo HTML. */
export function buildReportHtml(input: ReportInput): string {
  const now = input.now ?? new Date();
  const { points, count, overall, morning, evening, outside } = summarizeReport(input);
  const { first, last } = reportDays(input, now);
  const summary = summarizeReadings(points.map(point => point.reading));
  const range = (value: { min: number | null; max: number | null }) => `${formatNumber(value.min)} a ${formatNumber(value.max)}`;
  const reminders = groupReminders(input.reminders ?? []);
  const name = input.name?.trim();

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Relatório de pressão arterial</title>
<style>
@page { size: A4; margin: 15mm; @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 10px Arial, sans-serif; } }
* { box-sizing: border-box; }
body { font: 12px/1.4 Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; }
header { border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 14px; }
h1 { font-size: 21px; line-height: 1.2; margin: 0 0 6px; }
h2 { font-size: 14px; margin: 18px 0 6px; break-after: avoid; page-break-after: avoid; }
p { margin: 5px 0; } header p { margin: 2px 0; } .small { font-size: 11px; }
table { border-collapse: collapse; width: 100%; } thead { display: table-header-group; }
tr, .keep { break-inside: avoid; page-break-inside: avoid; }
th, td { border-bottom: 1px solid #bbb; padding: 4px 8px 4px 0; text-align: left; vertical-align: top; overflow-wrap: break-word; }
thead th { border-bottom: 1.5px solid #000; vertical-align: bottom; } tbody th { font-weight: normal; }
.value { font-size: 16px; font-weight: bold; white-space: nowrap; } .averages td, .averages tbody th { vertical-align: middle; }
.fixed { white-space: nowrap; } .readings { table-layout: fixed; font-size: 11px; } .readings td { overflow-wrap: anywhere; }
svg { display: block; width: 100%; height: auto; } svg text { font: 11px Arial, sans-serif; }
.notes { margin-top: 10px; } .notes p { margin: 2px 0; }
</style>
</head>
<body>
<header>
<h1>Relatório de pressão arterial</h1>
${name ? `<p><b>Nome:</b> ${escapeHtml(name)}</p>` : ''}
<p><b>${input.guidedWeek ? 'Semana de medição guiada' : 'Período'}:</b> ${formatDate(first)} a ${formatDate(last)}&emsp; <b>Gerado em:</b> ${formatDate(now)} às ${formatTime(now)}</p>
</header>
${count ? `<section class="keep">
<h2>Resumo</h2>
<table class="averages">
<thead><tr><th style="width:24%">Média</th><th style="width:18%">Pressão (mmHg)</th><th style="width:14%">Medições</th><th>Comparação</th></tr></thead>
<tbody>${averageRow(input.guidedWeek ? 'Manhã e noite' : 'Geral', overall)}${averageRow('Manhã (4h às 12h)', morning)}${averageRow('Noite (17h às 4h)', evening)}</tbody>
</table>
<p>Menor e maior valor: sistólica de ${range(summary.systolic)} mmHg, diastólica de ${range(summary.diastolic)} mmHg.${summary.heart_rate.avg === null ? '' : ` Pulso médio: ${Math.round(summary.heart_rate.avg)} bpm (de ${range(summary.heart_rate)}).`}</p>
${outside && input.guidedWeek ? `<p>${outside === 1 ? 'Uma medição feita à tarde está na lista, mas não entra' : `${outside} medições feitas à tarde estão na lista, mas não entram`} nas médias da semana guiada.</p>` : ''}
</section>` : '<p>Nenhuma medição neste período.</p>'}
<div class="notes keep small">
<p>${REFERENCE_NOTE} Para a média das medidas feitas em casa, a referência é ${REFERENCE}.</p>
<p>Valores informados pela pessoa que usa o aplicativo PressãoViva. Este relatório não é um diagnóstico e não substitui a consulta médica.</p>
</div>
${chart(points)}
${reminders.length ? `<section class="keep">
<h2>Remédios cadastrados no aplicativo</h2>
<table><thead><tr><th style="width:50%">Remédio</th><th>Horários</th></tr></thead><tbody>${reminders.map(({ name: medication, times }) =>
    `<tr><td>${escapeHtml(medication)}</td><td>${times.join(', ')}</td></tr>`).join('')}</tbody></table>
</section>` : ''}
${count ? `<h2>Todas as medições (${count})</h2>
<p class="small">O sinal – quer dizer não informado.${points.some(doubtfulMedication) ? ' * Medição feita na versão antiga do aplicativo, que marcava “Não” quando a pergunta ficava sem resposta.' : ''}</p>
<table class="readings">
<thead><tr><th style="width:16%">Data e hora</th><th style="width:11%">Pressão (mmHg)</th><th style="width:7%">Pulso (bpm)</th><th style="width:14%">Faixa</th><th style="width:9%">Braço</th><th style="width:19%">Remédio tomado</th><th>Sintomas e observações</th></tr></thead>
<tbody>${points.map(readingRow).join('\n')}</tbody>
</table>` : ''}
</body>
</html>`;
}
