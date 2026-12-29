import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { ageOn } from '../lib/age';
import { addDays, dayKey, dayToDate } from '../lib/dates';
import { toUserError, UserError } from '../lib/errors';
import { countCompletedWeeks, weekProgress, WEEK_LENGTH } from '../lib/measurementWeek';
import { periodOf } from '../lib/readingStats';
import * as accounts from '../services/account';
import { readRegistry } from '../services/account-files';
import { keepSyncing } from '../services/background-sync';
import { importBackup } from '../services/backup';
import { exclusively, usingData } from '../services/data-gate';
import { exportReading, removeFromHealth } from '../services/health';
import * as local from '../services/localDB';
import { configureNotifications, requirePermission, updateAlerts, watchAlarm } from '../services/notifications';
import { fullSync, resumeSync, stopSync } from '../services/sync';
import type {
  About, Account, AsNeeded, DoseMark, DoseToday, Intake, MeasurementWeek, MedicationReminder, PastDose, Reading, ReadingInput, ReminderInput, SyncStatus,
  TreatmentInput,
} from '../types';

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
  accountWork: 'entering' | 'leaving' | 'deleting' | null;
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
  /** Todos os lembretes, com o plano de cada um. */
  reminders: MedicationReminder[];
  /** Só os que valem hoje, conforme os dias da semana e o último dia. Muda a cada dose marcada. */
  doses: DoseToday[];
  /** Remédios sem horário, por nome. */
  asNeeded: AsNeeded[];
  /** Tomadas deles nos últimos 7 dias, da mais recente para a mais antiga. */
  intakes: Intake[];
  week: MeasurementWeek | null;
  /** Semanas guiadas com o mínimo de dias completos. */
  weeksCompleted: number;
  /** Total de doses já marcadas. */
  dosesTaken: number;
  profile: { name: string };
  /** O que a pessoa contou sobre si. Sincroniza. */
  about: About;
  /** null enquanto não se sabe (banco ainda não lido). Vale por aparelho, não por conta. */
  onboarded: boolean | null;
  streakPauses: string[];
  /** Dia de hoje (yyyy-MM-dd); muda sozinho na virada do dia. */
  today: string;

  init(): Promise<void>;
  /** null se a pessoa cancelar, no Google ou na pergunta. `ask` devolve null para desistir. */
  signIn(ask: (question: OwnershipQuestion) => Promise<OwnershipAnswer | null>): Promise<SignInResult | null>;
  /** Volta aos dados de quem usa sem entrar. Os da conta ficam no aparelho. */
  signOut(): Promise<void>;
  /** Exclui a conta no servidor, sai e apaga os dados dela deste aparelho. Exige internet. Não tem volta. */
  deleteAccount(): Promise<void>;
  /** Apaga só deste aparelho os dados da conta em uso e sai dela. Não fala com o servidor. */
  eraseFromDevice(): Promise<void>;
  /** A primeira abertura terminou: não mostra de novo neste aparelho. */
  finishOnboarding(): Promise<void>;
  /** Grava só os campos informados; null apaga a resposta. */
  setAbout(change: Partial<About>): Promise<void>;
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
  /** Cria ou edita um remédio com todos os horários dele, tudo ou nada. */
  saveTreatment(input: TreatmentInput): Promise<void>;
  /** Exclui estes lembretes de uma vez. As doses marcadas continuam no histórico. */
  deleteTreatment(ids: number[]): Promise<void>;
  /** Agenda os avisos que estiverem faltando, por exemplo depois de liberar as notificações. */
  restoreReminders(): Promise<void>;
  /**
   * Grava o estado que a pessoa escolheu para a dose de hoje, seja qual for o atual: uma dose marcada em
   * outro aparelho não pode ser desmarcada sem querer. null desfaz. `reason` só vale ao pular.
   * `day` corrige outro dia, até 7 atrás; `at` é a hora em que tomou, e muda a que já estiver gravada.
   */
  markDose(reminderId: number, status: DoseMark['status'] | null, reason?: string | null, when?: { day?: string; at?: Date }): Promise<void>;
  /** Doses de hoje e dos 7 dias anteriores, da mais recente para a mais antiga. Releia quando `doses` mudar. */
  loadPastDoses(): Promise<PastDose[]>;
  saveAsNeeded(input: Omit<AsNeeded, 'key'> & { key?: string }): Promise<void>;
  /** As tomadas ficam. */
  deleteAsNeeded(key: string): Promise<void>;
  /** Marca que tomou, agora ou em `at`. */
  addIntake(medicationKey: string, at?: Date): Promise<void>;
  /** Corrige a hora de uma tomada. */
  updateIntake(key: string, at: Date): Promise<void>;
  deleteIntake(key: string): Promise<void>;
  /** Todas as tomadas, para o relatório. */
  loadIntakes(): Promise<Intake[]>;
  /** Todas as doses tomadas e puladas, para adesão e relatório. Releia quando `doses` mudar. */
  loadDoseMarks(): Promise<DoseMark[]>;
  startWeek(): Promise<void>;
  endWeek(): Promise<void>;
  setName(name: string): Promise<void>;
  togglePauseToday(): Promise<void>;
  addMedication(name: string): Promise<void>;
  /** Junta uma cópia (veja pickBackup) aos dados em uso. Devolve quanto entrou de novo. */
  restoreFromBackup(content: string): Promise<{ readings: number; items: number }>;
}

