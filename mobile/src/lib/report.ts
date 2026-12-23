import type { MedicationReminder, Reading } from '../types';
import { HOME_AVERAGE_THRESHOLD, REFERENCE_NOTE, assessHomeAverage, classifyPressure } from './bpClassification';
import { parseInstant } from './dates';
import { periodAverages, summarizeReadings, type PeriodAverage } from './readingStats';

export interface ReportInput {
  readings: readonly Reading[];
  from: Date;
  to: Date;
  name?: string;
  reminders?: readonly MedicationReminder[];
  now?: Date;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

const two = (value: number) => String(value).padStart(2, '0');
const formatDate = (date: Date) => `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()}`;
const formatTime = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;
const formatNumber = (value: number | null) => (value === null ? '–' : String(value).replace('.', ','));
const ARM = { left: 'Esquerdo', right: 'Direito' };

type Point = { time: number; reading: Reading };

function chart(points: Point[]): string {
  if (points.length < 2) return '';
  const width = 700;
  const height = 240;
  const box = { left: 40, right: 10, top: 12, bottom: 28 };
  let low: number = HOME_AVERAGE_THRESHOLD.diastolic;
  let high: number = HOME_AVERAGE_THRESHOLD.systolic;
  for (const { reading } of points) {
    low = Math.min(low, reading.diastolic);
    high = Math.max(high, reading.systolic);
  }
  low = Math.floor((low - 5) / 20) * 20;
  high = Math.ceil((high + 5) / 20) * 20;
  const start = points[0].time;
  const span = Math.max(1, points[points.length - 1].time - start);
  const x = (time: number) => (box.left + ((time - start) / span) * (width - box.left - box.right)).toFixed(1);
  const y = (value: number) => (box.top + ((high - value) / (high - low)) * (height - box.top - box.bottom)).toFixed(1);

  const grid: string[] = [];
  for (let value = low; value <= high; value += 20) {
    grid.push(`<line x1="${box.left}" x2="${width - box.right}" y1="${y(value)}" y2="${y(value)}" stroke="#ddd"/>` +
      `<text x="${box.left - 6}" y="${y(value)}" dy="4" text-anchor="end">${value}</text>`);
  }
  const references = Object.values(HOME_AVERAGE_THRESHOLD).map(value =>
    `<line x1="${box.left}" x2="${width - box.right}" y1="${y(value)}" y2="${y(value)}" stroke="#000" stroke-dasharray="2 4"/>`);
  const series = (field: 'systolic' | 'diastolic', dash: string) => {
    const line = points.map(point => `${x(point.time)},${y(point.reading[field])}`);
    const dots = points.length <= 90
      ? line.map(position => `<circle cx="${position.split(',')[0]}" cy="${position.split(',')[1]}" r="2.5"/>`).join('')
      : '';
    return `<polyline points="${line.join(' ')}" fill="none" stroke="#000" stroke-width="1.5"${dash}/>${dots}`;
  };
  return `<h2>Evolução</h2>
<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico da pressão no período">
${grid.join('')}${references.join('')}
${series('systolic', '')}
${series('diastolic', ' stroke-dasharray="6 3"')}
<text x="${box.left}" y="${height - 8}">${formatDate(new Date(start))}</text>
<text x="${width - box.right}" y="${height - 8}" text-anchor="end">${formatDate(new Date(start + span))}</text>
</svg>
<p class="small">Linha contínua: sistólica. Linha tracejada: diastólica. Pontilhado: referência residencial (130/80).</p>`;
}

function averageRow(label: string, average: PeriodAverage | null): string {
  if (!average) return `<tr><td>${label}</td><td>0</td><td colspan="2">Sem medições</td></tr>`;
  return `<tr><td>${label}</td><td>${average.count}</td>` +
    `<td>${formatNumber(average.systolic)}/${formatNumber(average.diastolic)} mmHg</td>` +
    `<td>${assessHomeAverage(average.systolic, average.diastolic).label}</td></tr>`;
}

function readingRow({ time, reading }: Point): string {
  const date = new Date(time);
  const medication = reading.medication_used === null ? 'Não informado'
    : reading.medication_used ? reading.medication_name || 'Sim' : 'Não';
  const notes = [reading.symptoms, reading.notes].filter(Boolean).join('. ');
  return `<tr><td>${formatDate(date)} ${formatTime(date)}</td><td><b>${reading.systolic}/${reading.diastolic}</b></td>` +
    `<td>${formatNumber(reading.heart_rate)}</td><td>${classifyPressure(reading.systolic, reading.diastolic).label}</td>` +
    `<td>${reading.arm ? ARM[reading.arm] : '–'}</td><td>${escapeHtml(medication)}</td><td>${escapeHtml(notes)}</td></tr>`;
}

/** Relatório para o médico: A4, preto no branco, em um único arquivo HTML. */
export function buildReportHtml(input: ReportInput): string {
  const points = input.readings
    .map(reading => ({ time: parseInstant(reading.created_at), reading }))
    .filter(({ time }) => time >= input.from.getTime() && time <= input.to.getTime())
    .sort((a, b) => a.time - b.time);
  const readings = points.map(point => point.reading);
  const summary = summarizeReadings(readings);
  const { morning, evening } = periodAverages(readings);
  const overall = readings.length
    ? { count: readings.length, systolic: summary.systolic.avg!, diastolic: summary.diastolic.avg! }
    : null;
  const range = (value: { min: number | null; max: number | null }) => `${formatNumber(value.min)} a ${formatNumber(value.max)}`;
  const now = input.now ?? new Date();
  const reminders = [...(input.reminders ?? [])].sort((a, b) => a.hour * 60 + a.minute - b.hour * 60 - b.minute);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Relatório de pressão arterial</title>
<style>
@page { size: A4; margin: 15mm; }
body { font: 12px/1.45 Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; }
h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 15px; margin: 18px 0 6px; }
p { margin: 4px 0; } .small { font-size: 11px; }
table { border-collapse: collapse; width: 100%; } thead { display: table-header-group; } tr { page-break-inside: avoid; }
th, td { border: 1px solid #888; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
svg { width: 100%; height: auto; page-break-inside: avoid; } svg text { font: 11px Arial, sans-serif; }
</style>
</head>
<body>
<h1>Relatório de pressão arterial</h1>
${input.name?.trim() ? `<p><b>Nome:</b> ${escapeHtml(input.name.trim())}</p>` : ''}
<p><b>Período:</b> ${formatDate(input.from)} a ${formatDate(input.to)}</p>
<p><b>Gerado em:</b> ${formatDate(now)} às ${formatTime(now)}</p>
<h2>Resumo</h2>
${overall ? `<table>
<thead><tr><th>Média</th><th>Medições</th><th>Pressão</th><th>Comparação</th></tr></thead>
<tbody>${averageRow('Geral', overall)}${averageRow('Manhã (4h às 12h)', morning)}${averageRow('Noite (17h às 4h)', evening)}</tbody>
</table>
<p>Sistólica: ${range(summary.systolic)} mmHg. Diastólica: ${range(summary.diastolic)} mmHg.${summary.heart_rate.avg === null ? '' : ` Pulso médio: ${formatNumber(summary.heart_rate.avg)} bpm (${range(summary.heart_rate)}).`}</p>` : '<p>Nenhuma medição neste período.</p>'}
${chart(points)}
${reminders.length ? `<h2>Remédios cadastrados</h2>
<table><thead><tr><th>Remédio</th><th>Horário</th></tr></thead><tbody>${reminders.map(reminder =>
    `<tr><td>${escapeHtml(reminder.name)}</td><td>${two(reminder.hour)}:${two(reminder.minute)}</td></tr>`).join('')}</tbody></table>` : ''}
${points.length ? `<h2>Todas as medições</h2>
<table>
<thead><tr><th>Data e hora</th><th>Pressão (mmHg)</th><th>Pulso (bpm)</th><th>Faixa</th><th>Braço</th><th>Remédio</th><th>Sintomas e observações</th></tr></thead>
<tbody>${points.map(readingRow).join('\n')}</tbody>
</table>` : ''}
<p class="small">${REFERENCE_NOTE} Para a média das medidas feitas em casa, a referência é 130/80.</p>
<p class="small">Valores informados pelo usuário do aplicativo PressãoViva. Este relatório não é um diagnóstico e não substitui a consulta médica.</p>
</body>
</html>`;
}
