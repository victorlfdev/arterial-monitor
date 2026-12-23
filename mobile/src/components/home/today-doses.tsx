import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { parseInstant } from "@/lib/dates";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { DoseToday } from "@/types";

/** Os remédios de hoje. Some quando não há lembrete cadastrado. */
export function TodayDoses() {
  const doses = useAppStore(state => state.doses);
  const { state, refresh } = useReminderState();
  if (!doses.length) return null;
  return (
    <Section title="Remédios de hoje">
      {/* Em um celular novo os lembretes chegam pela conta, mas não tocam sem permissão. */}
      {canNotify && state && !state.permission && doses.some(dose => dose.enabled) && (
        <BlockedNotice message="Nenhum lembrete de remédio vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
      )}
      <View>{doses.map((dose, index) => <Dose key={dose.id} dose={dose} first={index === 0} />)}</View>
    </Section>
  );
}

function Dose({ dose, first }: { dose: DoseToday; first: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const [busy, setBusy] = useState(false);
  const time = `${String(dose.hour).padStart(2, "0")}:${String(dose.minute).padStart(2, "0")}`;
  const taken = dose.takenAt ? parseInstant(dose.takenAt) : NaN;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await useAppStore.getState().toggleDose(dose.id);
    } catch (error) {
      showToast({ message: (error as Error).message, type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.row, { borderTopColor: colors.separator }, first && styles.first]}>
      <View style={styles.text} accessible>
        <Text style={[type.headline, { color: colors.label }]}>{dose.name}</Text>
        {dose.takenAt ? (
          <View style={styles.done}>
            <Icon name="check-circle" size={20} color={colors.success.text} />
            <Text style={[type.footnote, styles.doneText, { color: colors.success.text }]}>
              Tomado{Number.isFinite(taken) ? ` às ${format(taken, "HH:mm")}` : ""}
            </Text>
          </View>
        ) : <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Horário: {time}</Text>}
      </View>
      {dose.takenAt
        ? <Button title="Desfazer" variant="ghost" onPress={toggle} disabled={busy} accessibilityLabel={`Desfazer: ${dose.name} das ${time}`} />
        : <Button title="Tomei" icon="check" variant="secondary" onPress={toggle} disabled={busy} accessibilityLabel={`Tomei: ${dose.name} das ${time}`} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 64, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.md, rowGap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  first: { borderTopWidth: 0 },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: 2 },
  done: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  doneText: { flexShrink: 1 },
});
