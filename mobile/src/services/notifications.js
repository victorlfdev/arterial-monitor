export async function requestPermissions() {
  try {
    const Notifications = await import('expo-notifications');
    if (Notifications.setNotificationChannelAsync) {
      await Notifications.setNotificationChannelAsync('readings', {
        name: 'Lembretes de medição',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const { status } = await Notifications.requestPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleDailyAlarm(hour, minute, identifier) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error('Horário de lembrete inválido.');
  }
  try {
    const Notifications = await import('expo-notifications');

    const triggerConfig = {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: 'readings',
    };

    return await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ Hora da medição!',
        body: 'Registre sua pressão arterial no app',
      },
      trigger: triggerConfig,
      identifier,
    });
  } catch (error) {
    throw new Error('Não foi possível agendar o lembrete. Verifique as permissões de notificações.', { cause: error });
  }
}

export async function cancelAlarm(identifier) {
  try {
    const Notifications = await import('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(identifier);
  } catch (error) {
    throw new Error('Não foi possível cancelar o lembrete.', { cause: error });
  }
}

export async function cancelAllAlarms() {
  try {
    const Notifications = await import('expo-notifications');
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    console.log('Notificações não disponíveis no Expo Go');
  }
}
