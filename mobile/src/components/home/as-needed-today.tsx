import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { intakesOf, lastTaken } from "@/components/medications/as-needed-model";
import { useTakeNow } from "@/components/medications/use-take-now";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useFontScale, useType } from "@/theme";
import type { AsNeeded } from "@/types";

/** Mais que isto empurraria o resto da tela para longe. */
const MAX_SHOWN = 3;
const STACK_FROM = 1.3;

function Row({ medication, now }: { medication: AsNeeded; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const intakes = useAppStore(state => state.intakes);
  const [take, busy] = useTakeNow(medication);
  // Com letra grande, o botão fica embaixo em vez de espremer o texto.
  const stacked = useFontScale() >= STACK_FROM;
  return (
    <View style={stacked ? styles.stacked : styles.row}>
      <View accessible style={stacked ? styles.lines : styles.text}>
        <Text style={[type.body, { color: colors.label }]}>{medication.name}</Text>
        {lastTaken(intakesOf(medication, intakes), now).map(line => <Text key={line} style={[type.footnote, { color: colors.secondaryLabel }]}>{line}</Text>)}
      </View>
      <Button title="Tomei agora" variant="ghost" accessibilityLabel={`Tomei agora: ${medication.name}`} loading={busy} onPress={() => { void take(); }} />
    </View>
  );
}

/** Os remédios sem horário, em tom baixo: nada aqui é para agora. Some quando não há nenhum. */
export function AsNeededToday({ now }: { now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const medications = useAppStore(state => state.asNeeded);
  if (!medications.length) return null;
  return (
    <Card style={styles.card}>
      <Text accessibilityRole="header" style={[type.subhead, { color: colors.secondaryLabel }]}>Só se necessário</Text>
      {medications.slice(0, MAX_SHOWN).map(medication => <Row key={medication.key} medication={medication} now={now} />)}
      {medications.length > MAX_SHOWN && (
        <Button title={`Ver todos os ${medications.length}`} variant="ghost" accessibilityLabel={`Ver todos os ${medications.length} remédios se necessário`} onPress={() => router.navigate("/remedios")} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  row: { minHeight: 48, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.sm },
  stacked: { alignItems: "flex-start" },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: 2 },
  lines: { gap: 2 },
});
