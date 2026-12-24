import { UserError } from '../lib/errors';
import type { Family, FamilyLink, FamilySummary } from '../types';
import * as api from './api';
import type { FamilyShares } from './api';
import { withServer } from './connection';

export type { FamilyShares } from './api';

/** Quem acompanha você, quem você acompanha e os convites. */
export function listFamily(): Promise<Family> {
  return withServer('Não foi possível ver a família. Tente de novo.', api.getFamily);
}

/** Convida alguém para acompanhar você. Repetir devolve o convite que já existe, sem mudar o que ele mostra. */
export function inviteToFollowMe(email: string, shares: FamilyShares): Promise<FamilyLink> {
  return withServer('Não foi possível convidar. Tente de novo.', async connection => {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new UserError('Digite um e-mail válido.');
    return api.inviteFamily(connection, address, shares);
  });
}

/** Muda o que a pessoa que acompanha você pode ver. */
export function changeShares(id: string, shares: Partial<FamilyShares>): Promise<FamilyLink> {
  return withServer('Não foi possível mudar o que é compartilhado. Tente de novo.', connection => api.updateFamily(connection, id, shares));
}

/** Aceita acompanhar quem convidou. */
export function acceptInvite(id: string): Promise<FamilyLink> {
  return withServer('Não foi possível aceitar o convite. Tente de novo.', connection => api.acceptFamily(connection, id));
}

/** Desfaz o vínculo ou recusa o convite. Vale para os dois lados. */
export function removeFamilyLink(id: string): Promise<void> {
  return withServer('Não foi possível remover. Tente de novo.', connection => api.removeFamily(connection, id));
}

/** As doses e a última medição de quem você acompanha, como o servidor as tem. */
export function getFamilySummary(id: string): Promise<FamilySummary> {
  return withServer('Não foi possível ver o resumo. Tente de novo.', connection => api.getFamilySummary(connection, id));
}
