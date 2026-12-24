import type { DeviceSession } from '../types';
import { endSession, getSessions } from './api';
import { withServer } from './connection';

/** Aparelhos com a conta aberta: este primeiro, depois os usados mais recentemente. */
export function listDevices(): Promise<DeviceSession[]> {
  return withServer('Não foi possível ver os aparelhos. Tente de novo.', async connection => {
    const used = (device: DeviceSession) => device.lastUsedAt ?? device.createdAt;
    return (await getSessions(connection)).sort((a, b) => Number(b.current) - Number(a.current) || (used(a) < used(b) ? 1 : -1));
  });
}

/** Encerra a sessão de outro aparelho. Para este, use signOut do store. */
export function endDevice(id: string): Promise<void> {
  return withServer('Não foi possível encerrar a sessão. Tente de novo.', connection => endSession(connection, id));
}
