import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Button } from "./button";
import { Icon, type IconName } from "./Icon";

interface EmptyStateProps {
  icon: IconName;
  title: string;
  message: string;
  action?: { label: string; onPress: () => void };
}

export function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View style={styles.container}>
      <View style={[styles.disc, { backgroundColor: colors.teal }]}>
        <Icon name={icon} size={34} color={colors.onGradient} />
      </View>
      <Text accessibilityRole="header" style={[type.title, styles.center, { color: colors.label }]}>{title}</Text>
      <Text style={[type.body, styles.center, { color: colors.secondaryLabel }]}>{message}</Text>
      {action && <Button title={action.label} onPress={action.onPress} style={styles.action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xxxl, paddingHorizontal: spacing.lg },
  disc: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  center: { textAlign: "center", maxWidth: 340 },
  action: { marginTop: spacing.md },
});
