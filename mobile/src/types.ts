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

export interface MedicationReminder {
  id: number;
  name: string;
  hour: number;
  minute: number;
  enabled: boolean;
}

/** Um lembrete novo, ou só os campos que mudam em um que já existe. */
export type ReminderInput =
  | (Omit<MedicationReminder, 'id'> & { id?: undefined })
  | (Partial<Omit<MedicationReminder, 'id'>> & { id: number });

export interface DoseToday extends MedicationReminder {
  /** Quando a dose de hoje foi marcada, ou null */
  takenAt: string | null;
}

export interface MeasurementWeek {
  id: number;
  /** yyyy-MM-dd no horário local */
  started_on: string;
  ended_on: string | null;
}

/** 'idle': ainda não sincronizou, ou não há conta. 'unauthorized': é preciso entrar de novo. */
export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'offline' | 'unauthorized' | 'error';
