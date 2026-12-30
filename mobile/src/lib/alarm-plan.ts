import type { DoseMark, MedicationReminder } from '../types';
import { addDays, dayKey, parseInstant } from './dates';
import { periodOf, type Period } from './readingStats';
import { ALL_WEEKDAYS, slotOn } from './schedule';

/** Um aviso diário para medir, só deste aparelho. */
export interface MeasurementAlert { enabled: boolean; hour: number; minute: number }

export interface AlertSettings {
  morning: MeasurementAlert;
  evening: MeasurementAlert;
  /** Medição com alarme em tela cheia, em vez de notificação */
  measurementAlarm: boolean;
  /** Mostra "Remédio" no lugar do nome */
  hideNames: boolean;
  /** O alarme fala o nome e a dose do remédio */
  voice: boolean;
  /** 5, 10, 15 ou 30 */
  snoozeMinutes: number;
}

export interface AlertData {
  owner: string;
  reminders: readonly MedicationReminder[];
  /** Doses e pulos a partir de doneSince() */
  marks: readonly DoseMark[];
  /** Horas das medições a partir de doneSince() */
  readings: readonly string[];
}

export interface PlannedAlert {
  id: string;
  kind: 'medication' | 'measurement';
  title: string;
  detail: string | null;
  hour: number;
  minute: number;
  weekdays: number;
  endsOn: string | null;
  /** Os dois nulos sem ciclo */
  everyDays: number | null;
  /** yyyy-MM-dd */
  cycleStart: string | null;
  mode: 'alarm' | 'notification';
  doneDays: string[];
  openUrl: string;
}

export interface PlannedAlerts { owner: string; entries: PlannedAlert[]; hideNames: boolean; snoozeMinutes: number; voice: boolean }

export const MEASUREMENT_TITLE = 'Hora de medir a pressão';
export const MEASUREMENT_DETAIL = 'Sente-se e descanse 5 minutos antes.';

/** Uma ocorrência de anteontem ainda pode estar adiada; antes disso, nada mais toca. */
const DONE_DAYS = 2;
export const doneSince = (now: Date): string => addDays(dayKey(now), -DONE_DAYS);

/** Dias em que já se mediu no período do aviso: o de 1h da manhã é da noite anterior. */
function measuredDays(alert: MeasurementAlert, readings: readonly string[], now: Date): string[] {
  const measured = new Set(readings.map(createdAt => {
    const { day, period } = periodOf(new Date(parseInstant(createdAt)));
    return `${day}|${period}`;
  }));
  // Até amanhã: o aviso da próxima madrugada é desta noite, e o app pode não abrir antes dele.
  return Array.from({ length: DONE_DAYS + 2 }, (_, index) => addDays(doneSince(now), index)).filter(day => {
    const slot = periodOf(slotOn(day, alert));
    return measured.has(`${slot.day}|${slot.period}`);
  });
}

/** Tudo o que deve tocar neste aparelho. `link` monta o endereço aberto ao tocar no aviso. */
export function planAlerts(data: AlertData, settings: AlertSettings, link: (path: string) => string, now: Date): PlannedAlerts {
  const since = doneSince(now);
  const medications = data.reminders.filter(reminder => reminder.enabled).map(({ key, name, hour, minute, plan }): PlannedAlert => ({
    id: key, kind: 'medication', title: name, detail: plan.dose, hour, minute, weekdays: plan.weekdays, endsOn: plan.endsOn,
    everyDays: plan.everyDays, cycleStart: plan.cycleStart,
    mode: plan.alarm ? 'alarm' : 'notification',
    doneDays: data.marks.filter(mark => mark.reminderKey === key && mark.day >= since).map(mark => mark.day).sort(),
    openUrl: link(''),
  }));
  const measurements = (['morning', 'evening'] as const satisfies readonly Period[]).filter(period => settings[period].enabled).map((period): PlannedAlert => ({
    id: `measure-${period}`, kind: 'measurement', title: MEASUREMENT_TITLE, detail: MEASUREMENT_DETAIL,
    hour: settings[period].hour, minute: settings[period].minute, weekdays: ALL_WEEKDAYS, endsOn: null,
    everyDays: null, cycleStart: null,
    mode: settings.measurementAlarm ? 'alarm' : 'notification',
    doneDays: measuredDays(settings[period], data.readings, now),
    openUrl: link('new-reading'),
  }));
  return {
    owner: data.owner, entries: [...medications, ...measurements].sort((a, b) => (a.id < b.id ? -1 : 1)),
    hideNames: settings.hideNames, snoozeMinutes: settings.snoozeMinutes, voice: settings.voice,
  };
}
