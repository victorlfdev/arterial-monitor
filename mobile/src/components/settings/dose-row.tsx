import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/Icon";
import { Field } from "@/components/ui/input";
import { showToast } from "@/components/ui/snackbar";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { DoseMark, DoseToday } from "@/types";
import { errorMessage, formatTime, formatWhen } from "./format";

const OTHER = "Outro";
const REASONS = ["Esqueci", "Acabou o remédio", "Passei mal", "O médico pediu", OTHER];

/** Uma dose de hoje: marcar que tomou, que não tomou (com motivo opcional) ou desfazer. */
export function DoseRow({ dose, first }: { dose: DoseToday; first: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const time = formatTime(dose);
  const which = `${dose.name} das ${time}`;
  const marked = !!dose.takenAt || !!dose.skippedAt;

  const mark = async (status: DoseMark["status"] | null, why: string | null = null) => {
    if (busy) return;
    setBusy(true);
    try {
      await useAppStore.getState().markDose(dose.id, status, why);
      close();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível marcar a dose.") });
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setAsking(false);
    setReason(null);
    setOther("");
  };

  return (
    <View style={[styles.item, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}>
      <View style={styles.row}>
        <View style={styles.text} accessible accessibilityLiveRegion="polite">
          <Text style={[type.headline, { color: colors.label }]}>{dose.name}</Text>
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            {dose.plan.dose ? `${time}, ${dose.plan.dose}` : `Horário: ${time}`}
          </Text>
          {dose.takenAt ? (
            <View style={styles.status}>
              <Icon name="check-circle" size={20} color={colors.success.text} />
              <Text style={[type.footnote, styles.statusText, { color: colors.success.text }]}>Tomado {formatWhen(dose.takenAt)}</Text>
            </View>
          ) : dose.skippedAt ? (
            <View style={styles.status}>
              <Icon name="close" size={20} color={colors.secondaryLabel} />
              <Text style={[type.footnote, styles.statusText, { color: colors.secondaryLabel }]}>
                Marcado como não tomado{dose.skipReason ? `. Motivo: ${dose.skipReason}` : ""}
              </Text>
            </View>
          ) : null}
        </View>
        {!(asking && !marked) && (
          <View style={styles.actions}>
            {!dose.takenAt && (
              <Button title="Tomei" icon="check" variant="secondary" disabled={busy} accessibilityLabel={`Tomei: ${which}`} onPress={() => mark("taken")} />
            )}
            {marked
              ? <Button title="Desfazer" variant="ghost" disabled={busy} accessibilityLabel={`Desfazer: ${which}`} onPress={() => mark(null)} />
              : <Button title="Não tomei agora" variant="ghost" disabled={busy} accessibilityLabel={`Não tomei agora: ${which}`} onPress={() => setAsking(true)} />}
          </View>
        )}
      </View>
      {asking && !marked && (
        <View style={styles.panel}>
          <Text style={[type.subhead, { color: colors.label }]}>Quer anotar o motivo? (opcional)</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={`Motivo: ${which}`} style={styles.chips}>
            {REASONS.map(value => (
              // Tocar de novo tira a escolha: o motivo é opcional.
              <Chip key={value} label={value} selected={reason === value} onPress={() => setReason(reason === value ? null : value)} />
            ))}
          </View>
          {reason === OTHER && <Field label="Qual motivo? (opcional)" value={other} onChangeText={setOther} maxLength={200} autoCapitalize="sentences" />}
          <View style={styles.actions}>
            <Button
              title="Marcar como não tomado" variant="secondary" loading={busy}
              onPress={() => mark("skipped", reason === OTHER ? other.trim() || OTHER : reason)}
            />
            <Button title="Cancelar" variant="ghost" disabled={busy} onPress={close} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: spacing.sm, gap: spacing.md },
  row: { minHeight: 56, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.md, rowGap: spacing.sm },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  status: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  statusText: { flex: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, flexShrink: 1 },
  panel: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
