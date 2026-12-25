import React from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { DoseRow } from "@/components/settings/dose-row";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { startsLater, type DueDoses } from "@/lib/due-doses";
import useAppStore from "@/store/useAppStore";
import { spacing } from "@/theme";

/** Em um celular novo os remédios chegam pela conta, mas não tocam sem permissão. */
export function BlockedDoses() {
  const doses = useAppStore(state => state.doses);
  const { state, refresh } = useReminderState();
  if (!canNotify || !state || state.permission || !doses.some(dose => dose.enabled)) return null;
  return <BlockedNotice message="Nenhum aviso de remédio vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />;
}

/** Os remédios de hoje, menos os que já estão no cartão "Agora". Some quando não há nenhum. */
export function TodayDoses({ due, now }: { due: DueDoses; now: Date }) {
  const router = useRouter();
  const { unmarked, others } = due;
  if (!unmarked.length && !others.length) return null;
  // O que ficou sem marcação e o que falta tomar vêm antes do que já está resolvido.
  const open = others.filter(dose => !dose.takenAt && !dose.skippedAt);
  // Por último, as que só começam na próxima: não falta tomá-las hoje.
  const pending = [...open.filter(dose => !startsLater(dose, now)), ...open.filter(dose => startsLater(dose, now))];
  const marked = others.filter(dose => dose.takenAt || dose.skippedAt);
  return (
    <Section title={due.now.length ? "Outros remédios de hoje" : "Remédios de hoje"} action={{ label: "Ver todos", onPress: () => router.navigate("/remedios") }}>
      <View style={styles.list}>
        {[...unmarked, ...pending, ...marked].map(dose => (
          <Card key={dose.key} style={styles.card}><DoseRow dose={dose} later={pending.includes(dose)} /></Card>
        ))}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.md }, card: { padding: spacing.md } });
