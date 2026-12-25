import { ageOn, isRealDay } from "@/lib/age";
import type { About, Purpose, Sex } from "@/types";

const OLDEST_ACCEPTED = 120;

export const PURPOSES: { value: Purpose; title: string; detail: string }[] = [
  { value: "pressure", title: "Acompanhar a pressão", detail: "Anotar as medições e ver como a pressão se comporta." },
  { value: "medication", title: "Lembrar dos remédios", detail: "Receber avisos e marcar as doses do dia." },
  { value: "appointment", title: "Preparar uma consulta", detail: "Medir por alguns dias e levar um relatório ao médico." },
];

export const SEXES: { value: Sex; title: string }[] = [
  { value: "female", title: "Feminino" },
  { value: "male", title: "Masculino" },
  { value: "undisclosed", title: "Prefiro não dizer" },
];

/** "1950-03-05" vira "05/03/1950". */
export const formatBirth = (day: string | null) => (day ? day.split("-").reverse().join("/") : "");

/** Data digitada. `day` null sem erro = em branco. */
export function readBirth(text: string, now: Date): { day: string | null; error: string | null } {
  if (!text.trim()) return { day: null, error: null };
  const [, date, month, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim()) ?? [];
  const day = year ? `${year}-${month.padStart(2, "0")}-${date.padStart(2, "0")}` : null;
  if (!isRealDay(day)) return { day: null, error: "Digite uma data válida, como 05/03/1950." };
  const age = ageOn(day, now);
  if (age === null || age > OLDEST_ACCEPTED) return { day: null, error: "Confira o ano de nascimento." };
  return { day, error: null };
}

/** A conta já passou por esta pergunta, mesmo que a pessoa tenha preferido não dizer? */
export const hasAnsweredAbout = (name: string, { birthDate, pregnant, purpose, sex }: About) =>
  !!name && (birthDate !== null || pregnant !== null || purpose !== null || sex !== null);
