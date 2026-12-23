import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";

/** `progress` de 0 a 1. O rótulo diz o mesmo em palavras, ex.: "3 de 5 dias". */
export function ProgressBar({ progress, label }: { progress: number; label: string }) {
  const colors = useAppColors();
  const type = useType();
  const percent = Math.round(Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0)) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      style={styles.container}
    >
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{label}</Text>
      <View style={[styles.track, { backgroundColor: colors.tertiarySystemBackground }]}>
        {percent > 0 && <View testID="progress-fill" style={[styles.fill, { width: `${percent}%`, backgroundColor: colors.tealStrong }]} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  track: { height: 12, borderRadius: radius.full, overflow: "hidden" },
  fill: { height: "100%", minWidth: 12, borderRadius: radius.full },
});