const ONBOARDING_KEY = '@pressaoviva_onboarding';

/** O que pertence a uma pessoa. Volta a isto na troca de conta. */
const EMPTY = {
  readings: [], medications: [], loading: false, loadError: null, syncStatus: 'idle', syncError: null, lastSync: null, pendingCount: 0,
  reminders: [], doses: [], asNeeded: [], intakes: [], week: null, weeksCompleted: 0, dosesTaken: 0, profile: { name: '' }, streakPauses: [],
  about: { birthDate: null, purpose: null, pregnant: null, sex: null },
} satisfies Partial<AppStore>;

let started = false;
let changingAccount = false;
/** Versão das medições que já está em `readings`. */
let loadedVersion = -1;
/** Versão dos itens (veja getItemsVersion) que já está na tela. */
let loadedItems = -1;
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

  async function loadAsNeeded(): Promise<void> {
    const from = dayToDate(addDays(dayKey(new Date()), -7));
    from.setHours(0, 0, 0, 0);
    const [asNeeded, intakes] = await Promise.all([local.getAsNeeded(), local.getIntakes(from.toISOString())]);
    set({ asNeeded, intakes });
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
      await loadAsNeeded();
      await loadPauses();
      set({ profile: { name: await local.getProfileName() }, about: await local.getAbout() });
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
      await loadOnboarded();
      return true;
    } catch (error) {
      console.error('Falha ao ler o banco local:', error);
      set({ loadError: 'Não foi possível abrir suas medições. Elas não foram apagadas. Feche o app e abra de novo.' });
      return false;
    } finally {
      set({ loading: false });
    }
  }

  /** Quem já usava o app antes de existir a primeira abertura não a vê. */
  async function loadOnboarded(): Promise<void> {
    if (get().onboarded !== null) return;
    try {
      let done = await AsyncStorage.getItem(ONBOARDING_KEY) !== null;
      if (!done) {
        const { account, readings, reminders, dosesTaken, profile } = get();
        done = !!account || !!profile.name || readings.length + reminders.length + dosesTaken > 0
          || Object.keys((await readRegistry()).accounts).length > 0;
        if (done) await AsyncStorage.setItem(ONBOARDING_KEY, '1');
      }
      set({ onboarded: done });
    } catch {
      set({ onboarded: true }); // Na dúvida, vai direto ao app; confere de novo na próxima abertura.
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
    // Mesmo sem novidade: recupera um aviso que falhou antes.
    alertsInBackground();
    if (result.retryAfterMs !== null) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { void synchronize(); }, Math.min(result.retryAfterMs + 500, 2 ** 31 - 1));
    }
  }

  /** Gravou algo: envia em segundo plano, sem segurar a tela. */
  function syncInBackground(): void {
    void synchronize();
  }

  /** Mudou algo que decide o que toca ou não: sem mudança no plano, não faz nada. */
  function alertsInBackground(force = false): void {
    void restoreReminders(force);
  }

  function restoreReminders(force: boolean): Promise<void> {
    // Recusado só durante uma troca de conta, que refaz os avisos quando termina.
    return usingData(() => updateAlerts({ force })).catch(() => {});
  }

  /** Um remédio que não vai tocar não pode parecer salvo. */
  async function scheduleOr(undo: () => Promise<void>): Promise<void> {
    try {
      await updateAlerts({ strict: true });
    } catch (error) {
      await undo();
      throw error;
    } finally {
      await loadDoses();
      syncInBackground();
    }
  }

  const removeReminders = (message: string, ids: number[]) => act(message, async () => {
    await local.deleteReminders(ids);
    await loadDoses();
    // Se falhar, tenta de novo no próximo sync ou abertura.
    await updateAlerts();
    syncInBackground();
  });

  /** Remédios sem horário não tocam: grava, relê e envia. */
  const changeAsNeeded = (message: string, task: () => Promise<void>) => act(message, async () => {
    await task();
    await loadAsNeeded();
    syncInBackground();
  });

  /** Doses marcadas na tela de alarme entraram no banco. */
  function alarmMarkedDoses(): void {
    usingData(loadDoses).then(syncInBackground).catch(() => {});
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
    await usingData(() => loadDoses().then(loadAsNeeded).catch(error => console.error('Falha ao ler as doses do dia:', error))).catch(() => {});
    alertsInBackground();
  }

  /** O dia vira à meia-noite; a noite de medição e as doses noturnas, às 4h; as doses da madrugada, às 20h. */
  function scheduleDayChange(): void {
    clearTimeout(dayTimer);
    const now = new Date();
    const hour = [4, 20, 24].find(value => now.getHours() < value)!;
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour);
    dayTimer = setTimeout(() => { void refreshDay(); }, Math.max(1000, next.getTime() - now.getTime() + 500));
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
      if (await loadLocal()) {
        alertsInBackground(true);
        void keepSyncing(!!get().account);
      }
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
    onboarded: null,
    today: dayKey(new Date()),

    init: async () => {
      if (started) return;
      started = true;
      void configureNotifications();
      watchAlarm(alarmMarkedDoses);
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
      alertsInBackground(true);
      void keepSyncing(!!get().account);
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

    deleteAccount: () => whileChanging('Não foi possível excluir a conta. Tente de novo.', async () => {
      set({ accountWork: 'deleting' });
      await changeAccount(async () => ({ changed: true, value: await accounts.eraseAccount() }));
    }),

    eraseFromDevice: () => whileChanging('Não foi possível apagar os dados deste aparelho. Tente de novo.', async () => {
      set({ accountWork: 'leaving' });
      await changeAccount(async () => ({ changed: true, value: await accounts.eraseFromDevice() }));
    }),

    finishOnboarding: async () => {
      set({ onboarded: true });
      // Se não gravar, a pessoa vê a primeira abertura de novo, o que é melhor do que prendê-la nela.
      await AsyncStorage.setItem(ONBOARDING_KEY, '1').catch(() => {});
    },

    setAbout: change => act('Não foi possível salvar. Tente de novo.', async () => {
      if (change.birthDate && ageOn(change.birthDate, new Date()) === null) throw new UserError('Data de nascimento inválida.');
      set({ about: await local.setAbout(change) });
      syncInBackground();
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
      alertsInBackground();
      exportInBackground(reading);
      return reading.id;
    }),

    updateReading: (id, input) => act('Não foi possível salvar a alteração. Tente de novo.', async () => {
      const reading = await local.saveReading({ ...input, id });
      setReadings([reading, ...get().readings.filter(item => item.id !== id)].sort(byDateDesc));
      set({ pendingCount: await local.getPendingCount() });
      syncInBackground();
      alertsInBackground();
      exportInBackground(reading);
    }),

    deleteReading: id => act('Não foi possível excluir a medição. Tente de novo.', async () => {
      const reading = get().readings.find(item => item.id === id);
      await local.deleteReading(id);
      if (reading) removeFromHealth(reading).catch(error => console.warn('Medição não apagada do app de saúde:', error));
      setReadings(get().readings.filter(item => item.id !== id));
      set({ pendingCount: await local.getPendingCount() });
      syncInBackground();
      alertsInBackground();
    }),

    saveReminder: reminder => act('Não foi possível salvar o lembrete. Tente de novo.', async () => {
      const previous = reminder.id == null ? undefined : await local.getReminder(reminder.id);
      // Só quando a pessoa pede para ligar. O resto (dose, estoque, horário) pode ser corrigido sem permissão: a tela mostra que o aviso está bloqueado.
      if (reminder.enabled) await requirePermission();
      const saved = await local.saveReminder(reminder);
      await scheduleOr(() => (previous ? local.revertReminder(previous) : local.deleteReminder(saved.id)));
    }),

    saveTreatment: input => act('Não foi possível salvar o remédio. Tente de novo.', async () => {
      // Como no lembrete: só quando a pessoa pede para ligar, e um remédio novo já nasce ligado.
      if (input.enabled ?? !input.reminders.length) await requirePermission();
      await scheduleOr(await local.saveTreatment(input));
    }),

    deleteReminder: id => removeReminders('Não foi possível excluir o lembrete. Tente de novo.', [id]),

    deleteTreatment: ids => removeReminders('Não foi possível excluir o remédio. Tente de novo.', ids),

    restoreReminders: () => restoreReminders(true),

    markDose: (reminderId, status, reason = null, when) => act('Não foi possível marcar a dose. Tente de novo.', async () => {
      await local.markDose(reminderId, status, new Date(), reason, when);
      await loadDoses();
      syncInBackground();
      alertsInBackground();
    }),

    loadDoseMarks: () => act('Não foi possível ler as doses marcadas. Tente de novo.', () => local.getDoseMarks()),

    loadPastDoses: () => act('Não foi possível ler as doses dos últimos dias. Tente de novo.', () => local.getPastDoses(new Date())),

    saveAsNeeded: input => changeAsNeeded('Não foi possível salvar o remédio. Tente de novo.', () => local.saveAsNeeded(input)),

    deleteAsNeeded: key => changeAsNeeded('Não foi possível excluir o remédio. Tente de novo.', () => local.deleteAsNeeded(key)),

    addIntake: (medicationKey, at = new Date()) => changeAsNeeded('Não foi possível marcar que tomou. Tente de novo.', () => local.addIntake(medicationKey, at)),

    updateIntake: (key, at) => changeAsNeeded('Não foi possível mudar a hora. Tente de novo.', () => local.updateIntake(key, at)),

    deleteIntake: key => changeAsNeeded('Não foi possível apagar esta marcação. Tente de novo.', () => local.deleteIntake(key)),

    loadIntakes: () => act('Não foi possível ler as tomadas. Tente de novo.', () => local.getIntakes()),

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

    restoreFromBackup: content => act('Não foi possível restaurar a cópia. Nada foi alterado.', async () => {
      const added = await importBackup(content);
      // A cópia já está gravada: uma falha ao reler não pode parecer que ela não entrou.
      await readAll();
      syncInBackground();
      alertsInBackground();
      return added;
    }),
  };
});

export default useAppStore;
