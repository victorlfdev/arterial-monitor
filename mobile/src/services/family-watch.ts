import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserError, toUserError } from '../lib/errors';
import { overdueDoses, recentNotices } from '../lib/family-watch';
import { getFamily, getFamilySummary } from './api';
import { INTERVAL_MINUTES, tasks } from './background-tasks';
import { requireSession } from './connection';
import { getFileAccount } from './localDB';
import { getAlertSettings, notifyNow, requirePermission } from './notifications';
import { readSession } from './session';

const TASK = 'pressaoviva-familia';
const STORAGE_KEY = '@pressaoviva_acompanhar';

/** Existe só enquanto a pessoa quer os avisos neste aparelho. */
interface Watch {
  /** Conta que ligou: outra que entre aqui não recebe os avisos dela */
  owner: string;
  /** Doses já avisadas */
  notified: string[];
}

// O sistema abre o app em segundo plano, sem telas: a tarefa precisa existir assim que o código carrega.
const Result = tasks?.background.BackgroundTaskResult;
tasks?.manager.defineTask(TASK, async () => {
  try {
    await checkFamily();
    return Result?.Success;
  } catch {
    return Result?.Failed; // Sem rede, por exemplo: tenta na próxima vez.
  }
});

async function readWatch(): Promise<Watch | null> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  try {
    const watch = saved ? JSON.parse(saved) as Watch : null;
    return watch && typeof watch.owner === 'string' && Array.isArray(watch.notified) ? watch : null;
  } catch {
    return null;
  }
}

/** false na web e em builds sem os módulos. */
export function isFamilyWatchSupported(): boolean {
  return tasks !== null;
}

/** "Avisar neste aparelho" está ligado para a conta em uso? */
export async function isFamilyWatchOn(): Promise<boolean> {
  const watch = await readWatch();
  return !!watch && watch.owner === (await getFileAccount())?.id;
}

/** Liga ou desliga os avisos de doses sem marcação de quem a pessoa acompanha. Pede permissão ao ligar. */
export async function setFamilyWatch(enabled: boolean): Promise<void> {
  try {
    if (!enabled) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      if (tasks && await tasks.manager.isTaskRegisteredAsync(TASK)) await tasks.background.unregisterTaskAsync(TASK);
      return;
    }
    if (!tasks || await tasks.background.getStatusAsync() !== tasks.background.BackgroundTaskStatus.Available) {
      throw new UserError('Este aparelho não deixa o app conferir as doses em segundo plano.');
    }
    const { account } = await requireSession();
    await requirePermission();
    await tasks.background.registerTaskAsync(TASK, { minimumInterval: INTERVAL_MINUTES });
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ owner: account.id, notified: [] } satisfies Watch));
  } catch (error) {
    throw toUserError(error, 'Não foi possível mudar os avisos da família. Tente de novo.');
  }
}

/** Busca os resumos e avisa, uma única vez por dose, o que passou da hora sem marcação. */
export async function checkFamily(now = new Date()): Promise<void> {
  const watch = await readWatch();
  /** Confere de novo antes de cada aviso: a pessoa pode ter saído da conta ou desligado no meio. */
  const isCurrent = async () => !!watch && (await getFileAccount())?.id === watch.owner && (await readWatch())?.owner === watch.owner;
  const session = await readSession();
  if (!watch || session?.account.id !== watch.owner || !await isCurrent()) return;
  const connection = { url: session.url, token: session.token };
  const { hideNames } = await getAlertSettings();
  const { following } = await getFamily(connection);
  const notified = new Set(recentNotices(watch.notified, now));
  let failure: unknown = null;
  for (const { id, status } of following) {
    if (status !== 'accepted') continue;
    try {
      const summary = await getFamilySummary(connection, id);
      for (const dose of overdueDoses(id, summary, { now, notified, hideNames })) {
        if (!await isCurrent()) return;
        await notifyNow('Dose sem marcação', dose.message);
        notified.add(dose.id);
        if (!await isCurrent()) return; // Desligado durante o aviso: gravar religaria.
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ owner: watch.owner, notified: [...notified] } satisfies Watch));
      }
    } catch (error) {
      failure ??= error; // Uma pessoa com problema não pode calar os avisos das outras.
    }
  }
  if (failure) throw failure;
}
