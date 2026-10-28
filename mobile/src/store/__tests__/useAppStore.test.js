'use strict';

jest.mock('@/services/sync', () => ({
  fullSync: jest.fn(() => Promise.resolve({ up: { success: true }, down: { success: true, timestamp: '2026-10-28T12:00:00Z' } })),
}));

// Mock services before importing the store
jest.mock('@/services/api', () => ({
  checkHealth: jest.fn(() => Promise.resolve(true)),
  getReadings: jest.fn(() => Promise.resolve({ success: true, data: [] })),
  createReading: jest.fn(() => Promise.resolve({ success: true, data: { id: 1 } })),
  updateReading: jest.fn(() => Promise.resolve({ success: true, data: { id: 1 } })),
  deleteReading: jest.fn(() => Promise.resolve({ success: true })),
  getReadingsStats: jest.fn(() => Promise.resolve({ success: true, data: {} })),
  getMedications: jest.fn(() => Promise.resolve({ success: true, data: [] })),
}));

jest.mock('@/services/localDB', () => ({
  getAllReadings: jest.fn(() => Promise.resolve([])),
  deleteLocalReading: jest.fn(() => Promise.resolve()),
  deleteLocalReadingByServerId: jest.fn(() => Promise.resolve()),
  saveReading: jest.fn(() => Promise.resolve(1)),
  markSynced: jest.fn(() => Promise.resolve()),
  getUnsyncedReadings: jest.fn(() => Promise.resolve([])),
}));

// Now import the store
const useAppStore = require('../useAppStore').default;
const localDB = require('@/services/localDB');

describe('useAppStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localDB.saveReading.mockResolvedValue(1);
    // Reset store to initial state
    useAppStore.setState({
      readings: [],
      medications: [],
      loading: false,
      syncing: false,
      isConnected: true,
      lastSync: null,
    });
  });

  describe('initial state', () => {
    it('has correct default values', () => {
      const state = useAppStore.getState();
      expect(state.readings).toEqual([]);
      expect(state.medications).toEqual([]);
      expect(state.loading).toBe(false);
      expect(state.syncing).toBe(false);
      expect(state.isConnected).toBe(true);
      expect(state.lastSync).toBeNull();
    });
  });

  describe('deleteReading', () => {
    it('removes reading by id', async () => {
      useAppStore.setState({
        readings: [
          { id: 1, systolic: 120, diastolic: 80 },
          { id: 2, systolic: 130, diastolic: 85 },
        ],
      });

      await useAppStore.getState().deleteReading(1);

      const state = useAppStore.getState();
      expect(state.readings).toHaveLength(1);
      expect(state.readings[0].id).toBe(2);
    });

    it('does nothing for non-existent id', async () => {
      useAppStore.setState({
        readings: [{ id: 1, systolic: 120, diastolic: 80 }],
      });

      await useAppStore.getState().deleteReading(999);

      const state = useAppStore.getState();
      expect(state.readings).toHaveLength(1);
    });
  });

  describe('addReading', () => {
    it('does not show a successful save when SQLite fails', async () => {
      localDB.saveReading.mockRejectedValueOnce(new Error('disk full'));
      await expect(useAppStore.getState().addReading({ systolic: 120, diastolic: 80 })).rejects.toThrow('disk full');
      expect(useAppStore.getState().readings).toEqual([]);
    });
    it('adds reading to state', async () => {
      await useAppStore.getState().addReading({ systolic: 120, diastolic: 80, heartRate: 70 });

      const state = useAppStore.getState();
      expect(state.readings).toHaveLength(1);
      expect(state.readings[0].systolic).toBe(120);
      expect(state.readings[0].diastolic).toBe(80);
    });
  });

  it('preserves readings when a local deletion fails', async () => {
    useAppStore.setState({ readings: [{ id: 1, systolic: 120, diastolic: 80 }] });
    localDB.deleteLocalReading.mockRejectedValueOnce(new Error('disk full'));
    await expect(useAppStore.getState().deleteReading(1)).rejects.toThrow();
    expect(useAppStore.getState().readings).toHaveLength(1);
  });

  it('loads local readings before waiting for the network and does not prune them', async () => {
    const { fullSync } = require('@/services/sync');
    let finish;
    fullSync.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    localDB.getAllReadings.mockResolvedValue([{ id: 1, server_id: null }, { id: 2, server_id: 1 }]);
    const pending = useAppStore.getState().fetchReadings();
    await Promise.resolve();
    expect(useAppStore.getState().readings).toHaveLength(2);
    expect(useAppStore.getState().loading).toBe(false);
    finish({ up: { success: false }, down: { success: false } });
    await pending;
    expect(useAppStore.getState().readings).toHaveLength(2);
    expect(useAppStore.getState().isConnected).toBe(false);
  });

  describe('setSyncing', () => {
    it('sets syncing state', () => {
      const state1 = useAppStore.getState();
      expect(state1.syncing).toBe(false);

      useAppStore.getState().setSyncing(true);
      const state2 = useAppStore.getState();
      expect(state2.syncing).toBe(true);

      useAppStore.getState().setSyncing(false);
      const state3 = useAppStore.getState();
      expect(state3.syncing).toBe(false);
    });
  });

  describe('setLastSync', () => {
    it('sets lastSync timestamp', () => {
      const now = new Date().toISOString();
      useAppStore.getState().setLastSync(now);

      const state = useAppStore.getState();
      expect(state.lastSync).toBe(now);
    });
  });
});
