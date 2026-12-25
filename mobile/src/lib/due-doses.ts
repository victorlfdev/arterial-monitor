import type { DoseToday } from '../types';
import { doseDay } from './dates';
import { comparableName } from './names';
import { slotOn } from './schedule';

export interface DueDoses {
  /** As que estão na hora, todas do mesmo horário. Vazio = nada para agora. */
  now: DoseToday[];
  /** O horário delas */
  at: Date | null;
  /** Passaram da hora sem marcação, mas não são o assunto de agora */
  unmarked: DoseToday[];
  /** Marcadas ou ainda por vir */
  others: DoseToday[];
}

export const slotOf = (dose: Pick<DoseToday, 'hour' | 'minute'>, now: Date): Date => slotOn(doseDay(dose.hour, now), dose);

/** Cadastrada depois do horário de hoje: só vale a partir da próxima, mas quem já tomou pode marcar. */
export const startsLater = (dose: Pick<DoseToday, 'hour' | 'plan'>, now: Date): boolean => !!dose.plan.since && dose.plan.since > doseDay(dose.hour, now);

/**
 * O que é para agora: as doses sem marcação do horário mais recente. Uma dose sai daqui ao ser marcada,
 * quando chega outro horário do mesmo remédio (para ninguém tomar duas de uma vez) ou às 4h, com o dia.
 */
export function dueDoses(doses: readonly DoseToday[], now: Date): DueDoses {
  const all = doses.map(dose => ({ dose, at: slotOf(dose, now).getTime() }));
  const past = all.filter(({ dose, at }) => !dose.takenAt && !dose.skippedAt && at <= now.getTime()
    && !startsLater(dose, now));
  const open = past.filter(({ dose, at }) => !all.some(other =>
    other.at > at && other.at <= now.getTime() && comparableName(other.dose.name) === comparableName(dose.name)));
  const latest = Math.max(...open.map(({ at }) => at));
  const current = open.filter(({ at }) => at === latest).map(({ dose }) => dose);
  return {
    now: current,
    at: current.length ? new Date(latest) : null,
    unmarked: past.map(({ dose }) => dose).filter(dose => !current.includes(dose)),
    others: doses.filter(dose => !past.some(item => item.dose === dose)),
  };
}
