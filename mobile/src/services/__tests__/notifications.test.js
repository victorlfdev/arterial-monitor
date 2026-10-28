jest.mock('expo-notifications', () => ({
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(),
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  AndroidImportance: { DEFAULT: 3 },
}));
const native = require('expo-notifications');
const { requestPermissions, scheduleDailyAlarm, cancelAlarm } = require('../notifications');
beforeEach(() => jest.resetAllMocks());

test('uses a daily trigger at the requested local time', async () => {
  native.scheduleNotificationAsync.mockResolvedValue('reading-morning');
  expect(await scheduleDailyAlarm(8, 30, 'reading-morning')).toBe('reading-morning');
  expect(native.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    identifier: 'reading-morning', trigger: { type: 'daily', hour: 8, minute: 30, channelId: 'readings' },
  }));
});
test('requests notification permission and prepares the Android channel', async () => {
  native.requestPermissionsAsync.mockResolvedValue({ status: 'granted' });
  expect(await requestPermissions()).toBe(true);
  expect(native.setNotificationChannelAsync).toHaveBeenCalledWith('readings', expect.objectContaining({ name: 'Lembretes de medição' }));
});
test('does not hide a scheduling or cancellation failure from the caller', async () => {
  native.scheduleNotificationAsync.mockRejectedValue(new Error('denied'));
  await expect(scheduleDailyAlarm(20, 0, 'evening')).rejects.toThrow();
  native.cancelScheduledNotificationAsync.mockRejectedValue(new Error('denied'));
  await expect(cancelAlarm('evening')).rejects.toThrow();
});
test('rejects invalid reminder times before calling native APIs', async () => {
  await expect(scheduleDailyAlarm(24, 0, 'invalid')).rejects.toThrow();
  await expect(scheduleDailyAlarm(8, -1, 'invalid')).rejects.toThrow();
  expect(native.scheduleNotificationAsync).not.toHaveBeenCalled();
});
