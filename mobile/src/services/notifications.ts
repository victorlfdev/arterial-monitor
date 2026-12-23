import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import type { MedicationReminder } from '../types';

const CHANNEL_ID = 'readings';
const MEASUREMENT_HOURS = { morning: 8, evening: 20 } as const;
export type MeasurementPeriod = keyof typeof MEASUREMENT_HOURS;

const measurementId = (period: MeasurementPeriod) => `reading-${period}`;
const MEDICATION_PREFIX = 'medication-';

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
    if (await requestPermissions()) return 'granted';
    if (!before.canAskAgain) return 'blocked';
    // Desligadas nos ajustes do Android, elas só se mostram bloqueadas depois de um pedido que não aparece.
    return Platform.OS === 'android' && !(await notifications.getPermissionsAsync()).canAskAgain ? 'blocked' : 'denied';
  } catch {
    return 'blocked';
  }
}

/** Estado real: o que está agendado no sistema e se ele permite avisar. */
export async function getReminderState(): Promise<{ morning: boolean; evening: boolean; permission: boolean }> {
  const notifications = await load();
  if (!notifications) return { morning: false, evening: false, permission: false };
  try {
    const [permission, scheduled] = await Promise.all([
      hasPermission(notifications), notifications.getAllScheduledNotificationsAsync(),
    ]);
    const ids = new Set(scheduled.map(item => item.identifier));
    return { morning: ids.has(measurementId('morning')), evening: ids.has(measurementId('evening')), permission };
  } catch {
    return { morning: false, evening: false, permission: false };
  }
}

async function scheduleDaily(
  notifications: Notifications, identifier: string, hour: number, minute: number, title: string, body: string,
): Promise<void> {
  // O mesmo identificador substitui o agendamento anterior.
  await notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, sound: true },
    trigger: { type: notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNEL_ID },
  });
}

async function requirePermission(): Promise<void> {
  if (!await requestPermissions()) {
    throw new UserError('Ative as notificações do PressãoViva nas configurações do aparelho para receber lembretes.');
  }
}

function scheduleMeasurement(notifications: Notifications, period: MeasurementPeriod): Promise<void> {
  return scheduleDaily(notifications, measurementId(period), MEASUREMENT_HOURS[period], 0,
    'Hora de medir a pressão', 'Sente-se, descanse 5 minutos e registre sua medição.');
}

/** Lembrete diário de medição: 8h ou 20h. Na web não faz nada. */
export async function setMeasurementReminder(period: MeasurementPeriod, enabled: boolean): Promise<void> {
  const notifications = await load();
  if (!notifications) return;
  if (!enabled) {
    await notifications.cancelScheduledNotificationAsync(measurementId(period)).catch(error => {
      throw toUserError(error, 'Não foi possível desligar o lembrete.');
    });
    return;
  }
  await requirePermission();
  try {
    await scheduleMeasurement(notifications, period);
  } catch (error) {
    throw toUserError(error, 'Não foi possível agendar o lembrete.');
  }
}

/** Agenda (ou cancela, se desligado) o aviso diário de um remédio. */
export async function scheduleMedicationReminder(reminder: MedicationReminder): Promise<void> {
  if (!reminder.enabled) return cancelMedicationReminder(reminder.id);
  const notifications = await load();
  if (!notifications) return;
  await requirePermission();
  try {
    await scheduleMedication(notifications, reminder);
  } catch (error) {
    throw toUserError(error, 'Não foi possível agendar o lembrete.');
  }
}

const medicationBody = (name: string) => `${name}. Depois de tomar, marque no app.`;

function scheduleMedication(notifications: Notifications, reminder: MedicationReminder): Promise<void> {
  return scheduleDaily(notifications, `${MEDICATION_PREFIX}${reminder.id}`, reminder.hour, reminder.minute,
    'Hora do remédio', medicationBody(reminder.name));
}

type Scheduled = Awaited<ReturnType<Notifications['getAllScheduledNotificationsAsync']>>[number];

