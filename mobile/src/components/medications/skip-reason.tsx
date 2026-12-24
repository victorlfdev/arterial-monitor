import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field } from "@/components/ui/input";
import { spacing, useAppColors, useType } from "@/theme";

const OTHER = "Outro";
const REASONS = ["Esqueci", "Acabou o remédio", "Passei mal", "O médico pediu", OTHER];

interface SkipReasonProps {
  /** De qual dose, para o leitor de tela */
  which: string;
  busy: boolean;
  onSkip: (reason: string | null) => void;
  onCancel: () => void;
}

/** "Não tomei", com motivo opcional. */
export function SkipReason({ which, busy, onSkip, onCancel }: SkipReasonProps) {
  const colors = useAppColors();
  const type = useType();
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState("");
  return (
    <View style={styles.panel}>
      <Text style={[type.subhead, { color: colors.label }]}>Quer anotar o motivo? (opcional)</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Motivo: ${which}`} style={styles.chips}>
        {REASONS.map(value => (
          // Tocar de novo tira a escolha: o motivo é opcional.
          <Chip key={value} label={value} selected={reason === value} onPress={() => setReason(reason === value ? null : value)} />
        ))}
      </View>
      {reason === OTHER && <Field label="Qual motivo? (opcional)" value={other} onChangeText={setOther} maxLength={200} autoCapitalize="sentences" />}
      <View style={styles.chips}>
        <Button
          title="Marcar como não tomado" variant="secondary" loading={busy}
          onPress={() => onSkip(reason === OTHER ? other.trim() || OTHER : reason)}
        />
        <Button title="Cancelar" variant="ghost" disabled={busy} onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
