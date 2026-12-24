import React from "react";
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

interface GradientButtonProps {
  title: string;
  onPress: () => void;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/** A ação principal da tela. Uma por tela, no máximo. */
export function GradientButton({ title, onPress, icon, loading = false, disabled = false, accessibilityHint, style }: GradientButtonProps) {
  const colors = useAppColors();
  const type = useType();
  const blocked = disabled || loading;
  const color = disabled ? colors.tertiaryLabel : colors.onGradient;

  return (
    <Pressable
      onPress={onPress}
      disabled={blocked}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      aria-disabled={blocked}
      aria-busy={loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? colors.tertiarySystemBackground : colors.gradientMiddle },
        pressed && styles.pressed,
        style,
      ]}
    >
      {!disabled && (
        <View style={StyleSheet.absoluteFill}>
          <LinearGradient
            colors={[colors.gradientStart, colors.gradientMiddle, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.fill}
          />
        </View>
      )}
      {loading ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} size={26} color={color} /> : null}
      <Text style={[type.headline, styles.title, { color }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.lg,
    borderRadius: radius.full,
    overflow: "hidden",
  },
  fill: { flex: 1 },
  pressed: { opacity: 0.8 },
  title: { fontWeight: "700", textAlign: "center", flexShrink: 1 },
});
