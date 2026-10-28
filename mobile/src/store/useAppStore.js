import { create } from 'zustand';
import { getMedications } from '../services/api';
import { getAllReadings, saveReading, deleteLocalReading } from '../services/localDB';
import { fullSync } from '../services/sync';

let fetching = null;

const useAppStore = create((set) => ({
  readings: [],
  medications: [],
  loading: false,
  syncing: false,
  isConnected: false,
  lastSync: null,

  fetchReadings: () => {
    if (fetching) return fetching;
    fetching = (async () => {
      set({ loading: true });
      try {
        // Show durable data immediately; networking must not block offline use.
        set({ readings: await getAllReadings(), loading: false, syncing: true });
        const result = await fullSync();
        const success = result.up.success && result.down.success;
        set({
          isConnected: success,
          ...(success ? { lastSync: result.down.timestamp } : {}),
          readings: await getAllReadings(),
        });
      } catch (error) {
        console.error('Error fetching readings:', error);
        set({ isConnected: false });
      } finally {
        set({ loading: false, syncing: false });
      }
    })().finally(() => { fetching = null; });
    return fetching;
  },

  fetchMedications: async () => {
    try {
      const result = await getMedications();
      if (result.success) set({ medications: result.data });
    } catch (error) {
      console.error('Error fetching medications:', error);
    }
  },

  addReading: async (reading) => {
    const created_at = reading.created_at || new Date().toISOString();
    const localId = await saveReading({ ...reading, created_at });
    set(state => ({
      readings: [{ ...reading, id: localId, server_id: null, created_at, synced_at: null }, ...state.readings],
    }));
    return localId;
  },

  updateReading: async (id, updates) => {
    await saveReading({ id, ...updates });
    set(state => ({
      readings: state.readings.map(reading => reading.id === id ? { ...reading, ...updates, synced_at: null } : reading),
    }));
  },

  deleteReading: async (id) => {
    await deleteLocalReading(id);
    set(state => ({ readings: state.readings.filter(reading => reading.id !== id) }));
  },

  setSyncing: (syncing) => set({ syncing }),
  setLastSync: (lastSync) => set({ lastSync }),
}));

export default useAppStore;
