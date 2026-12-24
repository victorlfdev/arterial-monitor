import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import { toUserError, UserError } from '../lib/errors';
import { alarm } from './alarm-module';

/**
 * Bloqueio opcional do app, só neste aparelho, com a digital, o rosto ou a senha do próprio aparelho.
 * Esconde a tela; não criptografa os dados. O alarme e as notificações não passam por aqui.
 */

const KEY = '@pressaoviva_bloqueio';
/** Trocar de app por pouco tempo não pede para desbloquear de novo. */
const GRACE_MS = 60_000;

interface AppLockState {
  /** null = ainda não lido */
  enabled: boolean | null;
  locked: boolean;
  /** Em segundo plano: a tela já fica escondida, para nada aparecer antes do bloqueio na volta. */
  covered: boolean;
  /** Já foi liberado desde que o app abriu. Antes disso, nem se monta o conteúdo. */
  opened: boolean;
}

export const useAppLock = create<AppLockState>(() => ({ enabled: null, locked: false, covered: false, opened: false }));

// Com o bloqueio ligado, a lista de aplicativos recentes também não pode mostrar a última tela.
useAppLock.subscribe(({ enabled }, before) => {
  if (enabled !== null && enabled !== before.enabled) alarm?.setRecentsHidden(enabled).catch(() => {});
});

let leftAt: number | null = null;
let asking: Promise<UnlockResult> | null = null;

/** null na web e em ambientes sem o módulo nativo. */
async function load() {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-local-authentication');
  } catch {
    return null;
  }
}

/** O aparelho tem como confirmar quem é a pessoa? */
async function hasScreenLock(): Promise<boolean> {
  const auth = await load();
  return !!auth && await auth.getEnrolledLevelAsync() !== auth.SecurityLevel.NONE;
}

/**
 * 'impossible': o aparelho não tem mais bloqueio de tela, e não há como desbloquear.
 * `message` null = a pessoa cancelou.
 */
export type UnlockResult = { status: 'ok' } | { status: 'impossible' } | { status: 'refused'; message: string | null };

const REFUSED = 'Não foi possível desbloquear. Tente de novo.';

async function authenticate(promptMessage: string): Promise<UnlockResult> {
  try {
    const auth = await load();
    if (!auth || !await hasScreenLock()) return { status: 'impossible' };
    const result = await auth.authenticateAsync({ promptMessage, cancelLabel: 'Cancelar', fallbackLabel: 'Usar a senha do aparelho' });
    if (result.success) return { status: 'ok' };
    if (['user_cancel', 'app_cancel', 'system_cancel'].includes(result.error)) return { status: 'refused', message: null };
    // O aparelho diz ter bloqueio, mas não tem o que pedir.
    if (['not_enrolled', 'passcode_not_set', 'no_hardware'].includes(result.error)) return { status: 'impossible' };
    if (result.error === 'lockout') return { status: 'refused', message: 'Foram muitas tentativas. Espere um pouco e tente de novo.' };
    return { status: 'refused', message: REFUSED };
  } catch {
    return { status: 'refused', message: REFUSED };
  }
}

/** Um pedido por vez: dois ao mesmo tempo se cancelariam. */
function ask(promptMessage: string): Promise<UnlockResult> {
  asking ??= authenticate(promptMessage).finally(() => { asking = null; });
  return asking;
}

function open(change: Partial<AppLockState> = {}): void {
  // A tela de senha do sistema põe o app em segundo plano: esse tempo não conta.
  leftAt = null;
  useAppLock.setState({ locked: false, covered: false, opened: true, ...change });
}

/** Chamar ao abrir o app, antes de mostrar qualquer dado. */
export async function loadAppLock(): Promise<void> {
  if (useAppLock.getState().enabled !== null) return;
  // Se não der para saber, bloqueia: quem não tem bloqueio de tela é liberado do mesmo jeito.
  const enabled = Platform.OS !== 'web' && await AsyncStorage.getItem(KEY).then(value => value !== null, () => true);
  if (enabled) useAppLock.setState({ enabled: true, locked: true });
  else open({ enabled: false });
}

/** Esconde ao sair do app e bloqueia na volta, se passou do tempo. */
export function watchAppLock(): () => void {
  const subscription = AppState.addEventListener('change', status => {
    const { enabled, locked, covered } = useAppLock.getState();
    if (!enabled || locked) return;
    if (status === 'active') {
      if (!covered) return;
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      // Relógio atrasado no meio do caminho também bloqueia.
      if (away > GRACE_MS || away < 0) useAppLock.setState({ locked: true });
      else useAppLock.setState({ covered: false });
      return;
    }
    if (status === 'background') leftAt ??= Date.now();
    useAppLock.setState({ covered: true });
  });
  return () => subscription.remove();
}

export async function unlockApp(): Promise<UnlockResult> {
  const result = await ask('Desbloqueie para abrir o PressãoViva');
  if (result.status === 'ok') open();
  return result;
}

/** Liga só depois de a pessoa provar que consegue desbloquear. false = ela cancelou. */
export async function enableAppLock(): Promise<boolean> {
  const result = await ask('Confirme para bloquear o PressãoViva');
  if (result.status === 'impossible') {
    throw new UserError('Este aparelho não tem bloqueio de tela. Crie uma senha ou cadastre a digital nos ajustes do aparelho e tente de novo.');
  }
  if (result.status === 'refused') {
    if (result.message) throw new UserError(result.message);
    return false;
  }
  await write(() => AsyncStorage.setItem(KEY, '1'));
  open({ enabled: true });
  return true;
}

/** Também pede para desbloquear. false = a pessoa cancelou. */
export async function disableAppLock(): Promise<boolean> {
  const result = await ask('Confirme para desligar o bloqueio');
  if (result.status === 'refused') {
    if (result.message) throw new UserError(result.message);
    return false;
  }
  await write(() => AsyncStorage.removeItem(KEY));
  open({ enabled: false });
  return true;
}

/** O aparelho ficou sem bloqueio de tela: abre e desliga, para a pessoa não ficar trancada para fora. */
export async function releaseAppLock(): Promise<void> {
  // Se não gravar, a mesma explicação aparece na próxima abertura.
  await AsyncStorage.removeItem(KEY).catch(() => {});
  open({ enabled: false });
}

async function write(task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (error) {
    throw toUserError(error, 'Não foi possível salvar. Tente de novo.');
  }
}
