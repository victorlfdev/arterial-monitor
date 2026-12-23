import React from "react";
import { StyleSheet, View, ViewProps } from "react-native";
import { radius, shadows, spacing, useAppColors } from "@/theme";

/** Superfície para UM objeto. Não coloque Card dentro de Card. */
export function Card({ children, style, ...rest }: ViewProps) {
  const colors = useAppColors();
  return (
    <View style={[styles.card, !colors.isDark && shadows.card, { backgroundColor: colors.systemBackground }, style]} {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: spacing.lg },
});
