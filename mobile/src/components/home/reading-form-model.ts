import { parseInstant } from "@/lib/dates";
import { guidanceFor, type GuidanceContext } from "@/lib/bpClassification";
import type { Reading, ReadingInput } from "@/types";

/** Regras do formulário de medição, sem tela: tudo aqui é texto digitado entrando e dados saindo. */

export const SYMPTOMS = ["Dor de cabeça", "Tontura", "Falta de ar", "Visão embaçada", "Palpitação", "Dor no peito", "Cansaço"];
/** Pedem socorro com qualquer pressão. */
const ALWAYS_SEVERE = [
  /\b(dor|dores|aperto|pressao|queimacao)\b.*\bpeito\b/, /\bpeito\b.*\b(dor|doi|doendo|apertado|aperto)\b/,
  /falta de ar/, /\bsem ar\b/, /dificuldade (de|para|pra) (respirar|falar)/, /desmai/, /convuls/, /paralis/,
  /(fala|lingua) (enrolada|embolada|arrastada)/, /(boca|rosto) (torta|torto|caid[ao])/, /\bum lado\b/, /(perdi|perda d[ae]) (a )?visao/,
];
/** Pedem socorro quando a pressão está alterada. */
const SEVERE = [...ALWAYS_SEVERE, /(visao|vista) (embacada|turva|dupla)/, /confus/, /fraqueza/, /(dormencia|formigamento)/];

export interface FormValues {
  systolic: string;
  diastolic: string;
  heartRate: string;
  arm: Reading["arm"];
  medicationUsed: Reading["medication_used"];
  medicationName: string;
  symptoms: string[];
  otherSymptoms: string;
  notes: string;
  /** null = agora, na hora em que a pessoa salvar */
  when: { date: string; time: string } | null;
}

export type FormErrors = Partial<Record<"systolic" | "diastolic" | "heartRate" | "date" | "time", string>>;

