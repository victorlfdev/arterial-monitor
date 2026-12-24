import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { useOwnerChanged } from "@/components/use-owner-changed";
import { confirm } from "@/lib/confirm";
import { comparableName } from "@/lib/names";
import { ALL_WEEKDAYS, DEFAULT_PLAN, describeWeekdays, hasWeekday, nextOccurrence, toggleWeekday, WEEK_ORDER } from "@/lib/schedule";
import { isAlarmSupported } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder, ReminderPlan } from "@/types";

const OTHER = "Outro";
const SHORTCUTS = [8, 12, 20];
const MAX_TIMES = 6;
const same = (a: string, b: string) => comparableName(a) === comparableName(b);

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const EMPTY_TIME: TimeText = { hour: "", minute: "" };

/** Com alarme em tela cheia, com notificação comum ou sem aviso nenhum. */
type AlertKind = "alarm" | "notification" | "none";

interface Errors { name?: string; times?: TimeErrors[]; repeated?: string; weekdays?: string; endsOn?: string; stock?: string; units?: string }

/** O que a pessoa vê e pode mudar nesta tela. `since` e `stockAt` são calculados. */
const visible = ({ name, hour, minute, enabled, plan }: MedicationReminder) =>
  JSON.stringify([name, hour, minute, enabled, plan.dose, plan.weekdays, plan.endsOn, plan.alarm, plan.stock, plan.units]);

export default function ReminderScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const reminders = useAppStore(state => state.reminders);
  const loading = useAppStore(state => state.loading);
  const router = useRouter();
  const owner = useAppStore(state => state.dataOwner);
  const changed = useOwnerChanged(params.id);
  const reminder = params.id && !changed ? reminders.find(item => String(item.id) === params.id) : undefined;
  /** Excluir some com o lembrete antes de a tela fechar. */
  const [leaving, setLeaving] = useState(false);

  if (params.id && !reminder) {
    if (loading || leaving) return <Screen>{null}</Screen>;
    return (
      <Screen>
        <EmptyState
          icon="pill"
          title="Lembrete não encontrado"
          message="Ele pode ter sido excluído."
          action={{ label: "Ver remédios", onPress: () => router.dismissTo("/(profile)/medications") }}
        />
      </Screen>
    );
  }
  return <ReminderForm key={`${owner}-${params.id ?? "new"}`} reminder={reminder} onLeave={() => setLeaving(true)} />;
}

