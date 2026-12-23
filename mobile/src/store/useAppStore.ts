import { AppState } from 'react-native';
import { create } from 'zustand';
import { addDays, dayKey } from '../lib/dates';
import { toUserError, UserError } from '../lib/errors';
import { countCompletedWeeks, weekProgress, WEEK_LENGTH } from '../lib/measurementWeek';
import { periodOf } from '../lib/readingStats';
import * as accounts from '../services/account';
import { exclusively, usingData } from '../services/data-gate';
import { exportReading, removeFromHealth } from '../services/health';
import * as local from '../services/localDB';
import {
  cancelMedicationReminder, configureNotifications, getReminderState, restoreMedicationReminders, scheduleMedicationReminder,
} from '../services/notifications';
import { fullSync, resumeSync, stopSync } from '../services/sync';
import type { Account, DoseToday, MeasurementWeek, MedicationReminder, Reading, ReadingInput, ReminderInput, SyncStatus } from '../types';

/** O que perguntar quando este aparelho tem dados feitos sem conta e a conta ainda não tem os seus aqui. */
export interface OwnershipQuestion {
  account: Account;
  /** Medições feitas sem conta. Pode ser 0, se só houver lembretes ou outros dados. */
  readings: number;
}
export type OwnershipAnswer = 'mine' | 'other';

export interface SignInResult {
  account: Account;
  /** Medições feitas sem conta que ficaram de fora, guardadas neste aparelho. */
  guestReadings: number;
}

export interface AppStore {
  /** Dona dos dados na tela; null para quem usa sem entrar. Continua aqui mesmo se a sessão vencer. */
  account: Account | null;
  /** Muda quando os dados passam a ser de outra pessoa: telas abertas antes disso não valem mais. */
  dataOwner: number;
  /** Uma troca de conta em andamento, para cobrir a tela. */
  accountWork: 'entering' | 'leaving' | null;
  /** Da mais recente para a mais antiga. */
  readings: Reading[];
  medications: string[];
  loading: boolean;
  /** Falha ao ler o banco deste aparelho. */
  loadError: string | null;
  syncStatus: SyncStatus;
  /** Explicação do syncStatus quando algo deu errado. */
  syncError: string | null;
  lastSync: string | null;
  pendingCount: number;
  reminders: MedicationReminder[];
  doses: DoseToday[];
  week: MeasurementWeek | null;
  /** Semanas guiadas com o mínimo de dias completos. */
  weeksCompleted: number;
  /** Total de doses já marcadas. */
  dosesTaken: number;
  profile: { name: string };
  streakPauses: string[];
  /** Dia de hoje (yyyy-MM-dd); muda sozinho na virada do dia. */
  today: string;

  init(): Promise<void>;
  /** null se a pessoa cancelar, no Google ou na pergunta. `ask` devolve null para desistir. */
  signIn(ask: (question: OwnershipQuestion) => Promise<OwnershipAnswer | null>): Promise<SignInResult | null>;
  /** Volta aos dados de quem usa sem entrar. Os da conta ficam no aparelho. */
  signOut(): Promise<void>;
  /** Medições, lembretes, doses e outras alterações que o servidor ainda não tem, lidos do banco. */
  countUnsent(): Promise<number>;
  fetchReadings(): Promise<void>;
  addReading(input: ReadingInput): Promise<number>;
  /** Grava só os campos informados. */
  updateReading(id: number, input: Partial<ReadingInput>): Promise<void>;
  deleteReading(id: number): Promise<void>;
  /** Ao editar, só os campos informados mudam. */
  saveReminder(reminder: ReminderInput): Promise<void>;
  deleteReminder(id: number): Promise<void>;
  /** Agenda os avisos que estiverem faltando, por exemplo depois de liberar as notificações. */
  restoreReminders(): Promise<void>;
  /** Inverte o que a tela mostra, não o que o banco tiver: uma dose marcada em outro aparelho não pode ser desmarcada sem querer. */
  toggleDose(reminderId: number): Promise<void>;
  startWeek(): Promise<void>;
  endWeek(): Promise<void>;
  setName(name: string): Promise<void>;
  togglePauseToday(): Promise<void>;
  addMedication(name: string): Promise<void>;
}

/** O que pertence a uma pessoa. Volta a isto na troca de conta. */
const EMPTY = {
  readings: [], medications: [], loading: false, loadError: null, syncStatus: 'idle', syncError: null, lastSync: null, pendingCount: 0,
  reminders: [], doses: [], week: null, weeksCompleted: 0, dosesTaken: 0, profile: { name: '' }, streakPauses: [],
} satisfies Partial<AppStore>;

