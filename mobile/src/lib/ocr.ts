/**
 * Lê os números do visor de um aparelho de pressão a partir do texto reconhecido.
 * Regra principal: nunca adivinhar. O que ficar em dúvida volta null, com confident: false.
 */

export interface MonitorReading {
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  confident: boolean;
}

type Field = 'systolic' | 'diastolic' | 'heartRate';
type Token = { field: Field } | { value: number };

const RANGES: Record<Field, [number, number]> = {
  systolic: [60, 280],
  diastolic: [30, 180],
  heartRate: [30, 220],
};

const LABELS: [Field, string][] = [
  ['systolic', 'SYSTOLIC|SISTOLICA|SYS|SIS'],
  ['diastolic', 'DIASTOLIC|DIASTOLICA|DIA'],
  ['heartRate', 'PULSE|PULSO|PULS|PUL|PR|BPM'],
];
const TOKEN = new RegExp(`${LABELS.map(([, words]) => `\\b(${words})(?![A-Z])`).join('|')}|(?<![\\d.,])(\\d{2,3})(?![\\d.,]*\\d)`, 'g');

function clean(line: string): string {
  return line
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    // Unidades, para não serem confundidas com rótulos ("/min" acompanha o pulso).
    .replace(/MM\s*HG|KPA|\/\s*MIN\b/g, ' ')
    // Data e hora mostradas pelo aparelho.
    .replace(/\b\d{4}[/.-]\d{1,2}[/.-]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, ' ')
    .replace(/\b(0?[1-9]|[12]\d|3[01])[/.-](0?[1-9]|[12]\d|3[01])\b/g, ' ')
    .replace(/\b\d{1,2}\s*[:H]\s*\d{2}(\s*[:M]\s*\d{2})?\s*([AP]\.?M\b\.?)?/g, ' ')
    .replace(/\b\d{1,2}\s*[AP]\.?M\b\.?/g, ' ')
    // Posição na memória e usuário.
    .replace(/\b(MEMORIA|MEMORY|MEM|M|USER|USUARIO|NO|N)\s*[.:#]?\s*\d{1,3}\b/g, ' ')
    // Dígitos do visor separados um a um: "1 2 8".
    .replace(/(?<![\d.,])\d(?: \d){1,2}(?![\d.,]| \d)/g, digits => digits.replace(/ /g, ''))
    // Rótulo colado ao número: "SYS128", "128SYS".
    .replace(/([A-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Z])/g, '$1 $2');
}

function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  for (const match of clean(line).matchAll(TOKEN)) {
    const label = LABELS.findIndex((_, index) => match[index + 1] !== undefined);
    if (label >= 0) tokens.push({ field: LABELS[label][0] });
    else tokens.push({ value: Number(match[LABELS.length + 1]) });
  }
  return tokens;
}

/** "128 72" numa linha e "82" na outra: não dá para saber se as linhas são colunas do visor. */
function uneven(rows: Token[][]): boolean {
  const sizes = rows.map(tokens => tokens.filter(token => 'value' in token).length).filter(Boolean);
  return new Set(sizes).size > 1;
}

/** Liga rótulos a números só quando a disposição não deixa dúvida. */
function pair(tokens: Token[]): Partial<Record<Field, number>> | null {
  const labels = tokens.filter((token): token is { field: Field } => 'field' in token);
  const numbers = tokens.filter((token): token is { value: number } => 'value' in token);
  if (!labels.length || labels.length !== numbers.length) return null;
  if (new Set(labels.map(label => label.field)).size !== labels.length) return null;
  const shape = tokens.map(token => ('field' in token ? 'L' : 'N')).join('');
  if (!/^(L+N+|N+L+|(LN)+|(NL)+)$/.test(shape)) return null;
  return Object.fromEntries(labels.map((label, index) => [label.field, numbers[index].value]));
}

function inRange(field: Field, value: number): boolean {
  return value >= RANGES[field][0] && value <= RANGES[field][1];
}

function plausiblePair(systolic: number, diastolic: number): boolean {
  return inRange('systolic', systolic) && inRange('diastolic', diastolic) && systolic - diastolic >= 10;
}

const ERROR_SCREEN = /\b(ERR|ERRO|ERROR|E)[ -]?(\d{1,2})?\b/i;
const NOTHING: MonitorReading = { systolic: null, diastolic: null, heartRate: null, confident: false };

export function parseMonitorText(lines: string[]): MonitorReading {
  let rows = lines.flatMap(line => line.split(/\r?\n/));
  // O aparelho está mostrando um erro de medição, não um resultado.
  if (rows.some(row => ERROR_SCREEN.test(row))) return NOTHING;
  // "PUL 72 BPM": rótulo e unidade falam do mesmo número.
  if (rows.some(row => /\bPU?L/i.test(row))) rows = rows.map(row => row.replace(/BPM/gi, ' '));

  // "128/82" ou "128 x 82", com o pulso rotulado ou sozinho.
  const text = rows.map(clean).join('\n');
  const slashes = [...text.matchAll(/(?<!\d)(\d{2,3})\s*[/X]\s*(\d{2,3})(?!\d)/g)];
  if (slashes.length === 1) {
    const [whole, first, second] = slashes[0];
    const rest = text.replace(whole, ' ').split('\n').flatMap(tokenize);
    const numbers = rest.flatMap(token => ('value' in token ? [token.value] : []));
    if (!plausiblePair(Number(first), Number(second)) || numbers.length > 1) return NOTHING;
    const [pulse] = numbers;
    const heartRate = pulse !== undefined && inRange('heartRate', pulse) ? pulse : null;
    const pulseMissing = heartRate === null && (pulse !== undefined || rest.some(token => 'field' in token && token.field === 'heartRate'));
    return { systolic: Number(first), diastolic: Number(second), heartRate, confident: !pulseMissing };
  }

  // Primeiro as linhas que se explicam sozinhas; depois o que sobrou, na ordem do visor.
  const found: Partial<Record<Field, number>> = {};
  const conflicts = new Set<Field>();
  const assign = (values: Partial<Record<Field, number>>) => {
    for (const [field, value] of Object.entries(values) as [Field, number][]) {
      if (found[field] !== undefined && found[field] !== value) conflicts.add(field);
      found[field] = value;
    }
  };
  const all = rows.map(tokenize);
  const pendingRows: Token[][] = [];
  for (const tokens of all) {
    const values = pair(tokens);
    if (values) assign(values);
    else pendingRows.push(tokens);
  }
  const pending = pendingRows.flat();
  const labels = all.flat().filter((token): token is { field: Field } => 'field' in token);
  const numbers = all.flat().flatMap(token => ('value' in token ? [token.value] : []));

  let leftovers = pending.some(token => 'value' in token);
  const rest = uneven(pendingRows) ? null : pair(pending);
  if (rest) {
    assign(rest);
    leftovers = false;
  }

  // Sem rótulos (ou com rótulos incompletos), vale a ordem de cima para baixo:
  // sistólica, diastólica, pulso. Exige exatamente os três números.
  if (leftovers && numbers.length === 3 && !uneven(all)) {
    const [systolic, diastolic, heartRate] = numbers;
    const agrees = (Object.keys(found) as Field[]).every(field => found[field] === { systolic, diastolic, heartRate }[field]);
    // Um rótulo antes do número que não é o seu desmente essa ordem.
    const order: Field[] = ['systolic', 'diastolic', 'heartRate'];
    const labelOrder = labels.map(label => order.indexOf(label.field));
    const ordered = labelOrder.every((value, index) => index === 0 || value > labelOrder[index - 1]);
    if (agrees && ordered && plausiblePair(systolic, diastolic) && inRange('heartRate', heartRate)) {
      return { systolic, diastolic, heartRate, confident: true };
    }
  }

  for (const field of Object.keys(found) as Field[]) {
    if (conflicts.has(field) || !inRange(field, found[field]!)) {
      conflicts.add(field);
      delete found[field];
    }
  }
  const { systolic = null, diastolic = null, heartRate = null } = found;
  // Se a sistólica não supera a diastólica, uma das duas foi mal lida: nenhuma serve.
  if (systolic !== null && diastolic !== null && !plausiblePair(systolic, diastolic)) return { ...NOTHING, heartRate };
  const pulseMissing = heartRate === null && labels.some(label => label.field === 'heartRate');
  return {
    systolic, diastolic, heartRate,
    confident: systolic !== null && diastolic !== null && !conflicts.size && !leftovers && !pulseMissing,
  };
}

/** Linha reconhecida e a caixa dela na foto, em pixels. */
export interface TextLine {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Uma leitura da foto: o texto reconhecido e o que cada leitor de dígitos viu no visor. */
export interface PhotoPass {
  lines: TextLine[];
  readings: Record<Field, number | null>[];
}

const FIELDS: Field[] = ['systolic', 'diastolic', 'heartRate'];
const center = (line: TextLine) => ({ x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 });

/**
 * Liga cada número ao rótulo que está ao lado dele, mesmo que outra linha do visor não tenha sido lida.
 * A direção em que os rótulos se seguem dá a inclinação do aparelho na foto.
 */
function readBeside(lines: TextLine[]): Partial<Record<Field, number>> {
  const labels: { field: Field; line: TextLine }[] = [];
  const numbers: { value: number; line: TextLine }[] = [];
  for (const line of lines) {
    const tokens = tokenize(line.text);
    if (tokens.length !== 1) continue;
    const [token] = tokens;
    if ('field' in token) labels.push({ field: token.field, line });
    // Só dígitos: "102 DATE" é a data, não um resultado.
    else if (/^[\d ]+$/.test(line.text.trim())) numbers.push({ value: token.value, line });
  }
  // Com os três rótulos dá para saber a distância entre as linhas. Com menos, o vizinho pode ser o que faltou.
  if (labels.length !== 3 || new Set(labels.map(label => label.field)).size !== 3) return {};
  const [first, , last] = FIELDS.map(field => center(labels.find(label => label.field === field)!.line));
  const length = Math.hypot(last.x - first.x, last.y - first.y);
  if (!length) return {};
  const along = (line: TextLine) => {
    const { x, y } = center(line);
    return ((x - first.x) * (last.x - first.x) + (y - first.y) * (last.y - first.y)) / length;
  };
  const positions = FIELDS.map(field => along(labels.find(label => label.field === field)!.line));
  const gap = Math.min(positions[1] - positions[0], positions[2] - positions[1]);
  if (gap <= 0) return {};

  const found: Partial<Record<Field, number>> = {};
  for (const [index, field] of FIELDS.entries()) {
    const near = numbers.filter(({ line }) => Math.abs(along(line) - positions[index]) < gap * 0.4);
    if (near.length !== 1 || !inRange(field, near[0].value)) continue;
    // Rótulo acima ou abaixo do número, e não ao lado: a posição não diz de quem ele é.
    const label = labels.find(item => item.field === field)!.line;
    const { line } = near[0];
    const vertical = Math.abs(last.y - first.y) >= Math.abs(last.x - first.x);
    const beside = vertical
      ? line.right <= label.left || line.left >= label.right
      : line.bottom <= label.top || line.top >= label.bottom;
    if (beside) found[field] = near[0].value;
  }
  return found;
}

/** O que o texto da foto diz de cada campo. */
function readText(lines: TextLine[]): Partial<Record<Field, number>> {
  const text = parseMonitorText(lines.map(line => line.text));
  // Sem o pulso, um número solto pode ser o de uma linha que não foi lida: só a posição resolve.
  const loose = lines.some(line => /^[\d ]+$/.test(line.text.trim()));
  if (text.systolic !== null && text.diastolic !== null && (text.heartRate !== null || !loose)) {
    return Object.fromEntries(FIELDS.filter(field => text[field] !== null).map(field => [field, text[field]]));
  }
  return readBeside(lines);
}

/** Os valores que uma leitura da foto viu em cada campo. Mais de um: os leitores discordam. */
function readPass({ lines, readings }: PhotoPass): Record<Field, Set<number>> {
  const seen: Record<Field, Set<number>> = { systolic: new Set(), diastolic: new Set(), heartRate: new Set() };
  if (lines.some(line => ERROR_SCREEN.test(line.text))) return seen;
  for (const reading of [readText(lines), ...readings]) {
    for (const field of FIELDS) {
      const value = reading[field];
      if (value !== null && value !== undefined && inRange(field, value)) seen[field].add(value);
    }
  }
  return seen;
}

/**
 * Junta várias leituras da mesma foto. Os leitores às vezes perdem ou trocam um número dos dígitos de sete
 * segmentos: só vale o valor visto em duas leituras e ao menos o dobro de vezes de qualquer outro.
 */
export function combineReadings(passes: PhotoPass[]): MonitorReading {
  const votes = passes.map(readPass);
  const [systolic, diastolic, heartRate] = FIELDS.map(field => {
    const counts = new Map<number, number>();
    for (const vote of votes) {
      for (const value of vote[field]) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const [best, second] = [...counts].sort((a, b) => b[1] - a[1]);
    return best && best[1] >= 2 && best[1] >= 2 * (second?.[1] ?? 0) ? best[0] : null;
  });
  if (systolic !== null && diastolic !== null && !plausiblePair(systolic, diastolic)) return { ...NOTHING, heartRate };
  return { systolic, diastolic, heartRate, confident: systolic !== null && diastolic !== null && heartRate !== null };
}

/** Alguma leitura viu um pulso, mesmo que ainda não confirmado. */
export function sawPulse(passes: PhotoPass[]): boolean {
  return passes.some(pass => readPass(pass).heartRate.size > 0);
}
