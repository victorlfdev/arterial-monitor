import React, { useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { errorMessage, formatTime } from "@/components/settings/format";
import { Screen } from "@/components/settings/screen";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { useOwnerChanged } from "@/components/use-owner-changed";
import { confirm } from "@/lib/confirm";
import { comparableName } from "@/lib/names";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder } from "@/types";

const OTHER = "Outro";
const SHORTCUTS = [8, 12, 20];
const two = (value: number) => String(value).padStart(2, "0");
const same = (a: string, b: string) => comparableName(a) === comparableName(b);

/** Número inteiro de 0 a max, ou null. */
function parsePart(text: string, max: number): number | null {
  const value = /^\d{1,2}$/.test(text.trim()) ? Number(text) : NaN;
  return value <= max ? value : null;
}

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
  const known = medications.filter(name => !same(name, OTHER));

  // Só o que a pessoa mexeu fica no rascunho. O resto mostra o lembrete como ele está agora: outro
  // aparelho pode mudá-lo com esta tela aberta, e salvar não pode desfazer isso sem ela ver.
  const [nameDraft, setNameDraft] = useState<{ choice: string; custom: string } | null>(null);
  const [timeDraft, setTimeDraft] = useState<{ hour: string; minute: string } | null>(null);
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const [opened, setOpened] = useState(reminder);
  const savedChoice = reminder ? known.find(name => same(name, reminder.name)) ?? OTHER : null;
  const choice = nameDraft?.choice ?? savedChoice;
  const custom = nameDraft?.custom ?? (savedChoice === OTHER && reminder ? reminder.name : "");
  const { hour, minute } = timeDraft ?? (reminder ? { hour: two(reminder.hour), minute: two(reminder.minute) } : { hour: "", minute: "" });
  const enabled = enabledDraft ?? reminder?.enabled ?? true;
  const [errors, setErrors] = useState<{ name?: string; hour?: string; minute?: string; repeated?: string }>({});
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [blocked, setBlocked] = useState(false);
  const minuteField = useRef<TextInput>(null);

  const edit = (change: () => void) => {
    change();
    setErrors({});
    setBlocked(false);
  };

  const changedElsewhere = !busy && !!reminder && !!opened && (reminder.name !== opened.name || reminder.hour !== opened.hour
    || reminder.minute !== opened.minute || reminder.enabled !== opened.enabled);

  const save = async (withAlert: boolean) => {
    if (busy) return;
    const name = (choice === OTHER ? custom : choice ?? "").trim().replace(/\s+/g, " ");
    const at = { hour: parsePart(hour, 23), minute: parsePart(minute, 59) };
    const found = {
      name: name ? undefined : choice === OTHER ? "Digite o nome do remédio." : "Escolha o remédio.",
      hour: at.hour === null ? "De 0 a 23." : undefined,
      minute: at.minute === null ? "De 0 a 59." : undefined,
    };
    if (found.name || at.hour === null || at.minute === null) {
      setErrors(found);
      return;
    }
    const time = { hour: at.hour, minute: at.minute };
    if (reminders.some(item => item.id !== reminder?.id && same(item.name, name) && item.hour === time.hour && item.minute === time.minute)) {
      setErrors({ repeated: `Já existe um lembrete de ${name} às ${formatTime(time)}.` });
      return;
    }
    setBusy("save");
    try {
      await saveReminder(reminder ? {
        id: reminder.id, ...(nameDraft ? { name } : {}), ...(timeDraft ? time : {}), ...(withAlert === reminder.enabled ? {} : { enabled: withAlert }),
      } : { name, ...time, enabled: withAlert });
      const silent = withAlert && canNotify && !(await refresh()).permission;
      showToast({
        message: silent ? "Lembrete salvo, mas os avisos estão bloqueados neste aparelho."
          : withAlert && canNotify ? `Lembrete salvo. Aviso todos os dias às ${formatTime(time)}.` : "Remédio salvo, sem aviso.",
      });
      leave();
    } catch (error) {
      const { permission } = await refresh();
      if (canNotify && withAlert && !permission) setBlocked(true);
      else showToast({ type: "error", message: errorMessage(error, "Não foi possível salvar o lembrete.") });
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

  return (
    <Screen>
      {changedElsewhere && (
        <Banner tone="info" title="Este lembrete mudou em outro aparelho" message="Confira o remédio e o horário antes de salvar.">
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

      <Section title="Que horas?">
        <View accessibilityRole="radiogroup" accessibilityLabel="Horários comuns" style={styles.chips}>
          {SHORTCUTS.map(value => (
            <Chip
              key={value}
              label={`${value}h`}
              selected={parsePart(hour, 23) === value && parsePart(minute, 59) === 0}
              onPress={() => edit(() => setTimeDraft({ hour: two(value), minute: "00" }))}
            />
          ))}
        </View>
        <View style={styles.time}>
          <View style={styles.part}>
            <Field
              label="Hora" large value={hour} error={errors.hour} placeholder="08" maxLength={2} inputMode="numeric"
              selectTextOnFocus returnKeyType="next" onSubmitEditing={() => minuteField.current?.focus()}
              onChangeText={text => edit(() => setTimeDraft({ hour: text.replace(/\D/g, ""), minute }))}
            />
          </View>
          <View style={styles.part}>
            <Field
              ref={minuteField} label="Minutos" large value={minute} error={errors.minute} placeholder="00" maxLength={2} inputMode="numeric"
              selectTextOnFocus returnKeyType="done"
              onChangeText={text => edit(() => setTimeDraft({ hour, minute: text.replace(/\D/g, "") }))}
            />
          </View>
        </View>
        {problem(errors.repeated)}
        {canNotify && (
          <SwitchRow label="Avisar todos os dias" description={account ? "Uma notificação neste horário, em todos os aparelhos desta conta" : "Uma notificação neste horário"} value={enabled} onValueChange={value => edit(() => setEnabledDraft(value))} />
        )}
      </Section>

      <View style={styles.actions}>
        {blocked && (
          <BlockedNotice message="O lembrete ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio na lista sem aviso." onChange={refresh}>
            <Button title="Salvar sem aviso" variant="ghost" onPress={() => save(false)} />
          </BlockedNotice>
        )}
        <Button title="Salvar" loading={busy === "save"} disabled={busy === "delete"} onPress={() => save(enabled)} />
        {reminder && (
          <Button title="Excluir lembrete" icon="trash" variant="danger" loading={busy === "delete"} disabled={busy === "save"} onPress={remove} />
        )}
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          Use o horário da sua receita. Em caso de dúvida, pergunte ao médico ou farmacêutico.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  time: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm, maxWidth: 360 },
  part: { flex: 1 },
  actions: { gap: spacing.md },
});