let started = false;
let changingAccount = false;
/** Versão das medições que já está em `readings`. */
let loadedVersion = -1;
/** Versão dos lembretes, doses, semanas, pausas e nome que já está na tela. */
let loadedItems = -1;
/** Mexer nos avisos, um por vez: quem compara com o sistema não pode cruzar com quem acaba de criar ou excluir um. */
let reminderQueue: Promise<unknown> = Promise.resolve();
let weeks: MeasurementWeek[] = [];
let dayTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/** Erros técnicos viram uma frase em português; os já escritos para a pessoa passam direto. */
async function orExplain<T>(message: string, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    throw toUserError(error, message);
  }
}

function withReminders<T>(task: () => Promise<T>): Promise<T> {
  const result = reminderQueue.then(task);
  reminderQueue = result.catch(() => {});
  return result;
}

/** Uma ação da pessoa: começa e termina nos dados da mesma conta. */
const act = <T>(message: string, task: () => Promise<T>) => orExplain(message, () => usingData(task));

const byDateDesc = (a: Reading, b: Reading) =>
  a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id;

const useAppStore = create<AppStore>((set, get) => {
  function weekState(readings: Reading[]) {
    return { week: weeks.find(week => !week.ended_on) ?? null, weeksCompleted: countCompletedWeeks(weeks, readings) };
  }

  function setReadings(readings: Reading[]) {
    set({ readings, ...weekState(readings) });
  }

  async function loadReadings(): Promise<void> {
    // Se algo for gravado durante a leitura, a lista lida já nasce velha.
    while (loadedVersion !== local.getReadingsVersion()) {
      const version = local.getReadingsVersion();
      const readings = await local.getAllReadings();
      if (version !== local.getReadingsVersion()) continue;
      loadedVersion = version;
      setReadings(readings);
    }
    set({ pendingCount: await local.getPendingCount() });
  }

  async function loadDoses(): Promise<void> {
    const [reminders, doses, dosesTaken] = await Promise.all([
      local.getReminders(), local.getDoses(new Date()), local.getDosesTaken(),
    ]);
    set({ reminders, doses, dosesTaken });
  }

  async function loadWeeks(): Promise<void> {
    weeks = await local.getWeeks();
    set(state => weekState(state.readings));
  }

  async function loadPauses(): Promise<void> {
    set({ streakPauses: await local.getStreakPauses() });
  }

  async function loadItems(): Promise<void> {
    while (loadedItems !== local.getItemsVersion()) {
      const version = local.getItemsVersion();
      await loadWeeks();
      await loadDoses();
      await loadPauses();
      set({ profile: { name: await local.getProfileName() } });
      if (version === local.getItemsVersion()) loadedItems = version;
    }
  }

  /** Lê tudo do banco local. Devolve false se ele não puder ser lido agora. */
  function loadLocal(): Promise<boolean> {
    // Recusado só durante uma troca de conta, que relê tudo quando termina.
    return usingData(readAll).catch(() => false);
  }

  async function readAll(): Promise<boolean> {
    set({ loading: get().readings.length === 0 });
    try {
      set({ account: await local.getFileAccount() });
      // Também na volta de um erro: o dia pode ter virado, e as doses dependem dele.
      loadedItems = -1;
      await loadItems();
      await loadReadings();
      set({
        medications: await local.getMedicationNames(),
        lastSync: await local.getMeta('last_sync'),
        loadError: null,
      });
      return true;
    } catch (error) {
      console.error('Falha ao ler o banco local:', error);
      set({ loadError: 'Não foi possível abrir suas medições. Elas não foram apagadas. Feche o app e abra de novo.' });
      return false;
    } finally {
      set({ loading: false });
    }
  }

  function synchronize(): Promise<void> {
    // Recusado só durante uma troca de conta, que sincroniza quando termina.
    return usingData(syncAndReload).catch(() => {});
  }

  async function syncAndReload(): Promise<void> {
    clearTimeout(retryTimer);
    // Sem conta não há o que enviar: a tela não deve parecer que tenta.
    if (get().account) set({ syncStatus: 'syncing' });
    const result = await fullSync();
    try {
      await loadReadings();
      await loadItems();
      set({ medications: await local.getMedicationNames() });
    } catch (error) {
      console.error('Falha ao reler o banco local:', error);
    }
    set({
      syncStatus: result.status, syncError: result.message,
      ...(result.lastSync ? { lastSync: result.lastSync } : {}),
    });
    // Mesmo sem novidade: só mexe no que estiver diferente e recupera um aviso que falhou antes.
    void restoreReminders(false);
    if (result.retryAfterMs !== null) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { void synchronize(); }, Math.min(result.retryAfterMs + 500, 2 ** 31 - 1));
    }
  }

  /** Gravou algo: envia em segundo plano, sem segurar a tela. */
  function syncInBackground(): void {
    void synchronize();
  }

  function exportInBackground(reading: Reading): void {
    exportReading(reading).catch(error => console.warn('Medição não gravada no app de saúde:', error));
  }

  /** Sequências, metas e doses dependem do dia: recalcula mesmo sem medição nova. */
  async function refreshDay(): Promise<void> {
    scheduleDayChange();
    // A nova lista (mesmos itens) faz as telas refazerem as contas do dia.
    setReadings([...get().readings]);
    set({ today: dayKey(new Date()) });
    // Recusado só durante uma troca de conta, que relê tudo quando termina.
    await usingData(() => loadDoses().catch(error => console.error('Falha ao ler as doses do dia:', error))).catch(() => {});
  }

  /** O dia vira à meia-noite; a noite de medição e as doses noturnas, às 4h; as doses da madrugada, às 20h. */
  function scheduleDayChange(): void {
    clearTimeout(dayTimer);
    const now = new Date();
    const hour = [4, 20, 24].find(value => now.getHours() < value)!;
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour);
    dayTimer = setTimeout(() => { void refreshDay(); }, Math.max(1000, next.getTime() - now.getTime() + 500));
  }

  /** Lê os lembretes na hora de comparar: a lista da tela pode ser anterior ao que acabou de ser gravado. */
  function restoreReminders(renew: boolean): Promise<void> {
    // Recusado só durante uma troca de conta, que refaz os avisos quando termina.
    return usingData(() => withReminders(async () => restoreMedicationReminders(await local.getReminders(), { renew }))).catch(() => {});
  }

  function clearData(): void {
    clearTimeout(retryTimer);
    weeks = [];
    loadedVersion = -1;
    loadedItems = -1;
    set(state => ({ ...EMPTY, loading: true, account: null, dataOwner: state.dataOwner + 1 }));
  }

  /** Troca o arquivo em uso com tudo parado. Dando certo ou não, a tela volta a mostrar o que o banco em uso tem. */
  async function changeAccount<T>(task: () => Promise<{ changed: boolean; value: T }>): Promise<T> {
    try {
      await stopSync();
      return await exclusively(async () => {
        const { changed, value } = await task();
        if (changed) clearData();
        return value;
      });
    } finally {
      resumeSync();
      // Os avisos de remédio foram cancelados antes da troca.
      if (await loadLocal()) void restoreReminders(true);
      syncInBackground();
    }
  }

  /** Uma entrada ou saída por vez. */
  async function whileChanging<T>(message: string, task: () => Promise<T>): Promise<T> {
    if (changingAccount) throw new UserError('Espere terminar a troca de conta.');
    changingAccount = true;
    try {
      return await orExplain(message, task);
    } finally {
      changingAccount = false;
      set({ accountWork: null });
    }
  }

  return {
    ...EMPTY,
    account: null,
    dataOwner: 0,
    accountWork: null,
    today: dayKey(new Date()),

    init: async () => {
      if (started) return;
      started = true;
      void configureNotifications();
      AppState.addEventListener('change', status => {
        if (status !== 'active') return;
        // A volta ao app também tenta de novo se o banco falhou ao abrir.
        void (get().loadError ? loadLocal() : Promise.resolve(true)).then(ready => {
          if (!ready) return;
          void refreshDay();
          syncInBackground();
        });
      });
      scheduleDayChange();
      await usingData(accounts.recoverSession).catch(() => {});
      if (!await loadLocal()) return;
      void restoreReminders(true);
      syncInBackground();
    },

    signIn: ask => whileChanging('Não foi possível entrar. Tente de novo.', async () => {
      const session = await accounts.authenticate(() => set({ accountWork: 'entering' }));
      if (!session) return null;
      let entered = false;
      try {
        const { account } = session;
        const { known, guest } = await accounts.previewLogin(account);
        let claim = false;
        if (!known && (guest.readings > 0 || guest.other)) {
          set({ accountWork: null });
          const answer = await ask({ account, readings: guest.readings });
          if (!answer) return null;
          claim = answer === 'mine';
          set({ accountWork: 'entering' });
        }
        await changeAccount(async () => ({ changed: await accounts.enterAccount(session, claim), value: undefined }));
        entered = true;
        return { account, guestReadings: claim ? 0 : guest.readings };
      } finally {
        if (!entered) await accounts.forgetLogin(session);
      }
    }),

    signOut: () => whileChanging('Não foi possível sair da conta. Tente de novo.', async () => {
      set({ accountWork: 'leaving' });
      const session = await changeAccount(async () => ({ changed: true, value: await accounts.leaveAccount() }));
      await accounts.forgetLogin(session);
    }),

    countUnsent: () => act('Não foi possível conferir o que falta enviar.', local.getPendingCount),

    fetchReadings: async () => {
      if (await loadLocal()) await synchronize();
    },

    addReading: input => act('Não foi possível salvar a medição. Tente de novo.', async () => {
      const reading = await local.saveReading({ ...input, id: undefined });
      setReadings([reading, ...get().readings.filter(item => item.id !== reading.id)].sort(byDateDesc));
      set(state => ({ pendingCount: state.pendingCount + 1 }));
      syncInBackground();
      exportInBackground(reading);
      return reading.id;
    }),

    updateReading: (id, input) => act('Não foi possível salvar a alteração. Tente de novo.', async () => {
      const reading = await local.saveReading({ ...input, id });
      setReadings([reading, ...get().readings.filter(item => item.id !== id)].sort(byDateDesc));
      set({ pendingCount: await local.getPendingCount() });
      syncInBackground();
      exportInBackground(reading);
    }),

    deleteReading: id => act('Não foi possível excluir a medição. Tente de novo.', async () => {
      const reading = get().readings.find(item => item.id === id);
      await local.deleteReading(id);
      if (reading) removeFromHealth(reading).catch(error => console.warn('Medição não apagada do app de saúde:', error));
      setReadings(get().readings.filter(item => item.id !== id));
      set({ pendingCount: await local.getPendingCount() });
      syncInBackground();
    }),

    saveReminder: reminder => act('Não foi possível salvar o lembrete. Tente de novo.', () => withReminders(async () => {
      const previous = reminder.id == null ? undefined : await local.getReminder(reminder.id);
      const saved = await local.saveReminder(reminder);
      try {
        await scheduleMedicationReminder(saved);
      } catch (error) {
        // Com conta, o aviso já ligado toca em outros aparelhos: este, sem permissão, não pode impedir a correção.
        const elsewhere = !!get().account && !!previous?.enabled && !(await getReminderState()).permission;
        if (elsewhere) await cancelMedicationReminder(saved.id).catch(() => {});
        else {
          // Um lembrete que não vai tocar não pode parecer salvo.
          if (previous) await local.saveReminder(previous);
          else await local.deleteReminder(saved.id);
          throw error;
        }
      } finally {
        await loadDoses();
        syncInBackground();
      }
    })),

    deleteReminder: id => act('Não foi possível excluir o lembrete. Tente de novo.', () => withReminders(async () => {
      await cancelMedicationReminder(id);
      try {
        await local.deleteReminder(id);
      } catch (error) {
        void restoreReminders(false); // Continua cadastrado: precisa continuar tocando.
        throw error;
      }
      await loadDoses();
      syncInBackground();
    })),

    restoreReminders: () => restoreReminders(false),

    toggleDose: reminderId => act('Não foi possível marcar a dose. Tente de novo.', async () => {
      const shown = get().doses.find(dose => dose.id === reminderId);
      await local.setDose(reminderId, !shown?.takenAt, new Date());
      await loadDoses();
      syncInBackground();
    }),

    startWeek: () => act('Não foi possível iniciar a semana de medição. Tente de novo.', async () => {
      const now = new Date();
      const today = periodOf(now).day;
      await loadWeeks();
      const { week: active, readings } = get();
      if (active) {
        const lastDay = addDays(active.started_on, WEEK_LENGTH - 1);
        if (today <= lastDay && weekProgress(active, readings, now).status !== 'complete') {
          throw new UserError('Já existe uma semana de medição em andamento.');
        }
        await local.closeWeek(active.id, today < lastDay ? today : lastDay);
      }
      await local.insertWeek(today);
      await loadWeeks();
      syncInBackground();
    }),

    endWeek: () => act('Não foi possível encerrar a semana de medição. Tente de novo.', async () => {
      const active = get().week;
      if (!active) return;
      const today = periodOf(new Date()).day;
      const lastDay = addDays(active.started_on, WEEK_LENGTH - 1);
      await local.closeWeek(active.id, today < lastDay ? today : lastDay);
      await loadWeeks();
      syncInBackground();
    }),

    setName: value => act('Não foi possível salvar o nome. Tente de novo.', async () => {
      const name = value.trim().slice(0, 80);
      await local.setProfileName(name);
      set({ profile: { name } });
      syncInBackground();
    }),

    togglePauseToday: () => act('Não foi possível alterar a pausa. Tente de novo.', async () => {
      const { day } = periodOf(new Date());
      await local.setStreakPause(day, !get().streakPauses.includes(day));
      await loadPauses();
      syncInBackground();
    }),

    addMedication: name => act('Não foi possível salvar o remédio. Tente de novo.', async () => {
      await local.addMedicationName(name);
      set({ medications: await local.getMedicationNames() });
      syncInBackground();
    }),
  };
});

export default useAppStore;
