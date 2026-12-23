import { Alert } from 'react-native';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
}

/** Pergunta antes de uma ação. Dispensar a caixa é o mesmo que cancelar. */
export function confirm({ title, message, confirmLabel, destructive = false }: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export interface ChooseOptions<T> {
  title: string;
  message: string;
  /** Até duas: o Android mostra no máximo três botões, contando Cancelar. */
  options: { label: string; value: T }[];
}

/** Pergunta com mais de uma resposta. Cancelar ou dispensar devolve null. */
export function choose<T>({ title, message, options }: ChooseOptions<T>): Promise<T | null> {
  return new Promise(resolve => {
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(null) },
      ...options.map(({ label, value }) => ({ text: label, onPress: () => resolve(value) })),
    ], { cancelable: true, onDismiss: () => resolve(null) });
  });
}
