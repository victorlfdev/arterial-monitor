import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** O mínimo entre duas execuções; o sistema decide a hora e pode demorar mais. O Android usa um só intervalo para todas as tarefas. */
export const INTERVAL_MINUTES = 30;

/** Só onde os módulos existem: importá-los sem isso derrubaria a web e o Expo Go. */
function loadTasks() {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoTaskManager') || !requireOptionalNativeModule('ExpoBackgroundTask')) return null;
  /* eslint-disable @typescript-eslint/no-require-imports -- a tarefa precisa ser definida ao carregar o arquivo dela, sem espera */
  return {
    manager: require('expo-task-manager') as typeof import('expo-task-manager'),
    background: require('expo-background-task') as typeof import('expo-background-task'),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/** null na web e em builds sem os módulos. */
export const tasks = loadTasks();
