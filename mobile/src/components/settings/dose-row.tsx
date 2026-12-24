import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SkipReason } from "@/components/medications/skip-reason";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import useAppStore from "@/store/useAppStore";
import { radius, spacing, useAppColors, useType } from "@/theme";
import type { DoseMark, DoseToday } from "@/types";
import { errorMessage, formatTime, formatWhen } from "./format";

/**
 * Uma dose de hoje: marcar que tomou, que não tomou (com motivo opcional) ou desfazer.
 * `later`: ainda não chegou a hora, e só dá para adiantar o "Tomei".
 */
export function DoseRow({ dose, later = false }: { dose: DoseToday; later?: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const time = formatTime(dose);
  const which = `${dose.name} das ${time}`;
  const marked = !!dose.takenAt || !!dose.skippedAt;

  const mark = async (status: DoseMark["status"] | null, why: string | null = null) => {
    if (busy) return;
    setBusy(true);
    try {
      await useAppStore.getState().markDose(dose.id, status, why);
      setAsking(false);
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível marcar a dose.") });
    } finally {
      setBusy(false);
    }
  };

  const status = dose.takenAt ? `Tomado ${formatWhen(dose.takenAt)}`
    : dose.skippedAt ? `Marcado como não tomado${dose.skipReason ? `. Motivo: ${dose.skipReason}` : ""}`
    : later ? `Hoje, às ${time}` : `Era às ${time}. Sem marcação.`;

  return (
    <View style={styles.item}>
      <View style={styles.row}>
        <View style={styles.main} accessible accessibilityLiveRegion="polite">
          <View style={[styles.disc, { backgroundColor: dose.takenAt ? colors.success.soft : colors.tertiarySystemBackground }]}>
            <Icon
              name={dose.takenAt ? "check" : dose.skippedAt ? "close" : "clock"} size={24}
              color={dose.takenAt ? colors.success.text : colors.secondaryLabel}
            />
          </View>
          <View style={styles.text}>
            <Text style={[type.headline, { color: colors.label }]}>{dose.name}</Text>
            {dose.plan.dose && <Text style={[type.callout, { color: colors.secondaryLabel }]}>{dose.plan.dose}</Text>}
            <Text style={[type.callout, { color: dose.takenAt ? colors.success.text : colors.secondaryLabel }]}>{status}</Text>
          </View>
        </View>
        {!(asking && !marked) && (
          <View style={styles.actions}>
            {!dose.takenAt && (
              <Button title="Tomei" variant="secondary" style={styles.action} disabled={busy} accessibilityLabel={`Tomei: ${which}`} onPress={() => mark("taken")} />
            )}
            {marked && <Button title="Desfazer" variant={dose.takenAt ? "secondary" : "ghost"} style={styles.action} disabled={busy} accessibilityLabel={`Desfazer: ${which}`} onPress={() => mark(null)} />}
            {!marked && !later && <Button title="Não tomei" variant="ghost" style={styles.action} disabled={busy} accessibilityLabel={`Não tomei: ${which}`} onPress={() => setAsking(true)} />}
          </View>
        )}
      </View>
      {asking && !marked && <SkipReason which={which} busy={busy} onSkip={reason => { void mark("skipped", reason); }} onCancel={() => setAsking(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.md },
  row: { minHeight: 48, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.sm, rowGap: spacing.sm },
  main: { flexGrow: 1, flexShrink: 1, flexBasis: 190, flexDirection: "row", alignItems: "center", gap: spacing.md },
  disc: { width: 40, height: 40, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, flexShrink: 1 },
  action: { minHeight: 48, paddingHorizontal: spacing.lg },
});