const pad = (value: number) => String(value).padStart(2, "0");
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function formatWhen(date: Date): { date: string; time: string } {
  return {
    date: `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/** Separa os sintomas conhecidos (chips) do que foi escrito à mão, sem perder nada. */
export function splitSymptoms(text: string | null): { symptoms: string[]; otherSymptoms: string } {
  const symptoms: string[] = [];
  const other: string[] = [];
  for (const part of (text ?? "").split(",").map(item => item.trim()).filter(Boolean)) {
    const known = SYMPTOMS.find(symptom => plain(symptom) === plain(part));
    if (!known) other.push(part);
    else if (!symptoms.includes(known)) symptoms.push(known);
  }
  return { symptoms, otherSymptoms: other.join(", ") };
}

export function joinSymptoms(symptoms: string[], other: string): string | null {
  return [...SYMPTOMS.filter(symptom => symptoms.includes(symptom)), other.trim()].filter(Boolean).join(", ") || null;
}

/** Sintomas que podem pedir socorro, marcados ou escritos. Na dúvida, avisa. */
export function severeSymptoms(text: string | null): string[] {
  return (text ?? "").split(",").map(part => part.trim()).filter(part => SEVERE.some(sign => sign.test(plain(part))));
}

export function needsEmergencyNotice(systolic: number, diastolic: number, symptoms: string | null, context: GuidanceContext = {}): boolean {
  const found = severeSymptoms(symptoms).map(plain);
  if (found.some(symptom => ALWAYS_SEVERE.some(sign => sign.test(symptom)))) return true;
  // O que a pessoa contou sobre si pode acrescentar um alerta, nunca tirar: antes dos 18, a pressão baixa vira só informação.
  return found.length > 0 && [context, {}].some(who => guidanceFor(systolic, diastolic, who).level !== "info");
}

export function initialValues(original: Reading | null, lastArm: Reading["arm"]): FormValues {
  if (!original) {
    return {
      systolic: "", diastolic: "", heartRate: "", arm: lastArm, medicationUsed: null, medicationName: "",
      symptoms: [], otherSymptoms: "", notes: "", when: null,
    };
  }
  const time = parseInstant(original.created_at);
  return {
    systolic: String(original.systolic),
    diastolic: String(original.diastolic),
    heartRate: original.heart_rate ? String(original.heart_rate) : "",
    arm: original.arm,
    medicationUsed: original.medication_used,
    medicationName: original.medication_name ?? "",
    ...splitSymptoms(original.symptoms),
    notes: original.notes ?? "",
    when: Number.isFinite(time) ? formatWhen(new Date(time)) : { date: "", time: "" },
  };
}

/** Três dígitos, ou dois quando o primeiro é 4 ou mais: não existe pressão de 400 para cima. */
export function isCompleteNumber(value: string): boolean {
  return value.length === 3 || (value.length === 2 && value[0] >= "4");
}

/**
 * Lê o que foi digitado ou colado num campo de número. "120/80" traz dois valores.
 * `advance` diz se dá para pular ao próximo campo: só quando a pessoa acabou de
 * completar o número, nunca quando apaga ou corrige.
 */
export function readNumberInput(text: string, previous: string): { values: string[]; advance: boolean } {
  const groups = (text.match(/\d+/g) ?? []).map(group => group.slice(0, 3));
  if (groups.length > 1) return { values: groups, advance: false };
  const value = groups[0] ?? "";
  const grew = value.length > previous.length && value.startsWith(previous);
  const separated = value.length > 1 && /\d\D+$/.test(text);
  return { values: [value], advance: (grew && isCompleteNumber(value)) || separated };
}

/** Põe a barra ou os dois pontos enquanto a pessoa digita; não mexe no texto quando ela corrige. */
function mask(text: string, previous: string, separator: string, sizes: number[]): string {
  const typed = text.length === previous.length + 1 && text.startsWith(previous) ? text[text.length - 1] : "";
  if (/\d/.test(typed)) {
    const parts = previous.split(separator);
    const full = parts[parts.length - 1].length >= sizes[parts.length - 1];
    if (full) return parts.length < sizes.length ? `${previous}${separator}${typed}` : previous;
    return text;
  }
  // Colou só os números: 22122026 ou 0730.
  if (new RegExp(`^\\d{${sizes.reduce((sum, size) => sum + size, 0)}}$`).test(text)) {
    let start = 0;
    return sizes.map(size => text.slice(start, (start += size))).join(separator);
  }
  return [...text].filter(char => /\d/.test(char) || char === separator).join("");
}

export const maskDate = (text: string, previous: string) => mask(text, previous, "/", [2, 2, 4]);
export const maskTime = (text: string, previous: string) => mask(text, previous, ":", [2, 2]);

function readWhen(when: { date: string; time: string }, now: Date): { errors: FormErrors; date: Date | null } {
  const errors: FormErrors = {};
  const day = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(when.date.trim());
  const hour = /^(\d{1,2}):(\d{2})$/.exec(when.time.trim());
  const [dayOfMonth, month, year] = day ? day.slice(1).map(Number) : [0, 0, 0];
  const [hours, minutes] = hour ? hour.slice(1).map(Number) : [99, 99];
  const midnight = new Date(year, month - 1, dayOfMonth);
  if (!day || midnight.getMonth() !== month - 1 || midnight.getDate() !== dayOfMonth || year < 1900) {
    errors.date = "Digite uma data válida, como 05/03/2026.";
  } else if (midnight.getTime() > now.getTime()) {
    errors.date = "A data não pode estar no futuro.";
  }
  if (hours > 23 || minutes > 59) errors.time = "Digite uma hora válida, como 07:30.";
  if (errors.date || errors.time) return { errors, date: null };
  const date = new Date(year, month - 1, dayOfMonth, hours, minutes);
  if (date.getTime() > now.getTime()) return { errors: { time: "Esta hora ainda não chegou." }, date: null };
  return { errors, date };
}

/** Confere tudo. `input` só existe quando não há erro. */
export function readForm(
  values: FormValues, original: Reading | null, now: Date = new Date(),
): { errors: FormErrors; input: ReadingInput | null } {
  const errors: FormErrors = {};
  const systolic = Number(values.systolic);
  const diastolic = Number(values.diastolic);
  const heartRate = values.heartRate ? Number(values.heartRate) : null;

  if (!values.systolic) errors.systolic = "Digite a máxima.";
  else if (systolic < 40) errors.systolic = "Digite o número completo, como 140.";
  else if (systolic > 300) errors.systolic = "Confira este número: ele vai até 300.";
  if (!values.diastolic) errors.diastolic = "Digite a mínima.";
  else if (diastolic < 20) errors.diastolic = "Digite o número completo, como 90.";
  else if (diastolic > 200) errors.diastolic = "Confira este número: ele vai até 200.";
  else if (!errors.systolic && diastolic >= systolic) errors.diastolic = "A mínima precisa ser menor que a máxima.";
  if (heartRate !== null && (heartRate < 20 || heartRate > 250)) {
    errors.heartRate = "Use um número entre 20 e 250, ou deixe em branco.";
  }

  const initial = original && initialValues(original, null);
  const { when } = values;
  // Data não tocada: mantém o instante original, com segundos e tudo.
  const untouched = !!initial?.when && when?.date === initial.when.date && when.time === initial.when.time;
  let createdAt: string | undefined = now.toISOString();
  if (untouched) createdAt = undefined;
  else if (when) {
    const read = readWhen(when, now);
    Object.assign(errors, read.errors);
    createdAt = read.date?.toISOString();
  }
  if (Object.keys(errors).length) return { errors, input: null };

  const sameSymptoms = !!initial && joinSymptoms(initial.symptoms, initial.otherSymptoms) === joinSymptoms(values.symptoms, values.otherSymptoms);
  const sameMedication = !!initial && initial.medicationUsed === values.medicationUsed && initial.medicationName === values.medicationName;
  return {
    errors,
    input: {
      systolic, diastolic, heart_rate: heartRate, arm: values.arm,
      medication_used: values.medicationUsed,
      medication_name: sameMedication ? original!.medication_name
        : values.medicationUsed === 1 ? values.medicationName.trim() || null : null,
      symptoms: sameSymptoms ? original!.symptoms : joinSymptoms(values.symptoms, values.otherSymptoms),
      notes: values.notes.trim() || null,
      created_at: createdAt,
    },
  };
}

/**
 * Só o que a pessoa mudou. Outro aparelho pode ter corrigido o resto com o
 * formulário aberto, e gravar a tela inteira desfaria essa correção.
 */
export function changedFields(input: ReadingInput, original: Reading): Partial<ReadingInput> {
  const changes: Partial<ReadingInput> = {};
  // Campos que só fazem sentido juntos vão juntos.
  const groups = [["systolic", "diastolic"], ["medication_used", "medication_name"], ["heart_rate"], ["arm"], ["symptoms"], ["notes"], ["created_at"]] as const;
  for (const group of groups) {
    if (group.some(field => input[field] !== undefined && input[field] !== original[field])) {
      Object.assign(changes, Object.fromEntries(group.map(field => [field, input[field]])));
    }
  }
  return changes;
}

/** Valores possíveis, mas raros: vale olhar o visor de novo. Nunca impede de salvar. */
export function isUnusual({ systolic, diastolic, heart_rate }: ReadingInput): boolean {
  return systolic >= 250 || diastolic >= 150 || systolic < 70 || diastolic < 40 || systolic - diastolic < 15
    || (heart_rate != null && (heart_rate < 35 || heart_rate >= 200));
}

/** Já dá para orientar enquanto a pessoa preenche? */
export function canAssess(values: FormValues): boolean {
  const systolic = Number(values.systolic);
  const diastolic = Number(values.diastolic);
  return systolic >= 40 && diastolic >= 20 && diastolic < systolic;
}
