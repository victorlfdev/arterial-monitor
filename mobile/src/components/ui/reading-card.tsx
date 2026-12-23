import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { format, isValid, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { classifyPressure } from "@/lib/bpClassification";
import { maxScale, spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";
import { Badge } from "./badge";
import { Card } from "./card";
import { Icon, type IconName } from "./Icon";

interface ReadingCardProps {
  reading: Reading;
  onEdit: () => void;
  onDelete: () => void;
}

export function ReadingCard({ reading, onEdit, onDelete }: ReadingCardProps) {
  const colors = useAppColors();
  const type = useType();
  const result = classifyPressure(reading.systolic, reading.diastolic);
  const date = parseISO(reading.created_at);
  const moment = isValid(date) ? format(date, "dd/MM/yyyy 'às' HH:mm") : "Data desconhecida";
  const spoken = isValid(date) ? format(date, "d 'de' MMMM 'de' yyyy 'às' HH:mm", { locale: ptBR }) : moment;

  const details: { icon: IconName; text: string }[] = [];
  if (reading.heart_rate) details.push({ icon: "heart", text: `${reading.heart_rate} batimentos por minuto` });
  if (reading.arm) details.push({ icon: "hand", text: reading.arm === "left" ? "Braço esquerdo" : "Braço direito" });
  if (reading.medication_name) details.push({ icon: "pill", text: reading.medication_name });
  else if (reading.medication_used === 1) details.push({ icon: "pill", text: "Com remédio" });
  else if (reading.medication_used === 0) details.push({ icon: "pill", text: "Sem remédio" });
  if (reading.symptoms) details.push({ icon: "symptom", text: reading.symptoms });
  if (reading.notes) details.push({ icon: "notes", text: reading.notes });

  const summary = [
    `Pressão ${reading.systolic} por ${reading.diastolic} milímetros de mercúrio`,
    result.label,
    spoken,
    ...details.map(item => item.text),
    reading.sync_error && `Não sincronizada: ${reading.sync_error}`,
  ].filter(Boolean).join(". ");

  const action = (title: string, icon: IconName, color: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title} medição de ${spoken}`}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name={icon} size={20} color={color} />
      <Text style={[type.subhead, { color }]}>{title}</Text>
    </Pressable>
  );

  return (
    <Card style={styles.card}>
      <View accessible accessibilityLabel={summary} style={styles.body}>
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{moment}</Text>
        <View style={styles.main}>
          <View style={styles.pressure}>
            <Text maxFontSizeMultiplier={maxScale.display} style={[type.pressureMedium, { color: colors.label }]}>
              {reading.systolic}/{reading.diastolic}
            </Text>
            <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg</Text>
          </View>
          <Badge label={result.label} tone={result.tone} />
        </View>
        {details.length > 0 && (
          <View style={styles.details}>
            {details.map(item => (
              <View key={item.icon} style={styles.detail}>
                <Icon name={item.icon} size={20} color={colors.tertiaryLabel} />
                <Text style={[type.callout, styles.detailText, { color: colors.secondaryLabel }]}>{item.text}</Text>
              </View>
            ))}
          </View>
        )}
        {reading.sync_error ? (
          <View style={styles.detail}>
            <Icon name="cloud-off" size={20} color={colors.warning.text} />
            <Text style={[type.footnote, styles.detailText, { color: colors.warning.text }]}>Não sincronizada: {reading.sync_error}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.actions, { borderTopColor: colors.separator }]}>
        {action("Editar", "edit", colors.accent, onEdit)}
        {action("Excluir", "trash", colors.secondaryLabel, onDelete)}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { paddingBottom: 0 },
  body: { gap: spacing.sm, paddingBottom: spacing.md },
  main: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.md, rowGap: spacing.sm },
  pressure: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  details: { gap: 6, marginTop: spacing.xs },
  detail: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  detailText: { flex: 1 },
  actions: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth },
  action: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingRight: spacing.md },
  pressed: { opacity: 0.6 },
});
