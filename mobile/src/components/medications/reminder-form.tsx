import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { errorMessage, formatTime } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import { describeTimes, formatDay, joinList, parseCount, scheduleInline } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { useStockMarks } from "@/components/settings/use-stock-left";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/Icon";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { comparableName } from "@/lib/names";
import { DEFAULT_PLAN, describeSchedule } from "@/lib/schedule";
import { treatmentStock, type Treatment } from "@/lib/treatments";
import { isAlarmSupported } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { ReminderPlan, TreatmentInput } from "@/types";
import { LiveText } from "./live-text";
import { DaysFields, DurationFields } from "./schedule-fields";
import { TimesEditor } from "./times-editor";
import {
  describeDay, describeEnd, initialDays, initialDuration, initialTimes, nextDoseDay, opensToday, overlaps, readDays, readDuration, readTimes, sameTimes,
  type Days, type DaysProblems, type Duration, type Times, type TimesProblems,
} from "./treatment-draft";

/** Na lista de nomes, "Outro" não é um remédio. */
const OTHER = "Outro";
const LAST_STEP = 3;
const same = (a: string, b: string) => comparableName(a) === comparableName(b);

/** Com alarme em tela cheia, com notificação comum ou sem aviso nenhum. */
type AlertKind = "alarm" | "notification" | "none";

interface Errors { name?: string; times?: TimesProblems; days?: DaysProblems; duration?: string; repeated?: string; stock?: string; units?: string }

/** O que a pessoa vê e pode mudar nesta tela. `since` e `stockAt` são calculados. */
const visible = ({ name, enabled, reminders, plan }: Treatment) => JSON.stringify([
  name, enabled, plan.dose, plan.weekdays, plan.everyDays, plan.cycleStart, plan.endsOn, plan.alarm, plan.units,
  reminders.map(item => [item.hour, item.minute, item.plan.stock]),
]);

interface ReminderFormProps {
  /** Sem ele, cadastra um novo, em três passos. */
  treatment?: Treatment;
  /** Já gravado: hora de sair da tela. */
  onDone: () => void;
  /** Vai excluir: o remédio some da lista antes de a tela fechar. */
  onRemoving?: () => void;
  /** Ao lado da lista, em vez de em uma tela só sua. */
  beside?: boolean;
  /** Avisa se há algo digitado e não salvo. */
  onDirty?: (dirty: boolean) => void;
}

