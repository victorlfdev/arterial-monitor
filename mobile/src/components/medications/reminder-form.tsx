import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { errorMessage, formatTime } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import {
  formatDay, joinList, maskDate, parseCount, parseDate, readTime, two, weekdaysInline, type TimeErrors, type TimeText,
} from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { TimeFields } from "@/components/settings/time-fields";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { useStockLeft } from "@/components/settings/use-stock-left";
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
import { ALL_WEEKDAYS, DEFAULT_PLAN, describeWeekdays, hasWeekday, nextOccurrence, toggleWeekday, WEEK_ORDER } from "@/lib/schedule";
import { isAlarmSupported } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder, ReminderPlan } from "@/types";

/** Na lista de nomes, "Outro" não é um remédio. */
const OTHER = "Outro";
const PRESETS = [{ hour: 8, label: "De manhã, 08:00" }, { hour: 12, label: "No almoço, 12:00" }, { hour: 20, label: "À noite, 20:00" }];
const MAX_TIMES = 6;
const LAST_STEP = 3;
const same = (a: string, b: string) => comparableName(a) === comparableName(b);

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const EMPTY_TIME: TimeText = { hour: "", minute: "" };

/** Com alarme em tela cheia, com notificação comum ou sem aviso nenhum. */
type AlertKind = "alarm" | "notification" | "none";

interface Errors { name?: string; times?: TimeErrors[]; choice?: string; repeated?: string; weekdays?: string; endsOn?: string; stock?: string; units?: string }

/** O que a pessoa vê e pode mudar nesta tela. `since` e `stockAt` são calculados. */
const visible = ({ name, hour, minute, enabled, plan }: MedicationReminder) =>
  JSON.stringify([name, hour, minute, enabled, plan.dose, plan.weekdays, plan.endsOn, plan.alarm, plan.stock, plan.units]);

interface ReminderFormProps {
  /** Sem ele, cadastra um novo, em três passos. */
  reminder?: MedicationReminder;
  /** Já gravado: hora de sair da tela. */
  onDone: () => void;
  /** Vai excluir: o remédio some da lista antes de a tela fechar. */
  onRemoving?: () => void;
  /** Ao lado da lista, em vez de em uma tela só sua. */
  beside?: boolean;
  /** Avisa se há algo digitado e não salvo. */
  onDirty?: (dirty: boolean) => void;
}

