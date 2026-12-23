import React from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { spacing, useAppColors, useType } from "@/theme";

interface SwitchRowProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

/** A linha inteira liga e desliga; o interruptor é só o desenho do estado. */
export function SwitchRow({ label, description, value, onValueChange, disabled = false }: SwitchRowProps) {
  const colors = useAppColors();
  const type = useType();
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      aria-checked={value}
      aria-disabled={disabled}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.text}>
        <Text style={[type.body, styles.label, { color: disabled ? colors.tertiaryLabel : colors.label }]}>{label}</Text>
        {description && <Text style={[type.footnote, { color: disabled ? colors.tertiaryLabel : colors.secondaryLabel }]}>{description}</Text>}
      </View>
      <View style={styles.control} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Switch
          value={value}
          disabled={disabled}
          focusable={false}
          tabIndex={-1}
          trackColor={{ false: colors.controlBorder, true: colors.tealStrong }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={colors.controlBorder}
          {...(Platform.OS === "web" ? { activeThumbColor: "#FFFFFF" } : null)}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingVertical: spacing.sm },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: 2 },
  label: { fontWeight: "500" },
  control: { pointerEvents: "none" },
});
