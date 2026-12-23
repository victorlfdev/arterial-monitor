import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { radius, spacing, useAppColors, useType } from "@/theme";
import type { DoseToday } from "@/types";
import { formatTime, formatWhen } from "./format";

/** Uma dose de hoje: a linha inteira marca e desmarca. */
export function DoseRow({ dose, onToggle, disabled }: { dose: DoseToday; onToggle: () => void; disabled: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const taken = !!dose.takenAt;
  const detail = taken ? `Tomado ${formatWhen(dose.takenAt)}` : `Horário: ${formatTime(dose)}`;
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={`Tomei ${dose.name}, ${formatTime(dose)}`}
      accessibilityHint={taken ? `${detail}. Toque para desmarcar.` : "Marca como tomado hoje"}
      aria-checked={taken}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: taken ? colors.success.soft : colors.systemBackground, borderColor: taken ? colors.success.text : colors.controlBorder },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.box, { borderColor: taken ? colors.success.text : colors.controlBorder }]}>
        {taken && <Icon name="check" size={24} color={colors.success.text} />}
      </View>
      <View style={styles.text}>
        <Text style={[type.headline, { color: colors.label }]}>{dose.name}</Text>
        <Text style={[type.callout, { color: taken ? colors.success.text : colors.secondaryLabel }]}>{detail}</Text>
      </View>
      {!taken && <Text style={[type.subhead, { color: colors.accent }]}>Tomei</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  box: { width: 32, height: 32, borderWidth: 2, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  pressed: { opacity: 0.75 },
});
