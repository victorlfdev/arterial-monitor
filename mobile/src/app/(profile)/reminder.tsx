import React, { useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { errorMessage, formatTime } from "@/components/settings/format";
import { Screen } from "@/components/settings/screen";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { useOwnerChanged } from "@/components/use-owner-changed";
import { confirm } from "@/lib/confirm";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder } from "@/types";

const OTHER = "Outro";
const SHORTCUTS = [8, 12, 20];
const two = (value: number) => String(value).padStart(2, "0");
const same = (a: string, b: string) => a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");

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
  const { medications, reminders, saveReminder, deleteReminder } = useAppStore();
  const { refresh } = useReminderState();
  const known = medications.filter(name => !same(name, OTHER));

  const [choice, setChoice] = useState<string | null>(() =>
    reminder ? known.find(name => same(name, reminder.name)) ?? OTHER : null);
  const [custom, setCustom] = useState(choice === OTHER && reminder ? reminder.name : "");
  const [hour, setHour] = useState(reminder ? two(reminder.hour) : "");
  const [minute, setMinute] = useState(reminder ? two(reminder.minute) : "");
  const [enabled, setEnabled] = useState(reminder?.enabled ?? true);
  const [errors, setErrors] = useState<{ name?: string; hour?: string; minute?: string; repeated?: string }>({});
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [blocked, setBlocked] = useState(false);
  const minuteField = useRef<TextInput>(null);

  const edit = (change: () => void) => {
    change();
    setErrors({});
    setBlocked(false);
  };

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
      await saveReminder({ ...(reminder ? { id: reminder.id } : {}), name, ...time, enabled: withAlert });
      showToast({
        message: withAlert && canNotify ? `Lembrete salvo. Aviso todos os dias às ${formatTime(time)}.` : "Remédio salvo, sem aviso.",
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
      message: `${reminder.name}, às ${formatTime(reminder)}. O aviso deixa de tocar. As doses já marcadas continuam contando nas conquistas.`,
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
      <Section title="Qual remédio?">
        <View accessibilityRole="radiogroup" accessibilityLabel="Remédio" style={styles.chips}>
          {[...known, OTHER].map(name => (
            <Chip key={name} label={name} selected={choice === name} onPress={() => edit(() => setChoice(name))} />
          ))}
        </View>
        {choice === OTHER
          ? <Field label="Nome do remédio" value={custom} onChangeText={text => edit(() => setCustom(text))} error={errors.name} maxLength={100} autoCapitalize="sentences" />
          : problem(errors.name)}
      </Section>

      <Section title="Que horas?">
        <View accessibilityRole="radiogroup" accessibilityLabel="Horários comuns" style={styles.chips}>
          {SHORTCUTS.map(value => (
            <Chip
              key={value}
              label={`${value}h`}
              selected={parsePart(hour, 23) === value && parsePart(minute, 59) === 0}
              onPress={() => edit(() => { setHour(two(value)); setMinute("00"); })}
            />
          ))}
        </View>
        <View style={styles.time}>
          <View style={styles.part}>
            <Field
              label="Hora" large value={hour} error={errors.hour} placeholder="08" maxLength={2} inputMode="numeric"
              selectTextOnFocus returnKeyType="next" onSubmitEditing={() => minuteField.current?.focus()}
              onChangeText={text => edit(() => setHour(text.replace(/\D/g, "")))}
            />
          </View>
          <View style={styles.part}>
            <Field
              ref={minuteField} label="Minutos" large value={minute} error={errors.minute} placeholder="00" maxLength={2} inputMode="numeric"
              selectTextOnFocus returnKeyType="done"
              onChangeText={text => edit(() => setMinute(text.replace(/\D/g, "")))}
            />
          </View>
        </View>
        {problem(errors.repeated)}
        {canNotify && (
          <SwitchRow label="Avisar todos os dias" description="Uma notificação neste horário" value={enabled} onValueChange={value => edit(() => setEnabled(value))} />
        )}
      </Section>

      <View style={styles.actions}>
        {blocked && (
          <BlockedNotice message="O lembrete ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio na lista sem aviso.">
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
