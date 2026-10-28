'use strict';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
  removeItem: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../constants/server', () => ({
  getServerUrl: jest.fn(() => Promise.resolve('http://localhost:3001')),
  setServerUrl: jest.fn(() => Promise.resolve('http://localhost:3001')),
  resetServerUrl: jest.fn(() => Promise.resolve('http://localhost:3001')),
  DEFAULT_SERVER_URL: 'http://localhost:3001',
}));

jest.mock('../localDB', () => ({
  getUnsyncedReadings: jest.fn(),
  getUnsyncedMedications: jest.fn(),
  getAllReadings: jest.fn(),
  markSynced: jest.fn(),
  saveReading: jest.fn(),
  deleteLocalReadingByServerId: jest.fn(),
  syncToLocal: jest.fn(),
  getPendingDeletions: jest.fn(() => Promise.resolve([])),
  completeDeletion: jest.fn(),
}));

jest.mock('../api', () => ({
  createReading: jest.fn(),
  createMedication: jest.fn(),
  getReadings: jest.fn(),
  getMedications: jest.fn(),
  updateReading: jest.fn(),
  deleteReading: jest.fn(),
}));

const localDB = require('../localDB');
const api = require('../api');
const { syncUp, syncDown, fullSync } = require('../sync');

describe('sync.js', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    localDB.getUnsyncedReadings.mockResolvedValue([]);
    localDB.getPendingDeletions.mockResolvedValue([]);
    api.getReadings.mockResolvedValue({ success: true, data: [] });
  });

  it('updates existing readings using server IDs instead of creating duplicates', async () => {
    localDB.getUnsyncedReadings.mockResolvedValue([{ id: 2, server_id: 900, systolic: 125, diastolic: 80, updated_at: 'version' }]);
    api.updateReading.mockResolvedValue({ success: true, data: { id: 900 } });
    expect((await syncUp()).success).toBe(true);
    expect(api.updateReading).toHaveBeenCalledWith(900, expect.objectContaining({ systolic: 125 }));
    expect(api.createReading).not.toHaveBeenCalled();
    expect(localDB.markSynced).toHaveBeenCalledWith(2, 900, 'version');
  });

  it('does not report rejected uploads as successful', async () => {
    localDB.getUnsyncedReadings.mockResolvedValue([{ id: 1 }]);
    api.createReading.mockResolvedValue({ success: false, error: 'invalid' });
    expect(await syncUp()).toMatchObject({ success: false, count: 0 });
    expect(localDB.markSynced).not.toHaveBeenCalled();
  });

  it('downloads all pages and never treats a failed page as an empty success', async () => {
    api.getReadings.mockResolvedValueOnce({ success: true, data: Array.from({ length: 500 }, (_, id) => ({ id })) });
    api.getReadings.mockResolvedValueOnce({ success: true, data: [{ id: 501 }] });
    expect(await syncDown()).toMatchObject({ success: true, count: 501 });
    expect(api.getReadings).toHaveBeenNthCalledWith(2, undefined, 500, { after_id: 499 });
    api.getReadings.mockResolvedValueOnce({ success: false, error: 'failed' });
    expect((await syncDown()).success).toBe(false);
  });

  it('keeps failed deletions pending and accepts an already deleted server record', async () => {
    localDB.getPendingDeletions.mockResolvedValue([{ id: 1, server_id: 300 }]);
    api.deleteReading.mockRejectedValueOnce(new Error('offline'));
    expect((await syncUp()).success).toBe(false);
    expect(localDB.completeDeletion).not.toHaveBeenCalled();
    api.deleteReading.mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }));
    expect((await syncUp()).success).toBe(true);
    expect(localDB.completeDeletion).toHaveBeenCalledWith(1);
  });

  it('serializes simultaneous full sync requests', async () => {
    await Promise.all([fullSync(), fullSync(), fullSync()]);
    expect(localDB.getUnsyncedReadings).toHaveBeenCalledTimes(1);
    expect(api.getReadings).toHaveBeenCalledTimes(1);
  });

  describe('syncUp', () => {
    it('uploads unsynced readings to server', async () => {
      const unsyncedReadings = [
        { id: 1, systolic: 120, diastolic: 80 },
        { id: 2, systolic: 130, diastolic: 85 },
      ];

      localDB.getUnsyncedReadings.mockResolvedValue(unsyncedReadings);
      api.createReading.mockResolvedValue({ success: true, data: { id: 101 } });
      localDB.markSynced.mockResolvedValue(undefined);

      const result = await syncUp();

      expect(localDB.getUnsyncedReadings).toHaveBeenCalled();
      expect(api.createReading).toHaveBeenCalledWith(
        expect.objectContaining({ systolic: 120, diastolic: 80 })
      );
      expect(api.createReading).toHaveBeenCalledWith(
        expect.objectContaining({ systolic: 130, diastolic: 85 })
      );
      expect(localDB.markSynced).toHaveBeenCalledWith(1, 101, undefined);
      expect(result.success).toBe(true);
      expect(result.count).toBe(2);
    });

    it('returns error when upload fails', async () => {
      localDB.getUnsyncedReadings.mockResolvedValue([{ id: 1, systolic: 120 }]);
      api.createReading.mockRejectedValue(new Error('Network error'));

      const result = await syncUp();

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('syncDown', () => {
    it('downloads readings from server', async () => {
      api.getReadings.mockResolvedValue({
        success: true,
        data: [{ id: 101, systolic: 120, diastolic: 80 }],
      });
      localDB.syncToLocal.mockResolvedValue(undefined);

      const result = await syncDown();

      expect(api.getReadings).toHaveBeenCalled();
      expect(localDB.syncToLocal).toHaveBeenCalled();
      expect(result.success).toBe(true);
    });
  });

  describe('fullSync', () => {
    it('performs both syncUp and syncDown', async () => {
      localDB.getUnsyncedReadings.mockResolvedValue([]);
      api.getReadings.mockResolvedValue({ success: true, data: [] });
      localDB.syncToLocal.mockResolvedValue(undefined);

      const result = await fullSync();

      expect(result).toBeDefined();
    });
  });
});
