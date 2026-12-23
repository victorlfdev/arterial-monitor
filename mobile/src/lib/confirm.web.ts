import type { ConfirmOptions } from './confirm';

/** Alert.alert não faz nada no react-native-web. */
export async function confirm({ title, message }: ConfirmOptions): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}`);
}
