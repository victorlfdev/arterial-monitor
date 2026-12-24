import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { format, isValid, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { classifyPressure } from "@/lib/bpClassification";
import { maxScale, spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";
import { Badge } from "./badge";
import { Card } from "./card";
import { Icon } from "./Icon";

interface ReadingCardProps {
  reading: Reading;
  onPress: () => void;
}

/** Uma medição na lista. O resto dela, editar e excluir ficam na tela que ela abre. */
export function ReadingCard({ reading, onPress }: ReadingCardProps) {
  const colors = useAppColors();
  const type = useType();
  const result = classifyPressure(reading.systolic, reading.diastolic);
  const date = parseISO(reading.created_at);
  const moment = isValid(date) ? format(date, "dd/MM/yyyy 'às' HH:mm") : "Data desconhecida";
  const spoken = isValid(date) ? format(date, "d 'de' MMMM 'de' yyyy 'às' HH:mm", { locale: ptBR }) : moment;

  const details = [
    reading.heart_rate && `${reading.heart_rate} batimentos por minuto`,
    reading.medication_name ?? (reading.medication_used === 1 ? "Com remédio" : reading.medication_used === 0 ? "Sem remédio" : null),
    reading.symptoms, reading.notes,
  ];

  const summary = [
    `Pressão ${reading.systolic} por ${reading.diastolic} milímetros de mercúrio`,
    result.label,
    spoken,
    ...details,
    reading.sync_error && `Não sincronizada: ${reading.sync_error}`,
  ].filter(Boolean).join(". ");

  return (
    <Pressable
      onPress={onPress} accessibilityRole="button" accessibilityLabel={summary} accessibilityHint="Abre para ver, editar ou excluir"
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card style={styles.card}>
        <View style={styles.body}>
          <View style={styles.main}>
            <Text maxFontSizeMultiplier={maxScale.display} style={[type.pressureMedium, { color: colors.label }]}>
              {reading.systolic}/{reading.diastolic}
            </Text>
            <Badge label={result.label} tone={result.tone} size="sm" />
          </View>
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>{moment}</Text>
          {reading.sync_error ? (
            <View style={styles.detail}>
              <Icon name="cloud-off" size={20} color={colors.warning.text} />
              <Text style={[type.footnote, styles.detailText, { color: colors.warning.text }]}>Não sincronizada: {reading.sync_error}</Text>
            </View>
          ) : null}
        </View>
        <Icon name="forward" size={26} color={colors.tertiaryLabel} />
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md },
  body: { flex: 1, gap: 2 },
  main: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.md, rowGap: spacing.xs },
  detail: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  detailText: { flex: 1 },
  pressed: { opacity: 0.75 },
});
