import type { ConfirmOptions } from './confirm';

/** Alert.alert não existe no react-native-web: usa a caixa do próprio navegador. */
export async function confirm({ title, message }: ConfirmOptions): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}`);
}
