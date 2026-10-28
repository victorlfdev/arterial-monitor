import { getUnsyncedReadings, syncToLocal, markSynced, getPendingDeletions, completeDeletion } from './localDB';
import { getReadings, createReading, updateReading, deleteReading } from './api';
import AsyncStorage from '@react-native-async-storage/async-storage';

const LAST_SYNC_KEY = '@pressao_arterial_last_sync';
let runningSync = null;

function requireSuccess(result) {
  if (!result?.success) throw new Error(result?.error || 'Não foi possível sincronizar com o servidor.');
  return result;
}

export async function syncUp() {
  let count = 0;
  try {
    for (const reading of await getUnsyncedReadings()) {
      const { id, server_id, synced_at, deleted_at, ...data } = reading;
      let result = requireSuccess(server_id
        ? await updateReading(server_id, data)
        : await createReading(data));
      if (!result.data?.id) throw new Error('Resposta de sincronização inválida.');
      // A retried creation can return the earlier payload after a lost response.
      if (!server_id && result.data.systolic !== undefined &&
          ['systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name', 'symptoms', 'notes', 'arm']
            .some(key => (result.data[key] ?? null) !== (data[key] ?? null))) {
        result = requireSuccess(await updateReading(result.data.id, data));
      }
      await markSynced(id, result.data.id, reading.updated_at);
      count++;
    }
    for (const reading of await getPendingDeletions()) {
      let serverId = reading.server_id;
      // Recover a possible upload whose acknowledgement was lost before deletion.
      if (!serverId && reading.client_id) {
        const { id, server_id, synced_at, deleted_at, ...data } = reading;
        const result = requireSuccess(await createReading(data));
        serverId = result.data.id;
      }
      if (serverId) {
        try {
          requireSuccess(await deleteReading(serverId));
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      await completeDeletion(reading.id);
    }
    return { success: true, count };
  } catch (error) {
    return { success: false, count, error };
  }
}

export async function syncDown() {
  let count = 0;
  try {
    const pageSize = 500;
    let cursor = 0;
    // Fetch every page, including older edited measurements. A limited response
    // must never be interpreted as evidence that local measurements were deleted.
    while (true) {
      const result = requireSuccess(await getReadings(undefined, pageSize, { after_id: cursor }));
      if (!Array.isArray(result.data)) throw new Error('Lista de medições inválida.');
      await syncToLocal(result.data);
      count += result.data.length;
      if (result.data.length < pageSize) break;
      const nextCursor = result.data[result.data.length - 1].id;
      if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor) throw new Error('Cursor de sincronização inválido.');
      cursor = nextCursor;
    }
    const timestamp = new Date().toISOString();
    await AsyncStorage.setItem(LAST_SYNC_KEY, timestamp);
    return { success: true, count, timestamp };
  } catch (error) {
    return { success: false, count, error };
  }
}

export function fullSync() {
  if (!runningSync) {
    runningSync = (async () => {
      const up = await syncUp();
      const down = up.success ? await syncDown() : { success: false, count: 0, error: up.error };
      return { up, down };
    })().finally(() => { runningSync = null; });
  }
  return runningSync;
}
