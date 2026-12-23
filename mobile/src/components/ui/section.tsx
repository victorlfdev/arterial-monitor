import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { spacing, useAppColors, useType } from "@/theme";

interface SectionProps {
  title: string;
  action?: { label: string; onPress: () => void };
  children: React.ReactNode;
}

/** Título e conteúdo direto sobre a tela. O respiro separa; não há caixa. */
export function Section({ title, action, children }: SectionProps) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[type.title, styles.title, { color: colors.label }]}>{title}</Text>
        {action && (
          <Pressable
            onPress={action.onPress}
            accessibilityRole="button"
            accessibilityLabel={`${action.label}: ${title}`}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text style={[type.subhead, { color: colors.accent }]}>{action.label}</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.md, minHeight: 48 },
  title: { flexShrink: 1 },
  action: { minHeight: 48, justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