function ReminderForm({ reminder, onLeave }: { reminder?: MedicationReminder; onLeave: () => void }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const { account, medications, reminders, saveReminder, deleteReminder } = useAppStore();
  const { refresh } = useReminderState();
  const stockLeft = useStockLeft();
  const alarmSupported = isAlarmSupported();
  const known = medications.filter(name => !same(name, OTHER));
  const plan: ReminderPlan = reminder?.plan ?? DEFAULT_PLAN;

  // Só o que a pessoa mexeu fica no rascunho. O resto mostra o lembrete como ele está agora: outro
  // aparelho pode mudá-lo com esta tela aberta, e salvar não pode desfazer isso sem ela ver.
  const [nameDraft, setNameDraft] = useState<{ choice: string; custom: string } | null>(null);
  /** Mais de um só ao criar: cada horário vira um lembrete. */
  const [timesDraft, setTimesDraft] = useState<TimeText[] | null>(null);
  const [kindDraft, setKindDraft] = useState<AlertKind | null>(null);
  const [doseDraft, setDoseDraft] = useState<string | null>(null);
  const [weekdaysDraft, setWeekdaysDraft] = useState<number | null>(null);
  /** Texto da data, ou "never" para não ter fim. */
  const [endDraft, setEndDraft] = useState<string | null>(null);
  const [stockDraft, setStockDraft] = useState<string | null>(null);
  const [unitsDraft, setUnitsDraft] = useState<string | null>(null);
  const [opened, setOpened] = useState(reminder);
  const [more, setMore] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [blocked, setBlocked] = useState(false);
  /** Horários já gravados quando um dos seguintes falhou. */
  const [partial, setPartial] = useState<{ saved: string[]; message: string | null } | null>(null);

  const savedChoice = reminder ? known.find(name => same(name, reminder.name)) ?? OTHER : null;
  const choice = nameDraft?.choice ?? savedChoice;
  const custom = nameDraft?.custom ?? (savedChoice === OTHER && reminder ? reminder.name : "");
  const times = timesDraft ?? [reminder ? { hour: two(reminder.hour), minute: two(reminder.minute) } : EMPTY_TIME];
  const savedKind: AlertKind = reminder && !reminder.enabled ? "none" : plan.alarm && alarmSupported ? "alarm" : "notification";
  const kind = kindDraft ?? savedKind;
  const dose = doseDraft ?? plan.dose ?? "";
  const weekdays = weekdaysDraft ?? plan.weekdays;
  const end = endDraft ?? (plan.endsOn ? formatDay(plan.endsOn) : "never");
  const left = reminder ? stockLeft.get(reminder.key) : undefined;
  const stock = stockDraft ?? (left === undefined ? "" : String(left));
  const units = unitsDraft ?? String(plan.units);
  const tracksStock = stockDraft === null ? plan.stock !== null : stockDraft !== "";
  const several = times.length > 1;

  const edit = (change: () => void) => {
    change();
    setErrors({});
    setBlocked(false);
  };
  const setTime = (index: number, value: TimeText) => edit(() => setTimesDraft(times.map((item, at) => (at === index ? value : item))));

  const changedElsewhere = !busy && !!reminder && !!opened && visible(reminder) !== visible(opened);

  /** Confere o formulário. null = há erros, já na tela. */
  const read = (withKind: AlertKind) => {
    const found: Errors = {};
    const name = (choice === OTHER ? custom : choice ?? "").trim().replace(/\s+/g, " ");
    if (!name) found.name = choice === OTHER ? "Digite o nome do remédio." : "Escolha o remédio.";

    const slots = times.map(readTime);
    if (slots.some(slot => !slot.time)) found.times = slots.map(slot => slot.errors);
    const valid = slots.flatMap(slot => (slot.time ? [slot.time] : []));

    const endsOn = end === "never" ? null : parseDate(end);
    if (!weekdays) found.weekdays = "Escolha pelo menos um dia.";
    if (end !== "never" && !endsOn) found.endsOn = "Digite uma data que exista, como 31/12/2027.";
    const now = new Date();
    // Um tratamento já terminado ainda pode ter o nome ou a dose corrigidos.
    const reschedules = !reminder || weekdaysDraft !== null || endDraft !== null || timesDraft !== null || (withKind !== "none" && !reminder.enabled);
    if (reschedules && endsOn && weekdays && valid.length === times.length
      && valid.some(time => !nextOccurrence({ ...time, plan: { weekdays, endsOn } }, now))) {
      found.endsOn = "Até essa data não há mais nenhum dia e horário deste lembrete.";
    }

    const stockCount = parseCount(stock, 9999);
    const unitCount = parseCount(units, 20);
    if (!several && stockDraft && stockCount === null) found.stock = "Digite um número inteiro, de 0 a 9999.";
    if (!several && tracksStock && !unitCount) found.units = "Digite um número inteiro, de 1 a 20.";

    if (name && weekdays && !found.times) {
      const at = valid.map(formatTime);
      const twice = at.find((time, index) => at.indexOf(time) !== index);
      const existing = reminders.find(item => item.id !== reminder?.id && same(item.name, name) && at.includes(formatTime(item))
        && (item.plan.weekdays & weekdays) !== 0 && !(item.plan.endsOn && !nextOccurrence(item, now)));
      if (twice) found.repeated = `O horário ${twice} está repetido.`;
      else if (existing) found.repeated = `Já existe um lembrete de ${name} às ${formatTime(existing)}.`;
    }

    if (Object.keys(found).length) {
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
    return { name, slots: valid, endsOn, change: Object.keys(change).length ? change : undefined };
  };

  const save = async (withKind: AlertKind) => {
    if (busy) return;
    const form = read(withKind);
    if (!form) return;
    const { name, slots, endsOn, change } = form;
    const withAlert = withKind !== "none";
    const owner = useAppStore.getState().dataOwner;
    const saved: string[] = [];
    setBusy("save");
    setPartial(null);
    try {
      if (reminder) {
        await saveReminder({
          id: reminder.id, ...(nameDraft ? { name } : {}), ...(timesDraft ? slots[0] : {}),
          ...(withAlert === reminder.enabled ? {} : { enabled: withAlert }), ...(change ? { plan: change } : {}),
        });
      } else {
        for (const time of slots) {
          // Trocou de conta no meio: os horários que faltam não são da outra pessoa.
          if (useAppStore.getState().dataOwner !== owner) return;
          await saveReminder({ name, ...time, enabled: withAlert, ...(change ? { plan: change } : {}) });
          saved.push(formatTime(time));
        }
      }
      const state = withAlert && canNotify ? await refresh() : null;
      const what = slots.length > 1 ? "Lembretes salvos" : "Lembrete salvo";
      const days = `${weekdaysInline(weekdays)}${endsOn ? `, até ${formatDay(endsOn)}` : ""}`;
      const over = !!endsOn && !slots.some(time => nextOccurrence({ ...time, plan: { weekdays, endsOn } }, new Date()));
      showToast({
        message: !state ? "Remédio salvo, sem aviso."
          : over ? `${what}. O último dia foi ${formatDay(endsOn!)}: não há mais avisos.`
          : !state.permission ? `${what}, mas os avisos estão bloqueados neste aparelho.`
          : `${what}. ${withKind === "alarm" ? "Alarme" : "Aviso"} às ${joinList(slots.map(formatTime))}, ${days}.${
            state.exact === false || (withKind === "alarm" && state.fullScreen === false) ? " Falta liberar o alarme neste aparelho." : ""}`,
      });
      leave();
    } catch (error) {
      // Os que já foram gravados saem do formulário: tentar de novo não pode repeti-los.
      if (saved.length) setTimesDraft(slots.slice(saved.length).map(({ hour, minute }) => ({ hour: two(hour), minute: two(minute) })));
      const { permission } = await refresh();
      const denied = canNotify && withAlert && !permission;
      const message = errorMessage(error, "Não foi possível salvar o lembrete.");
      if (denied) setBlocked(true);
      if (saved.length) setPartial({ saved, message: denied ? null : message });
      else if (!denied) showToast({ type: "error", message });
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!reminder || busy) return;
    const sure = await confirm({
      title: "Excluir este lembrete?",
      message: `${reminder.name}, às ${formatTime(reminder)}. O aviso deixa de tocar${account ? " em todos os aparelhos desta conta" : ""}. As doses já marcadas continuam contando nas conquistas.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!sure) return;
    setBusy("delete");
    onLeave();
    try {
      await deleteReminder(reminder.id);
      showToast({ message: "Lembrete excluído." });
      leave();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível excluir o lembrete.") });
      setBusy(null);
    }
  };

  const leave = () => router.dismissTo("/(profile)/medications");

  const problem = (message?: string) => message
    ? <Text accessibilityLiveRegion="polite" style={[type.footnote, { color: colors.danger.text }]}>{message}</Text>
    : null;

  const summary = [
    dose.trim(), describeWeekdays(weekdays), end !== "never" && parseDate(end) && `Até ${end}`, tracksStock && !several && "Com estoque",
  ].filter(Boolean).join(". ");

  return (
    <Screen>
      {changedElsewhere && (
        <Banner tone="info" title="Este lembrete mudou em outro aparelho" message="Confira os dados antes de salvar.">
          <Button title="Entendi" variant="ghost" onPress={() => setOpened(reminder)} />
        </Banner>
      )}
      <Section title="Qual remédio?">
        <View accessibilityRole="radiogroup" accessibilityLabel="Remédio" style={styles.chips}>
          {[...known, OTHER].map(name => (
            <Chip key={name} label={name} selected={choice === name} onPress={() => edit(() => setNameDraft({ choice: name, custom }))} />
          ))}
        </View>
        {choice === OTHER
          ? <Field label="Nome do remédio" value={custom} onChangeText={text => edit(() => setNameDraft({ choice: OTHER, custom: text }))} error={errors.name} maxLength={100} autoCapitalize="sentences" />
          : problem(errors.name)}
      </Section>

      <Section title={several ? "Quais horários?" : "Que horas?"}>
        {!several && (
          <View accessibilityRole="radiogroup" accessibilityLabel="Horários comuns" style={styles.chips}>
            {SHORTCUTS.map(value => (
              <Chip
                key={value}
                label={`${value}h`}
                selected={parseCount(times[0].hour, 23) === value && parseCount(times[0].minute, 59) === 0}
                onPress={() => setTime(0, { hour: two(value), minute: "00" })}
              />
            ))}
          </View>
        )}
        {times.map((time, index) => (
          <View key={index} style={styles.slot}>
            {several && <Text style={[type.headline, { color: colors.label }]}>{index + 1}º horário</Text>}
            <TimeFields value={time} errors={errors.times?.[index]} which={several ? `${index + 1}º horário` : undefined} onChange={value => setTime(index, value)} />
            {several && (
              <Button
                title="Remover horário" variant="ghost" style={styles.link} accessibilityLabel={`Remover ${index + 1}º horário`}
                onPress={() => edit(() => setTimesDraft(times.filter((_, at) => at !== index)))}
              />
            )}
          </View>
        ))}
        {problem(errors.repeated)}
        {!reminder && times.length < MAX_TIMES && (
          <Button title="Adicionar outro horário" icon="add" variant="ghost" style={styles.link} onPress={() => edit(() => setTimesDraft([...times, EMPTY_TIME]))} />
        )}
      </Section>

      {canNotify && (
        <Section title="Como avisar?">
          <View accessibilityRole="radiogroup" accessibilityLabel="Como avisar?" style={styles.chips}>
            {alarmSupported && <Chip label="Alarme em tela cheia" selected={kind === "alarm"} onPress={() => edit(() => setKindDraft("alarm"))} />}
            <Chip label="Notificação comum" selected={kind === "notification"} onPress={() => edit(() => setKindDraft("notification"))} />
            <Chip label="Sem aviso" selected={kind === "none"} onPress={() => edit(() => setKindDraft("none"))} />
          </View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            {{
              alarm: "Toca como um despertador, mesmo com a tela bloqueada. Você pode calar o som sem marcar a dose.",
              notification: "Toca uma vez e fica na lista de notificações.",
              none: "O remédio fica na lista para você marcar, sem tocar.",
            }[kind]}
            {account && " Vale em todos os aparelhos desta conta."}
          </Text>
        </Section>
      )}

      <View style={styles.more}>
        <LinkRow title="Mais opções" detail={summary} expanded={more} onPress={() => setMore(!more)} />
        {more && (
          <>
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
                  label="Último dia" value={end} error={errors.endsOn} hint="O lembrete ainda vale nesse dia." placeholder="dd/mm/aaaa" maxLength={10} inputMode="numeric"
                  onChangeText={text => edit(() => setEndDraft(maskDate(text)))}
                />
              )}
            </View>

            <View style={styles.group}>
              {several ? (
                <Text style={[type.callout, { color: colors.secondaryLabel }]}>
                  O estoque é contado por horário. Depois de salvar, abra cada lembrete para informar o dele.
                </Text>
              ) : (
                <>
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
                </>
              )}
            </View>
          </>
        )}
      </View>

      <View style={styles.actions}>
        {partial && (
          <Banner
            tone="attention"
            title="Só uma parte foi salva"
            message={`Salvo: ${joinList(partial.saved)}. Falta salvar o que ficou na tela.${partial.message ? ` ${partial.message}` : ""}`}
          />
        )}
        {blocked && (
          <BlockedNotice message={`${partial ? "O que falta" : "O lembrete"} ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio na lista sem aviso.`} onChange={refresh}>
            <Button title="Salvar sem aviso" variant="ghost" onPress={() => save("none")} />
          </BlockedNotice>
        )}
        <Button title="Salvar" loading={busy === "save"} disabled={busy === "delete"} onPress={() => save(kind)} />
        {reminder && (
          <Button title="Excluir lembrete" icon="trash" variant="danger" loading={busy === "delete"} disabled={busy === "save"} onPress={remove} />
        )}
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          Use a dose e o horário da sua receita. Em caso de dúvida, pergunte ao médico ou farmacêutico.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  slot: { gap: spacing.sm, marginTop: spacing.sm },
  link: { alignSelf: "flex-start", paddingHorizontal: 0 },
  more: { gap: spacing.xl },
  group: { gap: spacing.sm },
  actions: { gap: spacing.md },
});
