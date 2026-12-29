import { INTERVAL_MINUTES, tasks } from './background-tasks';
import { usingData } from './data-gate';
import { updateAlerts } from './notifications';
import { fullSync } from './sync';

const TASK = 'pressaoviva-sincronizar';

// O sistema abre o app em segundo plano, sem telas: a tarefa precisa existir assim que o código carrega.
// No Android, além de rodar de tempos em tempos, o módulo de alarme a chama logo depois de um "Tomei" (EnviarWorker).
const Result = tasks?.background.BackgroundTaskResult;
tasks?.manager.defineTask(TASK, async () => {
  return await syncWithoutScreen().catch(() => false) ? Result?.Success : Result?.Failed;
});

/** Grava as doses marcadas no alarme, sincroniza e refaz os avisos com o que chegou. false = vale tentar de novo. */
export function syncWithoutScreen(): Promise<boolean> {
  // Recusado durante uma troca de conta, que sincroniza quando termina.
  return usingData(async () => {
    await updateAlerts();
    const { status } = await fullSync();
    if (status === 'ok') await updateAlerts();
    // Sem conta ou com a sessão vencida, insistir não resolve.
    return status !== 'offline' && status !== 'error';
  });
}

/** Liga o envio com o app fechado para quem tem conta, e desliga para quem não tem. Uma falha aqui não atrapalha o uso. */
export async function keepSyncing(enabled: boolean): Promise<void> {
  if (!tasks) return;
  try {
    if (enabled) await tasks.background.registerTaskAsync(TASK, { minimumInterval: INTERVAL_MINUTES });
    else if (await tasks.manager.isTaskRegisteredAsync(TASK)) await tasks.background.unregisterTaskAsync(TASK);
  } catch (error) {
    console.warn('Envio em segundo plano não configurado:', error);
  }
}
