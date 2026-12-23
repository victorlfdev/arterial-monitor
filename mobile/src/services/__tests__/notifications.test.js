const mockNative = {
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  AndroidImportance: { HIGH: 4 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
};
jest.mock('expo-notifications', () => mockNative);
const { Platform } = require('react-native');
const service = require('../notifications');

let scheduled;
beforeEach(() => {
  jest.resetAllMocks();
  Platform.OS = 'android';
  scheduled = new Map();
  mockNative.getPermissionsAsync.mockResolvedValue({ granted: true });
  mockNative.scheduleNotificationAsync.mockImplementation(async request => { scheduled.set(request.identifier, request); return request.identifier; });
  mockNative.cancelScheduledNotificationAsync.mockImplementation(async id => { scheduled.delete(id); });
  mockNative.getAllScheduledNotificationsAsync.mockImplementation(async () => [...scheduled.values()]);
});

test('o aviso aparece com o app aberto e há um canal no Android', async () => {
  await service.configureNotifications();
  const [{ handleNotification }] = mockNative.setNotificationHandler.mock.calls[0];
  expect(await handleNotification()).toMatchObject({ shouldShowBanner: true, shouldShowList: true });
  expect(mockNative.setNotificationChannelAsync).toHaveBeenCalledWith('readings', expect.objectContaining({ importance: 4 }));
});

test('ligar duas vezes não duplica, e o estado vem do que está agendado', async () => {
  await service.setMeasurementReminder('morning', true);
  await service.setMeasurementReminder('morning', true);
  expect([...scheduled.keys()]).toEqual(['reading-morning']);
  expect(scheduled.get('reading-morning').trigger).toEqual({ type: 'daily', hour: 8, minute: 0, channelId: 'readings' });
  expect(await service.getReminderState()).toEqual({ morning: true, evening: false, permission: true });
  await service.setMeasurementReminder('morning', false);
  expect(await service.getReminderState()).toMatchObject({ morning: false });
});

test('permissão revogada aparece no estado e impede agendar', async () => {
  await service.setMeasurementReminder('evening', true);
  mockNative.getPermissionsAsync.mockResolvedValue({ granted: false });
  mockNative.requestPermissionsAsync.mockResolvedValue({ granted: false });
  expect(await service.getReminderState()).toEqual({ morning: false, evening: true, permission: false });
  await expect(service.setMeasurementReminder('morning', true)).rejects.toThrow('Ative as notificações');
  expect(scheduled.has('reading-morning')).toBe(false);
});

test('falhas do sistema chegam em português', async () => {
  mockNative.scheduleNotificationAsync.mockRejectedValue(new Error('denied'));
  mockNative.cancelScheduledNotificationAsync.mockRejectedValue(new Error('denied'));
  await expect(service.setMeasurementReminder('evening', true)).rejects.toThrow('Não foi possível agendar');
  await expect(service.cancelMedicationReminder(1)).rejects.toThrow('Não foi possível cancelar');
});

test('lembretes de remédio: identificador fixo, desligar cancela e restaurar corrige as diferenças', async () => {
  const reminder = { id: 3, name: 'Losartana', hour: 21, minute: 30, enabled: true };
  await service.scheduleMedicationReminder(reminder);
  expect(scheduled.get('medication-3')).toMatchObject({ content: { title: 'Hora do remédio' }, trigger: { hour: 21, minute: 30 } });
  await service.scheduleMedicationReminder({ ...reminder, enabled: false });
  expect(scheduled.size).toBe(0);

  scheduled.set('medication-9', { identifier: 'medication-9' });
  scheduled.set('reading-morning', { identifier: 'reading-morning' });
  await service.restoreMedicationReminders([reminder, { ...reminder, id: 4, enabled: false }]);
  expect([...scheduled.keys()].sort()).toEqual(['medication-3', 'reading-morning']);
});

test('reabrir o app refaz os avisos, menos o que ainda pode estar atrasado', async () => {
  const reminder = { id: 3, name: 'Losartana', hour: 23, minute: 30, enabled: true };
  await service.scheduleMedicationReminder(reminder);
  await service.setMeasurementReminder('morning', true);
  mockNative.scheduleNotificationAsync.mockClear();
  await service.restoreMedicationReminders([reminder], new Date(2026, 0, 2, 0, 10));
  expect(mockNative.scheduleNotificationAsync.mock.calls.map(([item]) => item.identifier)).toEqual(['reading-morning']);
  mockNative.scheduleNotificationAsync.mockClear();
  await service.restoreMedicationReminders([reminder], new Date(2026, 0, 2, 8, 20));
  expect(mockNative.scheduleNotificationAsync.mock.calls.map(([item]) => item.identifier)).toEqual(['medication-3']);
});

test('na web nada lança e nada é prometido', async () => {
  Platform.OS = 'web';
  await service.configureNotifications();
  await service.setMeasurementReminder('morning', true);
  await service.scheduleMedicationReminder({ id: 1, name: 'X', hour: 8, minute: 0, enabled: true });
  await service.cancelMedicationReminder(1);
  expect(await service.requestPermissions()).toBe(false);
  expect(await service.getReminderState()).toEqual({ morning: false, evening: false, permission: false });
  expect(mockNative.scheduleNotificationAsync).not.toHaveBeenCalled();
});
