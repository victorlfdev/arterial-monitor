import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';

/** Só Android por enquanto: o iOS exigiria outro cliente OAuth, e sem ele o módulo fecha o app. */
export function isGoogleSignInSupported(): boolean {
  return Platform.OS === 'android' && !!process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
}

async function load() {
  if (!isGoogleSignInSupported()) return null;
  try {
    const google = await import('@react-native-google-signin/google-signin');
    google.GoogleSignin.configure({ webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID });
    return google;
  } catch {
    return null; // Expo Go ou build sem o módulo nativo.
  }
}

/** CommonStatusCodes do Google Play Services, que o módulo repassa como texto. */
const NETWORK_ERROR = '7';
const DEVELOPER_ERROR = '10';

const MISCONFIGURED = 'O login com Google não está configurado para este aplicativo. Avise quem instalou o app (DEVELOPER_ERROR).';

/** Abre a escolha de conta do Google. null se a pessoa cancelar. */
export async function requestGoogleLogin(): Promise<{ idToken: string; email: string } | null> {
  const google = await load();
  if (!google) throw new UserError('O login com Google não está disponível nesta versão do app.');
  const { GoogleSignin, isErrorWithCode, statusCodes } = google;
  let result;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    result = await GoogleSignin.signIn();
  } catch (error) {
    const code = isErrorWithCode(error) ? error.code : null;
    if (code === statusCodes.SIGN_IN_CANCELLED) return null;
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new UserError('Para entrar, este aparelho precisa do Google Play Services instalado e atualizado.');
    }
    if (code === statusCodes.IN_PROGRESS) throw new UserError('O login do Google já está aberto. Termine por lá ou tente de novo.');
    if (code === DEVELOPER_ERROR) throw new UserError(MISCONFIGURED, { cause: error });
    if (code === NETWORK_ERROR) throw new UserError('Sem internet para falar com o Google. Confira a conexão e tente de novo.');
    throw toUserError(error, 'O Google não conseguiu fazer o login agora. Tente de novo.');
  }
  if (result.type !== 'success') return null;
  const { idToken, user } = result.data;
  // Sem ID token, o cliente do tipo Web não foi reconhecido.
  if (!idToken) throw new UserError(MISCONFIGURED);
  return { idToken, email: user.email };
}

/** Sem isto, o próximo login usaria a mesma conta do Google sem perguntar. Nunca falha. */
export async function signOutOfGoogle(): Promise<void> {
  try {
    await (await load())?.GoogleSignin.signOut();
  } catch {
    // Já estava fora, ou sem Play Services.
  }
}
