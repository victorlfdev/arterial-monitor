import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

interface BannerProps {
  tone: "info" | "attention" | "urgent";
  title: string;
  message: string;
  children?: React.ReactNode;
}

export function Banner({ tone, title, message, children }: BannerProps) {
  const colors = useAppColors();
  const type = useType();
  const look: { soft: string; text: string; icon: IconName } = {
    info: { soft: colors.accentSoft, text: colors.accent, icon: "info" as const },
    attention: { ...colors.warning, icon: "alert" as const },
    urgent: { ...colors.danger, icon: "warning" as const },
  }[tone];

  return (
    <View style={[styles.banner, { backgroundColor: look.soft }]}>
      {/* O aviso é lido de uma vez; os botões em `children` continuam alcançáveis. */}
      <View
        accessible
        accessibilityRole={tone === "info" ? undefined : "alert"}
        accessibilityLiveRegion={tone === "urgent" ? "assertive" : "polite"}
        style={styles.notice}
      >
        <View style={styles.header}>
          <Icon name={look.icon} size={26} color={look.text} />
          <Text style={[type.headline, styles.title, { color: look.text }]}>{title}</Text>
        </View>
        <Text style={[type.body, { color: colors.label }]}>{message}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  notice: { gap: spacing.sm },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1 },
});
