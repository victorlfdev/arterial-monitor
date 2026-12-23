import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { weeklyGoal } from "@/lib/readingStats";
import { maxScale, radius, scaleFont, spacing, type as baseType, useAppColors, useFontScale, useType } from "@/theme";
import { Icon } from "./Icon";

type Day = ReturnType<typeof weeklyGoal>["days"][number];

function describe(day: Day): string {
  const name = format(day.date, "EEEE, d 'de' MMMM", { locale: ptBR });
  const periods = [day.morning && "manhã", day.evening && "noite"].filter(Boolean).join(" e ");
  const status = day.any ? `medição feita${periods ? ` (${periods})` : ""}` : day.isFuture ? "ainda vai chegar" : day.isToday ? "sem medição até agora" : "sem medição";
  return `${day.isToday ? "Hoje, " : ""}${name}: ${status}`;
}

export function WeekStrip({ days }: { days: Day[] }) {
  const colors = useAppColors();
  const type = useType();
  // Sete colunas em 320px: o nome do dia quase não tem para onde crescer.
  const dayFont = { fontSize: scaleFont(baseType.caption.fontSize, Math.min(useFontScale(), 1.1)) };

  const period = (name: "sun" | "moon", done: boolean) => (
    <View style={styles.period}>
      {done ? <Icon name={name} size={18} color={colors.label} /> : <View style={[styles.pending, { backgroundColor: colors.controlBorder }]} />}
    </View>
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.strip}>
        {days.map(day => (
          <View
            key={day.day}
            accessible
            accessibilityRole="image"
            accessibilityLabel={describe(day)}
            style={[styles.day, day.isToday && { backgroundColor: colors.accentSoft }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              style={[type.caption, dayFont, day.isToday && styles.bold, { color: day.isToday ? colors.accent : colors.secondaryLabel }]}
            >
              {day.isToday ? "Hoje" : format(day.date, "EEE", { locale: ptBR }).slice(0, 3)}
            </Text>
            <View
              style={[
                styles.circle,
                day.any
                  ? { backgroundColor: colors.teal, borderColor: colors.teal }
                  : { borderColor: day.isFuture ? "transparent" : colors.controlBorder },
              ]}
            >
              {day.any
                ? <Icon name="check" size={22} color={colors.onGradient} />
                : <Text maxFontSizeMultiplier={1.2} style={[type.callout, { color: colors.secondaryLabel }]}>{format(day.date, "d")}</Text>}
            </View>
            {period("sun", day.morning)}
            {period("moon", day.evening)}
          </View>
        ))}
      </View>
      <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Icon name="sun" size={18} color={colors.secondaryLabel} />
        <Text maxFontSizeMultiplier={maxScale.display} style={[type.caption, styles.legendText, { color: colors.secondaryLabel }]}>manhã</Text>
        <Icon name="moon" size={18} color={colors.secondaryLabel} />
        <Text maxFontSizeMultiplier={maxScale.display} style={[type.caption, { color: colors.secondaryLabel }]}>noite</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.md },
  strip: { flexDirection: "row", justifyContent: "space-between" },
  day: { flex: 1, alignItems: "center", gap: 4, borderRadius: radius.md, paddingVertical: spacing.sm },
  bold: { fontWeight: "700" },
  circle: { width: 34, height: 34, borderRadius: radius.full, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginVertical: 2 },
  period: { height: 20, justifyContent: "center" },
  pending: { width: 8, height: 2, borderRadius: 1 },
  legend: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { marginRight: spacing.md },
});
