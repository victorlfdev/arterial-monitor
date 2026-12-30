import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { doneSince, planAlerts, type AlertSettings, type MeasurementAlert, type PlannedAlert, type PlannedAlerts } from '../lib/alarm-plan';
import { addDays, dayKey, dayToDate, doseDay } from '../lib/dates';
import { UserError, toUserError } from '../lib/errors';
import { ALL_WEEKDAYS, hasWeekday, nextOccurrence } from '../lib/schedule';
import type { DoseToday } from '../types';
import { alarm } from './alarm-module';
import { usingData } from './data-gate';
import { applyDoseActions, getDoseMarks, getFileAccount, getReadingTimes, getReminders, GUEST_OWNER } from './localDB';

export type { AlertSettings, MeasurementAlert } from '../lib/alarm-plan';
export type MeasurementPeriod = 'morning' | 'evening';

const CHANNEL_ID = 'readings';
const MEDICATION_PREFIX = 'medication-';
const MEASUREMENT_PREFIX = 'reading-';
const SETTINGS_KEY = '@pressaoviva_avisos';

const DEFAULT_SETTINGS: AlertSettings = {
  morning: { enabled: false, hour: 8, minute: 0 }, evening: { enabled: false, hour: 20, minute: 0 },
  measurementAlarm: false, hideNames: false, voice: false, snoozeMinutes: 10,
};
export const SNOOZE_OPTIONS = [5, 10, 15, 30] as const;

/** true onde há alarme de verdade: Android com o módulo nativo. */
export function isAlarmSupported(): boolean {
  return alarm !== null;
}

/** null onde não há notificações locais: na web e em ambientes sem o módulo nativo. */
async function load() {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}
type Notifications = NonNullable<Awaited<ReturnType<typeof load>>>;

async function ensureChannel(notifications: Notifications): Promise<void> {
  if (Platform.OS !== 'android') return;
  await notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Lembretes de medição e remédios',
    importance: notifications.AndroidImportance.HIGH,
  });
}

/** Chamar uma vez, ao abrir o app. Sem isto, nada aparece enquanto o app está em primeiro plano. */
export async function configureNotifications(): Promise<void> {
  const notifications = await load();
  if (!notifications) return;
  try {
    notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
      }),
    });
    await ensureChannel(notifications);
  } catch {
    // Sem notificações neste aparelho; getReminderState mostra o estado real.
  }
}

async function hasPermission(notifications: Notifications): Promise<boolean> {
  const { granted, ios } = await notifications.getPermissionsAsync();
  return granted || ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL;
}

