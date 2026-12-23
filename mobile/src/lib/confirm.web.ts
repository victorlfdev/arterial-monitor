import type { ConfirmOptions } from './confirm';

/** O Alert do react-native-web não faz nada; aqui vale a caixa do próprio navegador. */
export async function confirm({ title, message }: ConfirmOptions): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}`);
}