export function ReminderForm({ reminder, onDone, onRemoving, beside = false, onDirty }: ReminderFormProps) {
  const colors = useAppColors();
  const type = useType();
  const navigation = useNavigation();
  const { account, medications, reminders, saveReminder, deleteReminder } = useAppStore();
  const { refresh } = useReminderState();
  const stockLeft = useStockLeft();
  const alarmSupported = isAlarmSupported();
  const known = medications.filter(name => !same(name, OTHER));
  const plan: ReminderPlan = reminder?.plan ?? DEFAULT_PLAN;

  const [step, setStep] = useState(1);
  // Só o que a pessoa mexeu fica no rascunho. O resto mostra o remédio como ele está agora: outro
  // aparelho pode mudá-lo com esta tela aberta, e salvar não pode desfazer isso sem ela ver.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  /** Horários prontos escolhidos, só ao criar. */
  const [presets, setPresets] = useState<number[]>([]);
  /** Horários digitados. Mais de um só ao criar: cada um vira um lembrete. */
  const [timesDraft, setTimesDraft] = useState<TimeText[] | null>(null);
  const [kindDraft, setKindDraft] = useState<AlertKind | null>(null);
  const [doseDraft, setDoseDraft] = useState<string | null>(null);
  const [weekdaysDraft, setWeekdaysDraft] = useState<number | null>(null);
  /** Texto da data, ou "never" para não ter fim. */
  const [endDraft, setEndDraft] = useState<string | null>(null);
  const [stockDraft, setStockDraft] = useState<string | null>(null);
  const [unitsDraft, setUnitsDraft] = useState<string | null>(null);
  const [opened, setOpened] = useState(reminder);
  const [more, setMore] = useState(plan.stock !== null);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [blocked, setBlocked] = useState(false);
  /** Horários já gravados quando um dos seguintes falhou. */
  const [partial, setPartial] = useState<{ saved: string[]; message: string | null } | null>(null);

  const name = nameDraft ?? reminder?.name ?? "";
  const typed = timesDraft ?? (reminder ? [{ hour: two(reminder.hour), minute: two(reminder.minute) }] : []);
  const savedKind: AlertKind = reminder && !reminder.enabled ? "none" : plan.alarm && alarmSupported ? "alarm" : "notification";
  const kind = kindDraft ?? savedKind;
  const dose = doseDraft ?? plan.dose ?? "";
  const weekdays = weekdaysDraft ?? plan.weekdays;
  const end = endDraft ?? (plan.endsOn ? formatDay(plan.endsOn) : "never");
  const left = reminder ? stockLeft.get(reminder.key) : undefined;
  const stock = stockDraft ?? (left === undefined ? "" : String(left));
  const units = unitsDraft ?? String(plan.units);
  const tracksStock = stockDraft === null ? plan.stock !== null : stockDraft !== "";
  const several = presets.length + typed.length > 1;

  const dirty = [nameDraft, timesDraft, kindDraft, doseDraft, weekdaysDraft, endDraft, stockDraft, unitsDraft].some(draft => draft !== null);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);

  const goTo = (next: number) => {
    setErrors({});
    setBlocked(false);
    setStep(next);
  };

  // Voltar, no meio do cadastro, volta um passo. Continua ligado depois de salvar: desligá-lo no mesmo
  // quadro em que a tela sai da pilha fecha o app no Android (react-native-screens 4.26).
  const finished = useRef(false);
  usePreventRemove(!reminder && step > 1, ({ data }) => {
    if (finished.current) navigation.dispatch(data.action);
    else if (!busy) goTo(step - 1);
  });

  const edit = (change: () => void) => {
    change();
    setErrors({});
    setBlocked(false);
  };
  const setTime = (index: number, value: TimeText) => edit(() => setTimesDraft(typed.map((item, at) => (at === index ? value : item))));

  const changedElsewhere = !busy && !!reminder && !!opened && visible(reminder) !== visible(opened);

  const readName = () => {
    const clean = name.trim().replace(/\s+/g, " ");
    // Escrito de outro jeito, mas já na lista: usa o mesmo nome.
    return reminder ? clean : known.find(item => same(item, clean)) ?? clean;
  };
  const readTimes = () => {
    const found: Errors = {};
    const slots = typed.map(readTime);
    if (slots.some(slot => !slot.time)) found.times = slots.map(slot => slot.errors);
    const valid = [...presets.map(hour => ({ hour, minute: 0 })), ...slots.flatMap(slot => (slot.time ? [slot.time] : []))]
      .sort((a, b) => a.hour - b.hour || a.minute - b.minute);
    if (!presets.length && !typed.length) found.choice = "Escolha pelo menos um horário.";
    const at = valid.map(formatTime);
    const twice = at.find((time, index) => at.indexOf(time) !== index);
    if (twice) found.choice = `O horário ${twice} está repetido.`;
    return { found, valid };
  };

  const next = () => {
    const found: Errors = step === 1 ? (readName() ? {} : { name: "Digite o nome do remédio." }) : readTimes().found;
    if (Object.keys(found).length) setErrors(found);
    else goTo(step + 1);
  };

  /** Confere o formulário. null = há erros, já na tela. */
  const read = (withKind: AlertKind) => {
    const { found, valid } = readTimes();
    const finalName = readName();
    if (!finalName) found.name = "Digite o nome do remédio.";

    const endsOn = end === "never" ? null : parseDate(end);
    if (!weekdays) found.weekdays = "Escolha pelo menos um dia.";
    if (end !== "never" && !endsOn) found.endsOn = "Digite uma data que exista, como 31/12/2027.";
    const now = new Date();
    // Um tratamento já terminado ainda pode ter o nome ou a dose corrigidos.
    const reschedules = !reminder || weekdaysDraft !== null || endDraft !== null || timesDraft !== null || (withKind !== "none" && !reminder.enabled);
    if (reschedules && endsOn && weekdays && !found.times
      && valid.some(time => !nextOccurrence({ ...time, plan: { weekdays, endsOn } }, now))) {
      found.endsOn = "Até essa data não há mais nenhum dia e horário deste remédio.";
    }

    const stockCount = parseCount(stock, 9999);
    const unitCount = parseCount(units, 20);
    if (!several && stockDraft && stockCount === null) found.stock = "Digite um número inteiro, de 0 a 9999.";
    if (!several && tracksStock && !unitCount) found.units = "Digite um número inteiro, de 1 a 20.";

    if (finalName && weekdays && !found.times) {
      const at = valid.map(formatTime);
      const existing = reminders.find(item => item.id !== reminder?.id && same(item.name, finalName) && at.includes(formatTime(item))
        && (item.plan.weekdays & weekdays) !== 0 && !(item.plan.endsOn && !nextOccurrence(item, now)));
      if (existing) found.repeated = `${finalName} das ${formatTime(existing)} já está na sua lista.`;
    }

    if (Object.keys(found).length) {
      if (!reminder) setStep(found.name ? 1 : found.times || found.choice ? 2 : LAST_STEP);
      setErrors(found);
      if (found.weekdays || found.endsOn || found.stock || found.units) setMore(true);
      return null;
    }

    const change: Partial<ReminderPlan> = {};
    const cleanDose = dose.trim().replace(/\s+/g, " ") || null;
    if (cleanDose !== plan.dose) change.dose = cleanDose;
    if (weekdays !== plan.weekdays) change.weekdays = weekdays;
    if (endsOn !== plan.endsOn) change.endsOn = endsOn;
    // Sem alarme neste aparelho, "notificação" não é uma escolha contra o alarme dos outros.
    if (alarmSupported && withKind !== "none" && (withKind === "alarm") !== plan.alarm) change.alarm = withKind === "alarm";
    if (!several) {
      if (stockDraft === "" ? plan.stock !== null : stockDraft !== null && stockCount !== left) change.stock = stockDraft === "" ? null : stockCount;
      if (tracksStock && unitCount !== plan.units) change.units = unitCount!;
    }
    return { name: finalName, slots: valid, endsOn, change: Object.keys(change).length ? change : undefined };
  };

  const save = async (withKind: AlertKind) => {
    if (busy) return;
    const form = read(withKind);
    if (!form) return;
    const { slots, endsOn, change } = form;
    const withAlert = withKind !== "none";
    const owner = useAppStore.getState().dataOwner;
    const saved: string[] = [];
    setBusy("save");
    setPartial(null);
    try {
      if (reminder) {
        await saveReminder({
          id: reminder.id, ...(nameDraft !== null ? { name: form.name } : {}), ...(timesDraft ? slots[0] : {}),
          ...(withAlert === reminder.enabled ? {} : { enabled: withAlert }), ...(change ? { plan: change } : {}),
        });
      } else {
        for (const time of slots) {
          // Trocou de conta no meio: os horários que faltam não são da outra pessoa.
          if (useAppStore.getState().dataOwner !== owner) return;
          await saveReminder({ name: form.name, ...time, enabled: withAlert, ...(change ? { plan: change } : {}) });
          saved.push(formatTime(time));
        }
      }
      const state = withAlert && canNotify ? await refresh() : null;
      const days = `${weekdaysInline(weekdays)}${endsOn ? `, até ${formatDay(endsOn)}` : ""}`;
      const over = !!endsOn && !slots.some(time => nextOccurrence({ ...time, plan: { weekdays, endsOn } }, new Date()));
      showToast({
        message: !state ? "Remédio salvo, sem aviso."
          : over ? `Remédio salvo. O último dia foi ${formatDay(endsOn!)}: não há mais avisos.`
          : !state.permission ? "Remédio salvo, mas os avisos estão bloqueados neste aparelho."
          : `Remédio salvo. ${withKind === "alarm" ? "Alarme" : "Aviso"} às ${joinList(slots.map(formatTime))}, ${days}.${
            state.exact === false || (withKind === "alarm" && state.fullScreen === false) ? " Falta liberar o alarme neste aparelho." : ""}`,
      });
      done();
    } catch (error) {
      // Os que já foram gravados saem do formulário: tentar de novo não pode repeti-los.
      if (saved.length) {
        setPresets([]);
        setTimesDraft(slots.slice(saved.length).map(({ hour, minute }) => ({ hour: two(hour), minute: two(minute) })));
      }
      const { permission } = await refresh();
      const denied = canNotify && withAlert && !permission;
      const message = errorMessage(error, "Não foi possível salvar o remédio.");
      if (denied) setBlocked(true);
      if (saved.length) setPartial({ saved, message: denied ? null : message });
      else if (!denied) showToast({ type: "error", message });
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!reminder || busy) return;
    const others = reminders.some(item => item.id !== reminder.id && same(item.name, reminder.name));
    const sure = await confirm({
      title: "Excluir este remédio?",
      message: `${reminder.name}, às ${formatTime(reminder)}. O aviso deixa de tocar${account ? " em todos os aparelhos desta conta" : ""}.${
        others ? " Os outros horários dele continuam." : ""} As doses já marcadas não são apagadas.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!sure) return;
    setBusy("delete");
    onRemoving?.();
    try {
      await deleteReminder(reminder.id);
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
    alarm: "Toca como um despertador, mesmo com a tela bloqueada. Você pode calar o som sem marcar a dose.",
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

  const summary = [
    dose.trim(), describeWeekdays(weekdays), end !== "never" && parseDate(end) && `Até ${end}`, tracksStock && !several && "Com estoque",
  ].filter(Boolean).join(". ");

  const options = (
    <View style={styles.more}>
      <LinkRow
        title="Mais opções" icon="settings" detail={reminder || summary !== describeWeekdays(ALL_WEEKDAYS) ? summary : "Dose, dias da semana e estoque"}
        expanded={more} onPress={() => setMore(!more)}
      />
      {more && (
        <>
          {!reminder && how}
          <Field
            label="Dose (opcional)" value={dose} maxLength={60} placeholder="1 comprimido" hint="Escreva como está na receita."
            onChangeText={text => edit(() => setDoseDraft(text))}
          />

          <View style={styles.group}>
            <Text style={[type.subhead, { color: colors.label }]}>Em quais dias?</Text>
            <View style={styles.chips}>
              <Chip role="checkbox" label="Todos os dias" selected={weekdays === ALL_WEEKDAYS} onPress={() => edit(() => setWeekdaysDraft(ALL_WEEKDAYS))} />
              {WEEK_ORDER.map(index => (
                <Chip
                  key={index} role="checkbox" label={WEEKDAYS[index]}
                  // Partindo de todos os dias, tocar em um deles escolhe só ele.
                  selected={weekdays !== ALL_WEEKDAYS && hasWeekday(weekdays, index)}
                  onPress={() => edit(() => setWeekdaysDraft(toggleWeekday(weekdays === ALL_WEEKDAYS ? 0 : weekdays, index)))}
                />
              ))}
            </View>
            {problem(errors.weekdays)}
          </View>

          <View style={styles.group}>
            <Text style={[type.subhead, { color: colors.label }]}>Até quando?</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Até quando?" style={styles.chips}>
              <Chip label="Sem data para acabar" selected={end === "never"} onPress={() => edit(() => setEndDraft("never"))} />
              <Chip label="Tem um último dia" selected={end !== "never"} onPress={() => edit(() => setEndDraft(end === "never" ? "" : end))} />
            </View>
            {end !== "never" && (
              <Field
                label="Último dia" value={end} error={errors.endsOn} hint="O aviso ainda toca nesse dia." placeholder="dd/mm/aaaa" maxLength={10} inputMode="numeric"
                onChangeText={text => edit(() => setEndDraft(maskDate(text)))}
              />
            )}
          </View>

          {several ? (
            <Text style={[type.callout, { color: colors.secondaryLabel }]}>
              O estoque é contado por horário. Depois de salvar, toque em cada um na lista para informar o dele.
            </Text>
          ) : (
            <View style={styles.group}>
              <Field
                label="Quantos comprimidos tenho (opcional)" value={stock} error={errors.stock} maxLength={4} inputMode="numeric"
                hint="O app desconta o que você marcar e avisa na lista quando estiver acabando. Conte só os deste horário."
                onChangeText={text => edit(() => setStockDraft(text.replace(/\D/g, "")))}
              />
              {tracksStock && (
                <Field
                  label="Quantos por dose" value={units} error={errors.units} maxLength={2} inputMode="numeric"
                  onChangeText={text => edit(() => setUnitsDraft(text.replace(/\D/g, "")))}
                />
              )}
            </View>
          )}
        </>
      )}
    </View>
  );

  const notices = (
    <>
      {partial && (
        <Banner
          tone="attention"
          title="Só uma parte foi salva"
          message={`Salvo: ${joinList(partial.saved)}. Falta salvar o que ficou na tela.${partial.message ? ` ${partial.message}` : ""}`}
        />
      )}
      {blocked && (
        <BlockedNotice message={`${partial ? "O que falta" : "O remédio"} ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio na lista sem aviso.`} onChange={refresh}>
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

  if (reminder) {
    return (
      <Screen bare={beside}>
        {beside && <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>{reminder.name}</Text>}
        {changedElsewhere && (
          <Banner tone="info" title="Este remédio mudou em outro aparelho" message="Confira os dados antes de salvar.">
            <Button title="Entendi" variant="ghost" onPress={() => setOpened(reminder)} />
          </Banner>
        )}
        <Field label="Nome do remédio" value={name} onChangeText={text => edit(() => setNameDraft(text))} error={errors.name} maxLength={100} autoCapitalize="sentences" />
        <View style={styles.group}>
          <TimeFields value={typed[0]} errors={errors.times?.[0]} onChange={value => setTime(0, value)} />
          {problem(errors.repeated)}
        </View>
        {how}
        {options}
        <View style={styles.actions}>
          {notices}
          <Button title="Salvar" icon="check" loading={busy === "save"} disabled={busy === "delete"} onPress={() => save(kind)} />
          <Button title="Excluir" icon="trash" variant="danger" accessibilityLabel={`Excluir ${reminder.name}`} loading={busy === "delete"} disabled={busy === "save"} onPress={remove} />
          {advice}
        </View>
      </Screen>
    );
  }

  const suggestions = known.filter(item => !same(item, name));
  const { valid } = readTimes();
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
          {["Qual é o remédio?", "Que horas você toma?", "Está certo?"][step - 1]}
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

      {step === 2 && (
        <View style={styles.times}>
          {PRESETS.map(({ hour, label }) => {
            const selected = presets.includes(hour);
            return (
              <Button
                key={hour} title={label} role="checkbox" checked={selected} icon={selected ? "check" : undefined} variant={selected ? "primary" : "secondary"} style={styles.main}
                disabled={!selected && presets.length + typed.length >= MAX_TIMES}
                onPress={() => edit(() => setPresets(selected ? presets.filter(item => item !== hour) : [...presets, hour]))}
              />
            );
          })}
          {typed.map((time, index) => (
            <View key={index} style={styles.group}>
              <TimeFields value={time} errors={errors.times?.[index]} which={typed.length > 1 ? `outro horário ${index + 1}` : undefined} onChange={value => setTime(index, value)} />
              <Button
                title="Tirar este horário" variant="ghost" style={styles.link} accessibilityLabel={typed.length > 1 ? `Tirar outro horário ${index + 1}` : undefined}
                onPress={() => edit(() => setTimesDraft(typed.filter((_, at) => at !== index)))}
              />
            </View>
          ))}
          {presets.length + typed.length < MAX_TIMES && (
            <Button title="Outro horário" icon="add" variant="secondary" style={styles.main} onPress={() => edit(() => setTimesDraft([...typed, EMPTY_TIME]))} />
          )}
          {problem(errors.choice)}
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>Pode marcar mais de um.</Text>
        </View>
      )}

      {step === LAST_STEP && (
        <>
          <Card style={styles.review}>
            <Text style={[type.title, { color: colors.label }]}>{readName()}</Text>
            {dose.trim() ? <Text style={[type.body, { color: colors.label }]}>{dose.trim()}</Text> : null}
            <Text style={[type.body, { color: colors.label }]}>{describeWeekdays(weekdays)}, às {joinList(valid.map(formatTime))}</Text>
            {canNotify && (
              <View style={styles.line}>
                <Icon name="bell" size={24} color={kind === "none" ? colors.tertiaryLabel : colors.success.text} />
                <Text style={[type.callout, styles.lineText, { color: colors.secondaryLabel }]}>{explanation}</Text>
              </View>
            )}
          </Card>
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
  times: { gap: spacing.md },
  main: { minHeight: 60 },
  link: { alignSelf: "flex-start", paddingHorizontal: 0 },
  more: { gap: spacing.xl },
  review: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, marginTop: spacing.xs },
  lineText: { flex: 1 },
  actions: { gap: spacing.md },
});
