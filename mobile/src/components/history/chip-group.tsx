import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Chip } from "@/components/ui/chip";
import { spacing, useAppColors, useType } from "@/theme";

interface ChipGroupProps<T extends string | number> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** Uma pergunta com uma só resposta. */
export function ChipGroup<T extends string | number>({ label, options, value, onChange }: ChipGroupProps<T>) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      <Text style={[type.subhead, { color: colors.label }]}>{label}</Text>
      <View style={styles.options}>
        {options.map(option => (
          <Chip key={option.value} label={option.label} selected={option.value === value} onPress={() => onChange(option.value)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  options: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
