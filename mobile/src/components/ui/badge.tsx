import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

export type BadgeTone = "normal" | "elevated" | "high" | "neutral";

const symbols: Record<Exclude<BadgeTone, "neutral">, IconName> = {
  normal: "check",
  elevated: "arrow-up",
  high: "warning",
};

/** A cor viva fica no disco; o texto usa o tom legível e o símbolo repete o estado. */
export function Badge({ label, tone, size = "md" }: { label: string; tone: BadgeTone; size?: "sm" | "md" }) {
  const colors = useAppColors();
  const type = useType();
  const small = size === "sm";
  const disc = small ? 20 : 26;
  const palette = tone === "neutral"
    ? { soft: colors.tertiarySystemBackground, text: colors.secondaryLabel }
    : colors.pressure[tone];

  return (
    <View style={[styles.badge, tone === "neutral" && styles.plain, { backgroundColor: palette.soft }]}>
      {tone !== "neutral" && (
        <View style={[styles.disc, { width: disc, height: disc, backgroundColor: colors.pressure[tone].fill }]}>
          <Icon name={symbols[tone]} size={disc - 8} color={colors.onGradient} />
        </View>
      )}
      <Text style={[small ? type.caption : type.subhead, styles.text, { color: palette.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.full,
    paddingVertical: spacing.xs,
    paddingLeft: spacing.xs,
    paddingRight: spacing.md,
    maxWidth: "100%",
  },
  plain: { paddingLeft: spacing.md },
  disc: { borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  text: { fontWeight: "600", flexShrink: 1 },
});
