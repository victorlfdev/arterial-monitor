/** Pessoa com conta no servidor. */
export interface Account {
  /** UUID dado pelo servidor; é a identidade. O e-mail pode mudar. */
  id: string;
  email: string;
  name: string | null;
}

export interface Reading {
  id: number;
  client_id: string;
  server_id: number | null;
  systolic: number;
  diastolic: number;
  heart_rate: number | null;
  /** null = não informado */
  medication_used: 0 | 1 | null;
  medication_name: string | null;
  /** Vários sintomas são unidos por ", " */
  symptoms: string | null;
  notes: string | null;
  arm: 'left' | 'right' | null;
  /** Hora da medição, em UTC ISO */
  created_at: string;
  updated_at: string;
  /** null = ainda não enviada (ou editada depois do último envio) */
  synced_at: string | null;
  sync_error: string | null;
}

export type ReadingInput = Partial<
  Pick<Reading, 'heart_rate' | 'medication_used' | 'medication_name' | 'symptoms' | 'notes' | 'arm' | 'created_at'>
> & { systolic: number; diastolic: number };

/** O esquema de um lembrete. Sincroniza à parte: versões antigas do app não o conhecem. */
export interface ReminderPlan {
  /** Texto livre, como "1 comprimido"; null = não informada */
  dose: string | null;
  /** bit 0 = domingo … bit 6 = sábado, como Date.getDay(); 127 = todos os dias */
  weekdays: number;
  /** yyyy-MM-dd em que o esquema atual começou a valer; null = desconhecido (lembrete antigo) */
  since: string | null;
  /** Último dia, inclusive */
  endsOn: string | null;
  /** true = alarme em tela cheia; false = notificação comum */
  alarm: boolean;
  /** Comprimidos que havia em stockAt; null = a pessoa não controla */
  stock: number | null;
  /** Instante UTC */
  stockAt: string | null;
  /** Comprimidos por dose */
  units: number;
  /** A cada quantos dias, de 2 a 90; null = segue os dias da semana. Com ciclo, `weekdays` é 127 e não conta. */
  everyDays: number | null;
  /** yyyy-MM-dd de um dia de dose, de onde o ciclo é contado; nada vale antes dele. null junto com everyDays */
  cycleStart: string | null;
}

export interface MedicationReminder {
  /** Só deste aparelho */
  id: number;
  /** Igual em todos os aparelhos */
  key: string;
  name: string;
  hour: number;
  minute: number;
  enabled: boolean;
  plan: ReminderPlan;
}

type ReminderFields = Pick<MedicationReminder, 'name' | 'hour' | 'minute' | 'enabled'>;

/**
 * Um lembrete novo, ou só os campos que mudam em um que já existe. No plano também: mande só o que
 * a pessoa mudou. `since` é calculado; ao informar `stock` sem `stockAt`, ele vale a partir de agora.
 */
export type ReminderInput =
  | (ReminderFields & { id?: undefined; plan?: Partial<ReminderPlan> })
  | (Partial<ReminderFields> & { id: number; plan?: Partial<ReminderPlan> });

/** Um remédio com todos os horários dele, gravado de uma vez só. */
export interface TreatmentInput {
  /** ids dos lembretes atuais; [] = novo */
  reminders: number[];
  name?: string;
  enabled?: boolean;
  /**
   * Todos os horários que devem existir ao fim. Com id, muda aquele; sem id, cria copiando o plano do
   * grupo; os que faltarem saem. Ausente = não mexe nos horários.
   */
  times?: { id?: number; hour: number; minute: number }[];
  /** Só o que mudou. `stock` é do tratamento inteiro. */
  plan?: Partial<ReminderPlan>;
  /** Duração a contar da primeira dose de cada horário a partir de agora. Exclui plan.endsOn. */
  days?: number;
}

export interface DoseToday extends MedicationReminder {
  /** Quando a dose de hoje foi marcada, ou null */
  takenAt: string | null;
  /** Quando a dose de hoje foi pulada, ou null */
  skippedAt: string | null;
  skipReason: string | null;
  /** Comprimidos que restam para o tratamento inteiro; null se a pessoa não controla. */
  left: number | null;
}

/** Uma dose de hoje ou de um dia que passou. */
export interface PastDose extends DoseToday {
  /** yyyy-MM-dd do horário da dose */
  day: string;
}

/** Remédio sem horário, tomado só quando precisa. Não toca nem entra em adesão. */
export interface AsNeeded {
  /** Igual em todos os aparelhos */
  key: string;
  name: string;
  dose: string | null;
  /** Intervalo mínimo entre tomadas que a pessoa informou, em horas */
  minHours: number | null;
}

/** Uma tomada de um remédio "se necessário", com o nome e a dose daquele momento. O remédio pode não existir mais. */
export interface Intake {
  key: string;
  medicationKey: string;
  name: string;
  dose: string | null;
  /** Instante UTC */
  takenAt: string;
}

/** Uma dose marcada como tomada ou pulada. O lembrete pode não existir mais. */
export interface DoseMark {
  reminderKey: string;
  /** yyyy-MM-dd do horário da dose, não de quando foi marcada */
  day: string;
  name: string;
  status: 'taken' | 'skipped';
  /** Instante UTC da marcação */
  at: string;
  /** Só nas puladas */
  reason: string | null;
}

export type Purpose = 'pressure' | 'medication' | 'appointment';

/** 'undisclosed': a pessoa escolheu "Prefiro não dizer". */
export type Sex = 'female' | 'male' | 'undisclosed';

export interface About {
  /** yyyy-MM-dd */
  birthDate: string | null;
  purpose: Purpose | null;
  /** null = não informado */
  pregnant: boolean | null;
  /** null = ainda não respondeu. Só decide se o app pergunta sobre gravidez. */
  sex: Sex | null;
}

export interface MeasurementWeek {
  id: number;
  /** yyyy-MM-dd no horário local */
  started_on: string;
  ended_on: string | null;
}

/** 'idle': ainda não sincronizou, ou não há conta. 'unauthorized': é preciso entrar de novo. */
export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'offline' | 'unauthorized' | 'error';

/** Uma sessão aberta na conta, em algum aparelho. */
export interface DeviceSession {
  id: string;
  deviceName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  /** É esta, deste aparelho */
  current: boolean;
}

/** Vínculo de acompanhamento. `email` e `name` são da outra pessoa. */
export interface FamilyLink {
  id: string;
  email: string;
  name: string | null;
  status: 'pending' | 'accepted';
  shareNames: boolean;
  shareReadings: boolean;
}

export interface Family {
  /** Quem acompanha você */
  sharing: FamilyLink[];
  /** Quem você acompanha, ou convites que você recebeu ('pending') */
  following: FamilyLink[];
}

export interface FamilyReminder {
  key: string;
  /** null = a pessoa não compartilha os nomes */
  name: string | null;
  hour: number;
  minute: number;
  weekdays: number;
  since: string | null;
  endsOn: string | null;
  /** Os dois nulos sem ciclo, ou se o servidor for antigo */
  everyDays: number | null;
  cycleStart: string | null;
}

export interface FamilySummary {
  person: { name: string | null; email: string };
  /** Quando o servidor recebeu os dados mais novos dela */
  updatedAt: string | null;
  /** Só os ligados */
  reminders: FamilyReminder[];
  /** Dos últimos 3 dias */
  doses: { reminderKey: string; day: string; status: 'taken' | 'skipped'; at: string }[];
  /** Valores null = a pessoa não os compartilha */
  lastReading: { createdAt: string; systolic: number | null; diastolic: number | null } | null;
}
