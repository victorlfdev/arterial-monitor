import React from "react";
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, ViewStyle } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Quando o botão grande é uma opção que fica marcada, e não uma ação. */
  role?: "button" | "checkbox";
  checked?: boolean;
}

export function Button({
  title, onPress, variant = "primary", icon, loading = false, disabled = false,
  accessibilityHint, accessibilityLabel, style, role = "button", checked,
}: ButtonProps) {
  const colors = useAppColors();
  const type = useType();
  const blocked = disabled || loading;
  const palette = {
    primary: { background: colors.accent, text: colors.onAccent },
    secondary: { background: colors.tertiarySystemBackground, text: colors.label },
    danger: { background: colors.danger.soft, text: colors.danger.text },
    ghost: { background: "transparent", text: colors.accent },
  }[variant];
  // Desativado troca de cor em vez de ficar transparente: o texto segue legível.
  const background = disabled && variant !== "ghost" ? colors.tertiarySystemBackground : palette.background;
  const color = disabled ? colors.tertiaryLabel : palette.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={blocked}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      aria-checked={checked}
      aria-disabled={blocked}
      aria-busy={loading}
      style={({ pressed }) => [
        styles.button,
        variant === "ghost" && styles.ghost,
        { backgroundColor: background },
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} size={22} color={color} /> : null}
      <Text style={[type.headline, styles.title, { color }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    maxWidth: "100%",
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  ghost: { minHeight: 48, paddingHorizontal: spacing.md },
  pressed: { opacity: 0.75 },
  title: { textAlign: "center", flexShrink: 1 },
});
