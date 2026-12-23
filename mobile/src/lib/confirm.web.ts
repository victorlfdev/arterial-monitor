import type { ChooseOptions, ConfirmOptions } from './confirm';

/** O Alert do react-native-web não faz nada; aqui vale a caixa do próprio navegador. */
export async function confirm({ title, message }: ConfirmOptions): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}`);
}

/** O navegador só tem OK e Cancelar: oferece uma resposta por vez. */
export async function choose<T>({ title, message, options }: ChooseOptions<T>): Promise<T | null> {
  return options.find(({ label }) => window.confirm(`${title}\n\n${message}\n\n${label}?`))?.value ?? null;
}
