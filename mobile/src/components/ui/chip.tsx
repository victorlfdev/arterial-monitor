import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Icon } from "./Icon";

interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** `radio` quando só uma opção vale; `checkbox` quando dá para marcar várias. */
  role?: "radio" | "checkbox";
}

export function Chip({ label, selected, onPress, role = "radio" }: ChipProps) {
  const colors = useAppColors();
  const type = useType();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityLabel={label}
      aria-checked={selected}
      style={({ pressed }) => [
        styles.chip,
        selected
          ? { backgroundColor: colors.accent, borderColor: colors.accent }
          : { backgroundColor: colors.systemBackground, borderColor: colors.controlBorder },
        pressed && styles.pressed,
      ]}
    >
      {selected && <Icon name="check" size={20} color={colors.onAccent} />}
      <Text style={[type.subhead, styles.text, { color: selected ? colors.onAccent : colors.label }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 48,
    minWidth: 64,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1.5,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pressed: { opacity: 0.75 },
  text: { textAlign: "center", flexShrink: 1 },
});
