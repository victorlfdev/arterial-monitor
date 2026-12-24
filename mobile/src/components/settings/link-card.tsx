import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { spacing, useAppColors, useType } from "@/theme";

interface LinkCardProps {
  icon: IconName;
  title: string;
  detail?: string;
  /** Há algo a resolver lá dentro. O texto em `detail` diz o quê. */
  attention?: boolean;
  onPress: () => void;
}

/** Um destino por cartão, grande o bastante para acertar sem mirar. */
export function LinkCard({ icon, title, detail, attention = false, onPress }: LinkCardProps) {
  const colors = useAppColors();
  const type = useType();
  return (
    <Pressable
      onPress={onPress} accessibilityRole="link" accessibilityLabel={detail ? `${title}. ${detail}` : title}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card style={styles.card}>
        <Icon name={icon} size={28} color={attention ? colors.warning.text : colors.accent} />
        <View style={styles.text}>
          <Text style={[type.headline, { color: colors.label }]}>{title}</Text>
          {detail ? <Text style={[type.callout, { color: attention ? colors.warning.text : colors.secondaryLabel }]}>{detail}</Text> : null}
        </View>
        <Icon name="forward" size={26} color={colors.tertiaryLabel} />
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: spacing.lg },
  text: { flex: 1, gap: 2 },
  pressed: { opacity: 0.75 },
});