/** O que está no sistema já é este lembrete? O Android devolve a hora solta; o iOS, em dateComponents. */
function isUpToDate({ content, trigger }: Scheduled, reminder: MedicationReminder): boolean {
  const at = (trigger && 'dateComponents' in trigger ? trigger.dateComponents : trigger) as { hour?: number; minute?: number } | null;
  return at?.hour === reminder.hour && at.minute === reminder.minute && content?.body === medicationBody(reminder.name);
}

export async function cancelMedicationReminder(id: number): Promise<void> {
  const notifications = await load();
  if (!notifications) return;
  try {
    await notifications.cancelScheduledNotificationAsync(`${MEDICATION_PREFIX}${id}`);
  } catch (error) {
    throw toUserError(error, 'Não foi possível cancelar o lembrete.');
  }
}

/** Antes de trocar de conta: os avisos de remédio de uma pessoa não podem tocar para outra. Os de medir ficam. */
export async function cancelMedicationReminders(): Promise<void> {
  const notifications = await load();
  if (!notifications) return;
  try {
    for (const { identifier } of await notifications.getAllScheduledNotificationsAsync()) {
      if (identifier.startsWith(MEDICATION_PREFIX)) await notifications.cancelScheduledNotificationAsync(identifier);
    }
  } catch (error) {
    throw toUserError(error, 'Não foi possível desligar os lembretes de remédio da outra conta. Tente de novo.');
  }
}

/** O Android pode entregar um aviso até uma hora depois: refazê-lo nesse intervalo faria perder o de hoje. */
function mayBeLate(hour: number, minute: number, now: Date): boolean {
  const late = (now.getHours() * 60 + now.getMinutes() - hour * 60 - minute + 1440) % 1440;
  return late <= 60;
}

/**
 * Deixa os avisos agendados iguais aos lembretes: remove os que sobraram, agenda os que faltam e
 * os que mudaram, mesmo perto da hora. Um aviso já certo não é tocado, a não ser com `renew`: aí é
 * refeito, o que torna pontual o que foi agendado antes de a pessoa permitir alarmes. Nunca pede
 * permissão.
 */
export async function restoreMedicationReminders(
  reminders: MedicationReminder[], { renew = false, now = new Date() }: { renew?: boolean; now?: Date } = {},
): Promise<void> {
  const notifications = await load();
  if (!notifications) return;
  /** A falha em um aviso não pode deixar os outros sem tocar; tenta de novo no próximo sync ou abertura. */
  const attempt = (task: Promise<void>) => task.catch(error => console.warn('Aviso não atualizado:', error));
  try {
    const scheduled = new Map((await notifications.getAllScheduledNotificationsAsync()).map(item => [item.identifier, item]));
    const wanted = reminders.filter(reminder => reminder.enabled);
    const wantedIds = new Set(wanted.map(reminder => `${MEDICATION_PREFIX}${reminder.id}`));
    for (const id of scheduled.keys()) {
      if (id.startsWith(MEDICATION_PREFIX) && !wantedIds.has(id)) await attempt(notifications.cancelScheduledNotificationAsync(id));
    }
    if (!await hasPermission(notifications)) return;
    for (const reminder of wanted) {
      const existing = scheduled.get(`${MEDICATION_PREFIX}${reminder.id}`);
      if (existing && isUpToDate(existing, reminder) && (!renew || mayBeLate(reminder.hour, reminder.minute, now))) continue;
      await attempt(scheduleMedication(notifications, reminder));
    }
    if (!renew) return;
    for (const period of ['morning', 'evening'] as const) {
      if (scheduled.has(measurementId(period)) && !mayBeLate(MEASUREMENT_HOURS[period], 0, now)) {
        await attempt(scheduleMeasurement(notifications, period));
      }
    }
  } catch {
    // Os lembretes continuam salvos; tenta de novo no próximo sync ou abertura.
  }
}

export async function sendTestNotification(): Promise<void> {
  const notifications = await load();
  if (!notifications) throw new UserError('As notificações só funcionam no aplicativo instalado no celular.');
  await requirePermission();
  try {
    await notifications.scheduleNotificationAsync({
      content: { title: 'PressãoViva', body: 'As notificações estão funcionando.', sound: true },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
    });
  } catch (error) {
    throw toUserError(error, 'Não foi possível enviar a notificação de teste.');
  }
}
