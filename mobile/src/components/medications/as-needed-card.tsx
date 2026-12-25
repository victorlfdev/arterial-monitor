import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { errorMessage, plural } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { dayKey } from "@/lib/dates";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { AsNeeded, Intake } from "@/types";
import { intakesOf, lastTaken, momentInline } from "./as-needed-model";
import { DoseCorrection } from "./dose-correction";
import { timeOf } from "./taken-time";
import { useTakeNow } from "./use-take-now";

/** Uma tomada já marcada: mudar a hora ou apagar. */
function IntakeRow({ intake, now }: { intake: Intake; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const when = momentInline(intake.takenAt, now);
  const which = `${intake.name}, ${when}`;
  const marked = new Date(intake.takenAt);

  const run = async (fallback: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, fallback) });
    } finally {
      setBusy(false);
    }
  };
  const change = (at: Date) => run("Não foi possível mudar a hora.", async () => {
    if (Math.floor(at.getTime() / 60_000) === Math.floor(marked.getTime() / 60_000)) return setOpen(false);
    await useAppStore.getState().updateIntake(intake.key, at);
    setOpen(false);
  });
  const remove = () => run("Não foi possível apagar.", async () => {
    const { dataOwner } = useAppStore.getState();
    if (!await confirm({ title: "Apagar esta marcação?", message: `${which[0].toUpperCase()}${which.slice(1)}.`, confirmLabel: "Apagar", destructive: true })) return;
    if (useAppStore.getState().dataOwner === dataOwner) await useAppStore.getState().deleteIntake(intake.key);
  });

  return (
    <View style={styles.intake}>
      <Text style={[type.body, { color: colors.label }]}>{when[0].toUpperCase() + when.slice(1)}</Text>
      {open ? (
        <DoseCorrection
          which={which} anchor={{ day: dayKey(marked), ...timeOf(marked) }} takenAt={intake.takenAt} asNeeded busy={busy}
          onSave={at => { void change(at); }} onCancel={() => setOpen(false)}
        />
      ) : (
        <View style={styles.actions}>
          <Button title="Mudar a hora" variant="ghost" accessibilityLabel={`Mudar a hora: ${which}`} disabled={busy} onPress={() => setOpen(true)} />
          <Button title="Apagar" variant="ghost" accessibilityLabel={`Apagar: ${which}`} disabled={busy} onPress={() => { void remove(); }} />
        </View>
      )}
    </View>
  );
}

/** Um remédio "se necessário" na aba Remédios. */
export function AsNeededCard({ medication, now, onEdit }: { medication: AsNeeded; now: Date; onEdit: () => void }) {
  const colors = useAppColors();
  const type = useType();
  const intakes = useAppStore(state => state.intakes);
  const [take, busy] = useTakeNow(medication);
  const [open, setOpen] = useState(false);
  const taken = intakesOf(medication, intakes);
  const lines = [
    medication.dose, medication.minHours !== null && `Intervalo anotado: ${plural(medication.minHours, "hora", "horas")}`, ...lastTaken(taken, now),
  ].filter(Boolean) as string[];

  return (
    <Card style={styles.card}>
      <Pressable
        onPress={onEdit} accessibilityRole="button" accessibilityLabel={[medication.name, ...lines].join(". ")} accessibilityHint="Abre para mudar ou excluir"
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
      >
        <View style={styles.text}>
          <Text style={[type.headline, { color: colors.label }]}>{medication.name}</Text>
          {lines.map(line => <Text key={line} style={[type.callout, { color: colors.secondaryLabel }]}>{line}</Text>)}
        </View>
        <Icon name="forward" size={26} color={colors.tertiaryLabel} />
      </Pressable>
      <Button title="Tomei agora" variant="secondary" accessibilityLabel={`Tomei agora: ${medication.name}`} loading={busy} onPress={() => { void take(); }} />
      {taken.length > 0 && (
        <LinkRow
          title="Corrigir o que marquei" detail={`${plural(taken.length, "vez", "vezes")} nos últimos 7 dias`} quiet expanded={open}
          accessibilityHint={`Marcações de ${medication.name}`} onPress={() => setOpen(!open)}
        />
      )}
      {open && taken.map(intake => <IntakeRow key={intake.key} intake={intake} now={now} />)}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  head: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.md },
  text: { flex: 1, gap: 2 },
  intake: { gap: spacing.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  pressed: { opacity: 0.75 },
});
