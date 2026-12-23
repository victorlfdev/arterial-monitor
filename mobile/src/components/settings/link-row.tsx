import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon, type IconName } from "@/components/ui/Icon";
import { spacing, useAppColors, useType } from "@/theme";

interface LinkRowProps {
  title: string;
  detail?: string;
  icon?: IconName;
  onPress: () => void;
  /** Definido quando a linha abre e fecha um conteúdo logo abaixo, em vez de trocar de tela. */
  expanded?: boolean;
  /** Letra menor e cor de apoio, para o que quase ninguém precisa abrir. */
  quiet?: boolean;
  accessibilityHint?: string;
}

export function LinkRow({ title, detail, icon, onPress, expanded, quiet = false, accessibilityHint }: LinkRowProps) {
  const colors = useAppColors();
  const type = useType();
  const opens = expanded !== undefined;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={opens ? "button" : "link"}
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      accessibilityHint={accessibilityHint}
      aria-expanded={expanded}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {icon && <Icon name={icon} size={24} color={colors.secondaryLabel} />}
      <View style={styles.text}>
        <Text style={[quiet ? type.callout : type.body, !quiet && styles.title, { color: quiet ? colors.secondaryLabel : colors.label }]}>{title}</Text>
        {detail ? <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{detail}</Text> : null}
      </View>
      <Icon name={opens ? (expanded ? "chevron-up" : "chevron-down") : "forward"} size={24} color={colors.tertiaryLabel} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: 2 },
  title: { fontWeight: "500" },
});