export function ReminderForm({ treatment, onDone, onRemoving, beside = false, onDirty }: ReminderFormProps) {
  const colors = useAppColors();
  const type = useType();
  const navigation = useNavigation();
  const { account, medications, reminders, saveTreatment, deleteTreatment } = useAppStore();
  const { refresh } = useReminderState();
  const marks = useStockMarks();
  const alarmSupported = isAlarmSupported();
  const known = medications.filter(name => !same(name, OTHER));
  const plan: ReminderPlan = treatment?.plan ?? DEFAULT_PLAN;
  const saved = treatment?.reminders ?? [];
  const hadStock = saved.some(item => item.plan.stock !== null);

  const [step, setStep] = useState(1);
  // Só o que a pessoa mexeu fica no rascunho. O resto mostra o remédio como ele está agora: outro
  // aparelho pode mudá-lo com esta tela aberta, e salvar não pode desfazer isso sem ela ver.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [timesDraft, setTimesDraft] = useState<Partial<Times> | null>(null);
  const [durationDraft, setDurationDraft] = useState<Partial<Duration> | null>(null);
  const [daysDraft, setDaysDraft] = useState<Partial<Days> | null>(null);
  const [kindDraft, setKindDraft] = useState<AlertKind | null>(null);
  const [doseDraft, setDoseDraft] = useState<string | null>(null);
  const [stockDraft, setStockDraft] = useState<string | null>(null);
  const [unitsDraft, setUnitsDraft] = useState<string | null>(null);
  const [opened, setOpened] = useState(treatment);
  const [more, setMore] = useState(hadStock);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [blocked, setBlocked] = useState(false);

  /** Tudo o que depende dos horários e de que horas são. Refeito ao salvar. */
  const schedule = (now: Date) => {
    const times = { ...initialTimes(saved), ...timesDraft };
    const { slots, problems: timesProblems } = readTimes(times, saved);
    // Com um horário pela metade, os dias seguem os que já valem.
    const base = slots.length ? slots : saved;
    const days = { ...initialDays(plan, [...base], now), ...daysDraft };
    const { repetition, problems: daysProblems } = readDays(days, plan, [...base], now);
    const duration = { ...initialDuration(plan), ...durationDraft };
    return { now, times, slots, timesProblems, days, repetition, daysProblems, duration, end: readDuration(duration, repetition, slots, now, durationDraft ? [] : saved) };
  };
  const current = schedule(new Date());

  const name = nameDraft ?? treatment?.name ?? "";
  const savedKind: AlertKind = treatment && !treatment.enabled ? "none" : plan.alarm && alarmSupported ? "alarm" : "notification";
  const kind = kindDraft ?? savedKind;
  const dose = doseDraft ?? plan.dose ?? "";
  const left = treatment && marks ? treatmentStock(treatment, marks) : null;
  const stock = stockDraft ?? (left === null ? "" : String(left));
  const units = unitsDraft ?? String(plan.units);
  const tracksStock = stockDraft === null ? hadStock : stockDraft !== "";

  const dirty = [nameDraft, timesDraft, durationDraft, daysDraft, kindDraft, doseDraft, stockDraft, unitsDraft].some(draft => draft !== null);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);

  const goTo = (next: number) => {
    setErrors({});
    setBlocked(false);
    setStep(next);
  };

  // Voltar, no meio do cadastro, volta um passo. Continua ligado depois de salvar: desligá-lo no mesmo
  // quadro em que a tela sai da pilha fecha o app no Android (react-native-screens 4.26).
  const finished = useRef(false);
  usePreventRemove(!treatment && step > 1, ({ data }) => {
    if (finished.current) navigation.dispatch(data.action);
    else if (!busy) goTo(step - 1);
  });

  const edit = (change: () => void) => {
    change();
    setErrors({});
    setBlocked(false);
  };

  const changedElsewhere = !busy && !!treatment && !!opened && visible(treatment) !== visible(opened);

  const readName = () => {
    const clean = name.trim().replace(/\s+/g, " ");
    // Escrito de outro jeito, mas já na lista: usa o mesmo nome.
    return treatment ? clean : known.find(item => same(item, clean)) ?? clean;
  };

  const next = () => {
    const found: Errors = {};
    if (step === 1 && !readName()) found.name = "Digite o nome do remédio.";
    if (step === 2 && Object.keys(current.timesProblems).length) found.times = current.timesProblems;
    if (Object.keys(found).length) setErrors(found);
    else goTo(step + 1);
  };

  /** Confere o formulário. null = há erros, já na tela. */
  const read = (withKind: AlertKind) => {
    const { now, slots, timesProblems, repetition, daysProblems, duration, end } = schedule(new Date());
    const found: Errors = {};
    const finalName = readName();
    if (!finalName) found.name = "Digite o nome do remédio.";
    // Dois aparelhos podem ter criado o mesmo horário: isso não impede de corrigir o resto.
    if ((!treatment || timesDraft) && Object.keys(timesProblems).length) found.times = timesProblems;
    if (Object.keys(daysProblems).length) found.days = daysProblems;

    const newTimes = !!timesDraft && !sameTimes(slots, saved);
    // Um tratamento já terminado ainda pode ter o nome ou a dose corrigidos.
    const reschedules = !treatment || newTimes || !!daysDraft || !!durationDraft || (withKind !== "none" && !treatment.enabled);
    if (end.problem && (end.total === null || (reschedules && !found.days))) found.duration = end.problem;

    const stockCount = parseCount(stock, 9999);
    const unitCount = parseCount(units, 20);
    if (stockDraft && stockCount === null) found.stock = "Digite um número inteiro, de 0 a 9999.";
    if (tracksStock && !unitCount) found.units = "Digite um número inteiro, de 1 a 20.";

    if ((reschedules || nameDraft !== null) && !Object.keys(found).length) {
      const others = reminders.filter(item => !saved.some(({ id }) => id === item.id) && same(item.name, finalName));
      const twice = others.find(item => slots.some(slot => formatTime(slot) === formatTime(item)) && overlaps(item, item.plan, { ...repetition, endsOn: end.endsOn }, now));
      if (twice) found.repeated = `${finalName} das ${formatTime(twice)} já está na sua lista.`;
    }

    if (Object.keys(found).length) {
      if (!treatment) setStep(found.name ? 1 : found.times ? 2 : LAST_STEP);
      setErrors(found);
      if (found.days || found.stock || found.units) setMore(true);
      return null;
    }

    const change: Partial<ReminderPlan> = {};
    const cleanDose = dose.trim().replace(/\s+/g, " ") || null;
    if (cleanDose !== plan.dose) change.dose = cleanDose;
    if (daysDraft) {
      const { weekdays, everyDays, cycleStart } = repetition;
      if (weekdays !== plan.weekdays) change.weekdays = weekdays;
      if (everyDays !== plan.everyDays || cycleStart !== plan.cycleStart) Object.assign(change, { everyDays, cycleStart });
    }
    if (duration.kind !== "days" && end.endsOn !== plan.endsOn) change.endsOn = end.endsOn;
    // Sem alarme neste aparelho, "notificação" não é uma escolha contra o alarme dos outros.
    if (alarmSupported && withKind !== "none" && (withKind === "alarm") !== plan.alarm) change.alarm = withKind === "alarm";
    if (stockDraft === "" ? hadStock : stockDraft !== null && stockCount !== left) change.stock = stockDraft === "" ? null : stockCount;
    if (tracksStock && unitCount !== plan.units) change.units = unitCount!;

    const enabled = withKind !== "none";
    const input: TreatmentInput = {
      reminders: saved.map(({ id }) => id),
      ...(!treatment || nameDraft !== null ? { name: finalName } : {}),
      ...(enabled === treatment?.enabled ? {} : { enabled }),
      ...(!treatment || newTimes ? { times: slots } : {}),
      ...(Object.keys(change).length ? { plan: change } : {}),
      ...(end.days ? { days: end.days } : {}),
    };
    return { input, slots, repetition, end };
  };

  const save = async (withKind: AlertKind) => {
    if (busy) return;
    const form = read(withKind);
    if (!form) return;
    const { input, slots, repetition, end } = form;
    const withAlert = withKind !== "none";
    setBusy("save");
    try {
      await saveTreatment(input);
      const state = withAlert && canNotify ? await refresh() : null;
      const days = `${scheduleInline(repetition)}${end.endsOn ? `, até ${formatDay(end.endsOn)}` : ""}`;
      showToast({
        message: !state ? "Remédio salvo, sem aviso."
          : end.total === 0 ? `Remédio salvo. O último dia foi ${formatDay(end.endsOn!)}: não há mais avisos.`
          : !state.permission ? "Remédio salvo, mas os avisos estão bloqueados neste aparelho."
          : `Remédio salvo. ${withKind === "alarm" ? "Alarme" : "Aviso"} às ${joinList(slots.map(formatTime))}, ${days.replace(/\.$/, "")}.${
            state.exact === false || (withKind === "alarm" && state.fullScreen === false) ? " Falta liberar o alarme neste aparelho." : ""}`,
      });
      done();
    } catch (error) {
      const { permission } = await refresh();
      if (canNotify && withAlert && !permission) setBlocked(true);
      else showToast({ type: "error", message: errorMessage(error, "Não foi possível salvar o remédio.") });
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!treatment || busy) return;
    const ids = saved.map(({ id }) => id);
    const others = reminders.some(item => !ids.includes(item.id) && same(item.name, treatment.name));
    const sure = await confirm({
      title: "Excluir este remédio?",
      message: `${treatment.name}, às ${joinList(saved.map(formatTime))}. ${ids.length > 1 ? "Os avisos deixam" : "O aviso deixa"} de tocar${
        account ? " em todos os aparelhos desta conta" : ""}.${others ? ` ${treatment.name} com outra dose, outros dias ou outro aviso continua na lista.` : ""} As doses já marcadas não são apagadas.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!sure) return;
    setBusy("delete");
    onRemoving?.();
    try {
      await deleteTreatment(ids);
      showToast({ message: "Remédio excluído." });
      done();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível excluir o remédio.") });
      setBusy(null);
    }
  };

  const done = () => {
    finished.current = true;
    onDone();
  };

  const problem = (message?: string) => message
    ? <Text accessibilityLiveRegion="polite" style={[type.callout, { color: colors.danger.text }]}>{message}</Text>
    : null;

  const explanation = {
    alarm: "Toca como um despertador, mesmo com a tela bloqueada. Você pode parar o som sem marcar a dose.",
    notification: "Toca uma vez e fica na lista de notificações.",
    none: "Fica na lista para você marcar, sem tocar.",
  }[kind];
  const how = canNotify && (
    <View style={styles.group}>
      <Text style={[type.subhead, { color: colors.label }]}>Como avisar?</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Como avisar?" style={styles.chips}>
        {alarmSupported && <Chip label="Alarme em tela cheia" selected={kind === "alarm"} onPress={() => edit(() => setKindDraft("alarm"))} />}
        <Chip label="Notificação comum" selected={kind === "notification"} onPress={() => edit(() => setKindDraft("notification"))} />
        <Chip label="Sem aviso" selected={kind === "none"} onPress={() => edit(() => setKindDraft("none"))} />
      </View>
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
        {explanation}{account && " Vale em todos os aparelhos desta conta."}
      </Text>
    </View>
  );

  const { days, repetition, end } = current;
  const summary = [dose.trim(), describeSchedule(repetition), tracksStock && "Com estoque"].filter(Boolean).join(". ");
  const untold = !treatment && summary === describeSchedule(DEFAULT_PLAN);
  const options = (
    <View style={styles.more}>
      <LinkRow title="Mais opções" icon="settings" detail={untold ? "Dose, dias e estoque" : summary} expanded={more} onPress={() => setMore(!more)} />
      {more && (
        <>
          {!treatment && how}
          <Field
            label="Dose (opcional)" value={dose} maxLength={60} placeholder="1 comprimido" hint="Escreva como está na receita."
            onChangeText={text => edit(() => setDoseDraft(text))}
          />
          <DaysFields
            value={days} problems={errors.days ?? {}} now={current.now} today={opensToday(current.slots, current.now)}
            onChange={change => edit(() => setDaysDraft({ ...daysDraft, ...change }))}
          />
          <View style={styles.group}>
            <Field
              label="Quantos comprimidos tenho (opcional)" value={stock} error={errors.stock} maxLength={4} inputMode="numeric"
              hint="Conte todos os deste remédio. O app desconta o que você marcar e avisa na lista quando estiver acabando."
              onChangeText={text => edit(() => setStockDraft(text.replace(/\D/g, "")))}
            />
            {tracksStock && (
              <Field
                label="Quantos por dose" value={units} error={errors.units} maxLength={2} inputMode="numeric"
                onChangeText={text => edit(() => setUnitsDraft(text.replace(/\D/g, "")))}
              />
            )}
          </View>
        </>
      )}
    </View>
  );

  const times = (
    <TimesEditor
      value={current.times} saved={saved} slots={current.slots} problems={errors.times ?? {}}
      onChange={change => edit(() => setTimesDraft({ ...timesDraft, ...change }))}
    />
  );
  const length = (
    <DurationFields
      creating={!treatment} value={current.duration} problem={errors.duration}
      onChange={change => edit(() => setDurationDraft({ ...durationDraft, ...change }))}
    />
  );
  const endText = end.problem ? null : describeEnd(end);

  const notices = (
    <>
      {blocked && (
        <BlockedNotice message="O remédio ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio na lista sem aviso." onChange={refresh}>
          <Button title="Salvar sem aviso" variant="ghost" onPress={() => save("none")} />
        </BlockedNotice>
      )}
    </>
  );
  const advice = (
    <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
      Use a dose e o horário da sua receita. Em caso de dúvida, pergunte ao médico ou farmacêutico.
    </Text>
  );

  if (treatment) {
    return (
      <Screen bare={beside}>
        {beside && <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>{treatment.name}</Text>}
        {changedElsewhere && (
          <Banner tone="info" title="Este remédio mudou em outro aparelho" message="Confira os dados antes de salvar.">
            <Button title="Entendi" variant="ghost" onPress={() => setOpened(treatment)} />
          </Banner>
        )}
        <Field label="Nome do remédio" value={name} onChangeText={text => edit(() => setNameDraft(text))} error={errors.name} maxLength={100} autoCapitalize="sentences" />
        {times}
        {problem(errors.repeated)}
        <View style={styles.group}>
          {length}
          {current.duration.kind === "days" && endText && <LiveText style={[type.body, { color: colors.label }]}>{endText}</LiveText>}
        </View>
        {how}
        {options}
        <View style={styles.actions}>
          {notices}
          <Button title="Salvar" icon="check" loading={busy === "save"} disabled={busy === "delete"} onPress={() => save(kind)} />
          <Button title="Excluir" icon="trash" variant="danger" accessibilityLabel={`Excluir ${treatment.name}`} loading={busy === "delete"} disabled={busy === "save"} onPress={remove} />
          {advice}
        </View>
      </Screen>
    );
  }

  const firstDose = repetition.everyDays ? nextDoseDay(current.slots, { ...repetition, endsOn: end.endsOn }, current.now) : null;
  const suggestions = known.filter(item => !same(item, name));
  return (
    <Screen
      // Cada passo começa do alto da tela.
      key={step}
      footer={step < LAST_STEP
        ? <Button title="Continuar" style={styles.main} onPress={next} />
        : <Button title="Salvar" style={styles.main} loading={busy === "save"} onPress={() => save(kind)} />}
    >
      <View style={styles.group}>
        <Text accessibilityLiveRegion="polite" style={[type.subhead, { color: colors.accent }]}>Passo {step} de {LAST_STEP}</Text>
        <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
          {["Qual é o remédio?", "Que horas você toma?", "Por quanto tempo?"][step - 1]}
        </Text>
      </View>

      {step === 1 && (
        <>
          <Field
            label="Escreva o nome" value={name} error={errors.name} maxLength={100} autoCapitalize="sentences" returnKeyType="next"
            onChangeText={text => edit(() => setNameDraft(text))} onSubmitEditing={next}
          />
          {suggestions.length > 0 && (
            <Section title="Ou escolha na lista">
              <View style={styles.chips}>
                {suggestions.map(item => (
                  <Button key={item} title={item} variant="secondary" onPress={() => edit(() => setNameDraft(item))} />
                ))}
              </View>
            </Section>
          )}
        </>
      )}

      {step === 2 && times}

      {step === LAST_STEP && (
        <>
          {length}
          <Section title="Está certo?">
            <Card style={styles.review}>
              <Text style={[type.title, { color: colors.label }]}>{readName()}</Text>
              {dose.trim() ? <Text style={[type.body, { color: colors.label }]}>{dose.trim()}</Text> : null}
              {describeTimes(current.slots, repetition).map(line => <Text key={line} style={[type.body, { color: colors.label }]}>{line}</Text>)}
              {firstDose && <Text style={[type.body, { color: colors.label }]}>Primeira dose: {describeDay(firstDose, current.now)}</Text>}
              <LiveText style={[type.body, { color: colors.label }]}>{endText ?? (current.duration.kind === "never" ? "Sem data para acabar" : "")}</LiveText>
              {canNotify && (
                <View style={styles.line}>
                  <Icon name="bell" size={24} color={kind === "none" ? colors.tertiaryLabel : colors.success.text} />
                  <Text style={[type.callout, styles.lineText, { color: colors.secondaryLabel }]}>{explanation}</Text>
                </View>
              )}
            </Card>
          </Section>
          {problem(errors.repeated)}
          {options}
          {notices}
          {advice}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  group: { gap: spacing.sm },
  main: { minHeight: 60 },
  more: { gap: spacing.xl },
  review: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, marginTop: spacing.xs },
  lineText: { flex: 1 },
  actions: { gap: spacing.md },
});
