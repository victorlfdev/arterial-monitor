import { Platform } from 'react-native';
import alarme from '../../modules/alarme';

/** Só este arquivo conhece o módulo nativo; os testes trocam ele. null no iOS, na web e em builds sem o módulo. */
export const alarm = Platform.OS === 'android' ? alarme : null;

export type { AlarmAction, AlarmEntry, AlarmPlan, AlarmStatus } from '../../modules/alarme';
