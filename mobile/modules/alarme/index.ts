import { requireOptionalNativeModule, type NativeModule } from 'expo';

export interface AlarmEntry {
  /** key do lembrete, ou 'measure-morning' / 'measure-evening'. */
  id: string;
  kind: 'medication' | 'measurement';
  /** Nome do remédio. */
  title: string;
  /** Dose. */
  detail: string | null;
  hour: number;
  minute: number;
  /** Bit 0 = domingo … bit 6 = sábado. Com ciclo, é ignorado. */
  weekdays: number;
  /** A cada quantos dias (2 a 90), a contar de `cycleStart`. Os dois nulos ou os dois preenchidos. */
  everyDays: number | null;
  /** Primeiro dia do ciclo (yyyy-MM-dd). */
  cycleStart: string | null;
  /** Último dia, inclusive (yyyy-MM-dd). */
  endsOn: string | null;
  mode: 'alarm' | 'notification';
  /** Dias já marcados (yyyy-MM-dd): não toca nem insiste. */
  doneDays: string[];
  /** Link aberto ao tocar. */
  openUrl: string;
}

export interface AlarmPlan {
  owner: string;
  entries: AlarmEntry[];
  hideNames: boolean;
  snoozeMinutes: number;
  /** O alarme fala o que está tocando. */
  voice: boolean;
}

export interface AlarmAction {
  seq: number;
  owner: string;
  id: string;
  /** Data de calendário do horário previsto, mesmo se marcado depois da meia-noite. */
  day: string;
  action: 'taken';
  /** Instante UTC em ISO. */
  at: string;
}

export interface AlarmStatus {
  exact: boolean;
  fullScreen: boolean;
  notifications: boolean;
  batteryFree: boolean;
}

export type AlarmEvents = {
  /** Há ação nova na fila. */
  onAction: () => void;
};

export declare class AlarmModule extends NativeModule<AlarmEvents> {
  /** Substitui tudo. Pode ser chamado a cada sync: não perde nem repete um alarme de agora. */
  setPlan(plan: AlarmPlan): Promise<void>;
  /** Antes de trocar de conta. A fila de ações continua, cada uma com o seu `owner`. */
  clearPlan(): Promise<void>;
  /** Fila durável, de todas as contas: confira o `owner` antes de aplicar. */
  getActions(): Promise<AlarmAction[]>;
  /** Apaga da fila todas as ações até `upToSeq`, inclusive. */
  ackActions(upToSeq: number): Promise<void>;
  /** Avisa de novo daqui a `snoozeMinutes` os remédios (keys) deste dia (yyyy-MM-dd) ainda sem marcação. */
  remindAgain(ids: string[], day: string): Promise<void>;
  getStatus(): Promise<AlarmStatus>;
  openFullScreenSettings(): Promise<void>;
  openExactAlarmSettings(): Promise<void>;
  requestBatteryExemption(): Promise<void>;
  /** Alarme de verdade daqui a alguns segundos (1 a 600). Não gera ação. */
  ringTest(seconds: number): Promise<void>;
  /** O aparelho tem voz em português que funciona sem internet? Se tiver, grava as falas que faltam. */
  checkVoice(): Promise<boolean>;
  openVoiceSettings(): Promise<void>;
  /** Esconde a tela do app na lista de recentes. Só no Android 13 ou mais novo; vale até o app fechar. */
  setRecentsHidden(hidden: boolean): Promise<void>;
}

/** null onde o módulo não existe: iOS, web, Expo Go e testes. */
export default requireOptionalNativeModule<AlarmModule>('Alarme');