/** Pede permissão só se ainda não houver. */
export async function requestPermissions(): Promise<boolean> {
  const notifications = await load();
  if (!notifications) return false;
  try {
    // No Android 13+, o pedido só aparece depois que existe um canal.
    await ensureChannel(notifications);
    return (await hasPermission(notifications)) || (await notifications.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/**
 * Pede permissão por vontade da pessoa. 'blocked': o sistema não mostra mais o pedido, e só
 * os ajustes do aparelho resolvem.
 */
export async function askPermission(): Promise<'granted' | 'denied' | 'blocked'> {
  const notifications = await load();
  if (!notifications) return 'blocked';
  try {
    const before = await notifications.getPermissionsAsync();
    // Um tipo de aviso desligado nos ajustes do Android cala o alarme, e o pedido do sistema não resolve.
    if (await requestPermissions()) return await channelsOpen() ? 'granted' : 'blocked';
    if (!before.canAskAgain) return 'blocked';
    // Desligadas nos ajustes do Android, elas só se mostram bloqueadas depois de um pedido que não aparece.
    return Platform.OS === 'android' && !(await notifications.getPermissionsAsync()).canAskAgain ? 'blocked' : 'denied';
  } catch {
    return 'blocked';
  }
}

/** Os tipos de aviso do alarme estão ligados nos ajustes do Android? */
const channelsOpen = async () => !alarm || (await alarm.getStatus()).notifications;

/** Antes de ligar um aviso. Lança a explicação se a pessoa não permitir. Onde não há avisos, não há o que pedir. */
export async function requirePermission(): Promise<void> {
  if (await load() && !(await requestPermissions() && await channelsOpen())) {
    throw new UserError('Ative as notificações do PressãoViva nas configurações do aparelho para receber lembretes.');
  }
}

export interface ReminderState {
  morning: boolean;
  evening: boolean;
  /** O sistema deixa mostrar avisos */
  permission: boolean;
  /** Os três valem só para o alarme: sem ele são true, por não haver o que resolver */
  fullScreen: boolean;
  exact: boolean;
  batteryFree: boolean;
}

/** O que a pessoa ligou e o que o sistema permite. */
export async function getReminderState(): Promise<ReminderState> {
  const none = { morning: false, evening: false, permission: false, fullScreen: true, exact: true, batteryFree: true };
  try {
    const { morning, evening } = await getAlertSettings();
    const enabled = { morning: morning.enabled, evening: evening.enabled };
    if (alarm) {
      const { notifications: permission, fullScreen, exact, batteryFree } = await alarm.getStatus();
      return { ...enabled, permission, fullScreen, exact, batteryFree };
    }
    const notifications = await load();
    return notifications ? { ...none, ...enabled, permission: await hasPermission(notifications) } : none;
  } catch {
    return none;
  }
}

// ---------------------------------------------------------------- Ajustes dos avisos

const isAlert = (value: unknown): value is MeasurementAlert => {
  const alert = value as MeasurementAlert | null;
  return !!alert && typeof alert.enabled === 'boolean' && Number.isInteger(alert.hour) && alert.hour >= 0 && alert.hour <= 23
    && Number.isInteger(alert.minute) && alert.minute >= 0 && alert.minute <= 59;
};

/** Troca pelo padrão o que não der para usar. */
function cleanSettings(value: Partial<AlertSettings>): AlertSettings {
  return {
    morning: isAlert(value.morning) ? value.morning : DEFAULT_SETTINGS.morning,
    evening: isAlert(value.evening) ? value.evening : DEFAULT_SETTINGS.evening,
    measurementAlarm: value.measurementAlarm === true,
    hideNames: value.hideNames === true,
    voice: value.voice === true,
    snoozeMinutes: (SNOOZE_OPTIONS as readonly unknown[]).includes(value.snoozeMinutes) ? value.snoozeMinutes! : DEFAULT_SETTINGS.snoozeMinutes,
  };
}

const writeSettings = (settings: AlertSettings) => AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

/** Vale só neste aparelho, para qualquer conta. */
export async function getAlertSettings(): Promise<AlertSettings> {
  const saved = await AsyncStorage.getItem(SETTINGS_KEY);
  if (saved) {
    try {
      return cleanSettings(JSON.parse(saved) as Partial<AlertSettings>);
    } catch {
      return DEFAULT_SETTINGS;
    }
  }
  const notifications = await load();
  if (!notifications) return DEFAULT_SETTINGS;
  // Antes desta versão, o que estava ligado era o que estava agendado.
  const ids = new Set((await notifications.getAllScheduledNotificationsAsync()).map(item => item.identifier));
  const settings = {
    ...DEFAULT_SETTINGS,
    morning: { ...DEFAULT_SETTINGS.morning, enabled: ids.has(`${MEASUREMENT_PREFIX}morning`) },
    evening: { ...DEFAULT_SETTINGS.evening, enabled: ids.has(`${MEASUREMENT_PREFIX}evening`) },
  };
  await writeSettings(settings);
  return settings;
}

/** Grava e reagenda. Pede permissão só ao ligar um aviso; se algo falhar, os ajustes ficam como estavam. */
export async function saveAlertSettings(change: Partial<AlertSettings>): Promise<AlertSettings> {
  try {
    const current = await getAlertSettings();
    if ((['morning', 'evening'] as const).some(period => change[period]?.enabled && !current[period].enabled)) await requirePermission();
    return await usingData(() => enqueue(async () => {
      const before = await getAlertSettings();
      const next = cleanSettings({ ...before, ...change });
      await writeSettings(next);
      try {
        await apply(true);
      } catch (error) {
        await writeSettings(before);
        throw error;
      }
      return next;
    }));
  } catch (error) {
    throw toUserError(error, 'Não foi possível mudar os avisos. Tente de novo.');
  }
}

// ---------------------------------------------------------------- Agendamento

/** Um agendamento por vez: dois ao mesmo tempo poderiam deixar valendo o mais antigo. */
let queue: Promise<unknown> = Promise.resolve();
/** Uma atualização que ainda não começou: quem pede outra pega carona nela. */
let waiting: Promise<void> | null = null;
/** O último plano aceito. Repetir o mesmo não faz nada. */
let applied: string | null = null;
let legacyRemoved = false;
let onDoses: () => void = () => {};

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

/**
 * Deixa os avisos do sistema iguais aos dados e aos ajustes, e grava as doses marcadas no alarme.
 * Chame de dentro de `usingData`, depois de qualquer mudança. Nunca pede permissão.
 * `strict`: rejeita se não conseguir; sem ele, tenta de novo na próxima vez. `force`: refaz mesmo sem
 * mudança, por exemplo depois de a pessoa liberar uma permissão.
 */
export function updateAlerts({ strict = false, force = false }: { strict?: boolean; force?: boolean } = {}): Promise<void> {
  if (strict) return enqueue(() => apply(force)).catch(error => { throw toUserError(error, 'Não foi possível agendar o lembrete.'); });
  if (force) return enqueue(() => apply(true)).catch(warn);
  waiting ??= enqueue(() => {
    waiting = null;
    return apply(false);
  }).catch(warn);
  return waiting;
}

const warn = (error: unknown) => console.warn('Avisos não atualizados:', error);

function link(path: string): string {
  const scheme = Constants.expoConfig?.scheme;
  return `${(Array.isArray(scheme) ? scheme[0] : scheme) ?? 'pressaoarterial'}://${path}`;
}

async function apply(force: boolean): Promise<void> {
  const settings = await getAlertSettings();
  // Antes de montar o plano: uma dose já marcada no alarme não pode voltar a tocar.
  if (alarm) await takeDoses().catch(warn);
  const now = new Date();
  const since = doneSince(now);
  const [account, reminders, marks, readings] = [
    await getFileAccount(), await getReminders(), await getDoseMarks(since), await getReadingTimes(dayToDate(addDays(since, -1)).toISOString()),
  ];
  const plan = planAlerts({ owner: account?.id ?? GUEST_OWNER, reminders, marks, readings }, settings, link, now);
  // Sem o módulo, os avisos de um ciclo têm data e acabam: a cada dia, confere se falta agendar mais.
  // Em outro fuso, a mesma hora do relógio é outro instante.
  const text = JSON.stringify(alarm ? plan : [plan, dayKey(now), now.getTimezoneOffset()]);
  if (!force && text === applied) return;
  applied = null;
  if (alarm) {
    await alarm.setPlan(plan);
    // Só agora: até o módulo aceitar o plano, são os avisos antigos que tocam.
    await removeScheduled().catch(warn);
  } else if (!await scheduleHere(plan, now)) return;
  applied = text;
}

/** Os avisos feitos pelo expo-notifications em versões anteriores tocariam em dobro. */
async function removeScheduled(): Promise<void> {
  if (legacyRemoved) return;
  await cancelScheduled(await load());
  legacyRemoved = true;
}

async function cancelScheduled(notifications: Notifications | null, prefixes = [MEDICATION_PREFIX, MEASUREMENT_PREFIX]): Promise<void> {
  if (!notifications) return;
  for (const { identifier } of await notifications.getAllScheduledNotificationsAsync()) {
    if (prefixes.some(prefix => identifier.startsWith(prefix))) await notifications.cancelScheduledNotificationAsync(identifier);
  }
}

async function takeDoses(): Promise<void> {
  const actions = await alarm!.getActions();
  if (!actions.length) return;
  // Gravar antes de apagar da fila: se o app fechar no meio, a dose é lida de novo e não muda nada.
  const { changed, settledUpTo } = await applyDoseActions(actions);
  if (changed) onDoses();
  if (settledUpTo) await alarm!.ackActions(settledUpTo);
}

/**
 * "Lembrar em 10 min" de dentro do app: avisa de novo destas doses. Devolve quando. Só onde há alarme
 * (`isAlarmSupported`) e para remédios com o aviso ligado.
 */
export async function remindAgain(doses: readonly Pick<DoseToday, 'key' | 'hour'>[]): Promise<Date> {
  try {
    return await usingData(() => enqueue(async () => {
      if (!alarm) throw new UserError('Este aparelho não tem o alarme do PressãoViva.');
      const now = new Date();
      const days = new Set(doses.map(dose => doseDay(dose.hour, now)));
      for (const day of days) await alarm.remindAgain(doses.filter(dose => doseDay(dose.hour, now) === day).map(dose => dose.key), day);
      return new Date(now.getTime() + (await getAlertSettings()).snoozeMinutes * 60_000);
    }));
  } catch (error) {
    throw toUserError(error, 'Não foi possível lembrar de novo. Tente outra vez.');
  }
}

/** `listener` é chamado quando doses marcadas no alarme entram no banco. */
export function watchAlarm(listener: () => void): void {
  onDoses = listener;
  // Recusado só durante uma troca de conta, que lê a fila quando termina.
  alarm?.addListener('onAction', () => { usingData(() => updateAlerts()).catch(() => {}); });
}

/**
 * Antes de trocar de conta: nenhum aviso de remédio de uma pessoa pode tocar para outra. O que ela já
 * marcou no alarme é gravado antes. `updateAlerts` refaz os avisos depois da troca.
 */
export function cancelAlerts(): Promise<void> {
  return enqueue(async () => {
    applied = null;
    try {
      if (alarm) {
        await alarm.clearPlan();
        await takeDoses().catch(warn);
      }
      // Os de medir são do aparelho e continuam, a não ser que o alarme cuide deles.
      await cancelScheduled(await load(), [MEDICATION_PREFIX]);
    } catch (error) {
      throw toUserError(error, 'Não foi possível desligar os lembretes de remédio da outra conta. Tente de novo.');
    }
  });
}

// ---------------------------------------------------------------- Sem o alarme: expo-notifications

interface Notice {
  identifier: string; title: string; body: string; hour: number; minute: number;
  /** 1 = domingo … 7 = sábado; null = todo dia */
  weekday: number | null;
  /** Uma vez só, neste instante. O identificador tem o instante: se já existe, está certo. */
  date?: Date;
}
type Scheduled = Awaited<ReturnType<Notifications['getAllScheduledNotificationsAsync']>>[number];

/** O sistema não repete "a cada 3 dias": ficam agendadas só as próximas. O iOS aceita 64 avisos no total. */
const CYCLE_NOTICES = 5;

function toNotices(entry: PlannedAlert, hideNames: boolean, now: Date): Notice[] {
  const { kind, hour, minute, weekdays } = entry;
  const what = hideNames ? '' : `${[entry.title, entry.detail].filter(Boolean).join(', ')}. `;
  const notice = kind === 'measurement'
    ? { identifier: `${MEASUREMENT_PREFIX}${entry.id.replace('measure-', '')}`, title: entry.title, body: `${entry.detail} Depois, registre sua medição.`, hour, minute }
    : { identifier: `${MEDICATION_PREFIX}${entry.id}`, title: 'Hora do remédio', body: `${what}Depois de tomar, marque no app.`, hour, minute };
  if (entry.everyDays) {
    const notices: Notice[] = [];
    for (let date = nextOccurrence({ hour, minute, plan: entry }, now); date && notices.length < CYCLE_NOTICES; date = nextOccurrence({ hour, minute, plan: entry }, date)) {
      const day = dayKey(date);
      if (!entry.doneDays.includes(day)) notices.push({ ...notice, identifier: `${notice.identifier}-${date.getTime()}`, weekday: null, date });
    }
    return notices;
  }
  if (weekdays === ALL_WEEKDAYS) return [{ ...notice, weekday: null }];
  return [0, 1, 2, 3, 4, 5, 6].filter(index => hasWeekday(weekdays, index))
    .map(index => ({ ...notice, identifier: `${notice.identifier}-${index}`, weekday: index + 1 }));
}

/** O que está no sistema já é este aviso? O Android devolve a hora solta; o iOS, em dateComponents. */
function isUpToDate({ content, trigger }: Scheduled, notice: Notice): boolean {
  const at = (trigger && 'dateComponents' in trigger ? trigger.dateComponents : trigger) as { hour?: number; minute?: number; weekday?: number } | null;
  return (!!notice.date || (at?.hour === notice.hour && at.minute === notice.minute && (at.weekday ?? null) === notice.weekday))
    && content?.title === notice.title && content.body === notice.body;
}

/** Remove os que sobraram e agenda os que faltam ou mudaram, sem tocar nos certos. false = sem permissão. */
async function scheduleHere({ entries, hideNames }: PlannedAlerts, now: Date): Promise<boolean> {
  const notifications = await load();
  if (!notifications) return true;
  // O sistema não sabe quando um aviso repetido termina: ele sai na primeira abertura do app depois do último dia.
  const wanted = entries.filter(entry => !entry.endsOn || entry.endsOn >= dayKey(now)).flatMap(entry => toNotices(entry, hideNames, now));
  const ids = new Set(wanted.map(notice => notice.identifier));
  const scheduled = new Map((await notifications.getAllScheduledNotificationsAsync()).map(item => [item.identifier, item]));
  let failure: unknown = null;
  /** A falha em um aviso não pode deixar os outros sem tocar. */
  const attempt = async (task: Promise<unknown>) => { await task.catch(error => { failure ??= error; }); };
  for (const id of scheduled.keys()) {
    if ((id.startsWith(MEDICATION_PREFIX) || id.startsWith(MEASUREMENT_PREFIX)) && !ids.has(id)) await attempt(notifications.cancelScheduledNotificationAsync(id));
  }
  const allowed = await hasPermission(notifications);
  for (const notice of allowed ? wanted : []) {
    const existing = scheduled.get(notice.identifier);
    if (existing && isUpToDate(existing, notice)) continue;
    const { DAILY, DATE, WEEKLY } = notifications.SchedulableTriggerInputTypes;
    const time = { hour: notice.hour, minute: notice.minute, channelId: CHANNEL_ID };
    // O mesmo identificador substitui o agendamento anterior.
    await attempt(notifications.scheduleNotificationAsync({
      identifier: notice.identifier,
      content: { title: notice.title, body: notice.body, sound: true },
      trigger: notice.date ? { type: DATE, date: notice.date, channelId: CHANNEL_ID }
        : notice.weekday === null ? { type: DAILY, ...time } : { type: WEEKLY, weekday: notice.weekday, ...time },
    }));
  }
  if (failure) throw failure;
  return allowed;
}

// ---------------------------------------------------------------- Testes e ajustes do sistema

const openAppSettings = () => Linking.openSettings();

/** Tela do sistema que permite o alarme aparecer com o aparelho bloqueado. */
export async function openFullScreenSettings(): Promise<void> {
  await (alarm ? alarm.openFullScreenSettings() : openAppSettings());
}

/** Tela do sistema que permite alarmes na hora exata. */
export async function openExactAlarmSettings(): Promise<void> {
  await (alarm ? alarm.openExactAlarmSettings() : openAppSettings());
}

/** Pede para a economia de bateria não atrasar os avisos. */
export async function requestBatteryExemption(): Promise<void> {
  await (alarm ? alarm.requestBatteryExemption() : openAppSettings());
}

/** O aparelho tem voz em português que funciona sem internet? */
export async function hasVoice(): Promise<boolean> {
  try {
    return !!alarm && await alarm.checkVoice();
  } catch {
    return false;
  }
}

/** Tela do sistema para instalar ou escolher a voz. */
export async function openVoiceSettings(): Promise<void> {
  await (alarm ? alarm.openVoiceSettings() : openAppSettings());
}

const TEST_ALARM_SECONDS = 5;

/** Um alarme de verdade daqui a 5 segundos. Sem o módulo de alarme, uma notificação na hora. */
export async function testAlarm(): Promise<void> {
  if (!alarm) return sendTestNotification();
  await requirePermission();
  try {
    await alarm.ringTest(TEST_ALARM_SECONDS);
  } catch (error) {
    throw toUserError(error, 'Não foi possível testar o alarme.');
  }
}

export async function sendTestNotification(): Promise<void> {
  const notifications = await load();
  if (!notifications) throw new UserError('As notificações só funcionam no aplicativo instalado no celular.');
  await requirePermission();
  try {
    await notifyNow('PressãoViva', 'As notificações estão funcionando.');
  } catch (error) {
    throw toUserError(error, 'Não foi possível enviar a notificação de teste.');
  }
}

/** Uma notificação comum, agora. Não pede permissão. */
export async function notifyNow(title: string, body: string): Promise<void> {
  const notifications = await load();
  if (!notifications) throw new Error('Sem notificações neste aparelho.');
  await ensureChannel(notifications);
  await notifications.scheduleNotificationAsync({
    content: { title, body, sound: true }, trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
  });
}
