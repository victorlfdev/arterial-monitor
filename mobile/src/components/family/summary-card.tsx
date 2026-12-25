import React, { useCallback, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { formatTime, formatWhen } from "@/components/settings/format";
import { useServerData } from "@/components/settings/use-server-data";
import { useClock } from "@/components/home/use-clock";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { dosesToday, type FamilyDose } from "@/lib/family-day";
import { getFamilySummary } from "@/services/family";
import { spacing, useAppColors, useType } from "@/theme";
import type { FamilyLink, FamilySummary } from "@/types";
import { nameOf } from "./person";

const icons: Record<FamilyDose["status"], IconName> = { taken: "check-circle", skipped: "close", unmarked: "help", later: "clock" };

function statusText({ status, at }: FamilyDose): string {
  const when = formatWhen(at);
  if (status === "taken") return when ? `Marcou que tomou, ${when}` : "Marcou que tomou";
  if (status === "skipped") return when ? `Marcou que pulou, ${when}` : "Marcou que pulou";
  return status === "later" ? "Ainda não chegou a hora" : "Sem marcação";
}

function lastReading(reading: FamilySummary["lastReading"]): string {
  if (!reading) return "Nenhuma medição no servidor.";
  const when = formatWhen(reading.createdAt) ?? "sem data";
  return reading.systolic !== null && reading.diastolic !== null ? `${reading.systolic}/${reading.diastolic} mmHg, ${when}` : `Mediu ${when}. Os valores não são compartilhados com você.`;
}

/** O dia de uma pessoa acompanhada, como o servidor o conhece. */
export function SummaryCard({ link, onStop }: { link: FamilyLink; onStop: () => Promise<void> }) {
  const colors = useAppColors();
  const type = useType();
  const now = useClock();
  const load = useCallback(() => getFamilySummary(link.id), [link.id]);
  const { data, error, loading, refresh } = useServerData(load);
  const [stopping, setStopping] = useState(false);
  const name = nameOf(link);
  const quiet = [type.footnote, { color: colors.secondaryLabel }];

  const doses = data ? dosesToday(data, now) : [];
  const updated = formatWhen(data?.updatedAt ?? null);
  const stop = async () => {
    setStopping(true);
    await onStop();
    setStopping(false);
  };

  return (
    <Card style={styles.card}>
      <View style={styles.text}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>{name}</Text>
        {data && <Text style={quiet}>{updated ? `Atualizado ${updated}, com os dados mais novos que o app dela enviou. Remédios tomados só se necessário não são compartilhados nem contam nesta data.` : "O servidor ainda não tem doses nem medições desta pessoa para mostrar."}</Text>}
      </View>
      {!data && !error && <ActivityIndicator color={colors.accent} accessibilityLabel={`Carregando os dados de ${name}`} />}
      {error && (
        <Text accessibilityRole="alert" style={[type.callout, { color: colors.warning.text }]}>
          {error}{data ? " O que está abaixo pode ter mudado." : ""}
        </Text>
      )}
      {data && (
        <>
          <View style={styles.block}>
            <Text style={quiet}>Doses de hoje</Text>
            {doses.length === 0 && <Text style={[type.body, { color: colors.label }]}>Nenhuma dose prevista para hoje.</Text>}
            {doses.map(dose => (
              <View key={dose.key} accessible style={styles.dose}>
                <Icon name={icons[dose.status]} size={24} color={dose.status === "taken" ? colors.success.text : colors.secondaryLabel} />
                <View style={styles.grow}>
                  <Text style={[type.body, { color: colors.label }]}>{formatTime(dose)}, {dose.name ?? "Remédio"}</Text>
                  <Text style={quiet}>{statusText(dose)}</Text>
                </View>
              </View>
            ))}
            {doses.some(dose => dose.status === "unmarked") && (
              <Text style={quiet}>Sem marcação não quer dizer que a pessoa não tomou: ela pode não ter marcado, ou o celular dela pode estar sem internet. Na dúvida, pergunte a ela.</Text>
            )}
          </View>
          <View accessible style={styles.text}>
            <Text style={quiet}>Última medição</Text>
            <Text style={[type.body, { color: colors.label }]}>{lastReading(data.lastReading)}</Text>
          </View>
        </>
      )}
      <Button title="Atualizar" accessibilityLabel={`Atualizar os dados de ${name}`} icon="sync" variant="secondary" loading={loading && !!(data || error)} onPress={() => { void refresh(); }} />
      <Button title="Parar de acompanhar" accessibilityLabel={`Parar de acompanhar ${name}`} variant="ghost" loading={stopping} onPress={() => { void stop(); }} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg },
  text: { gap: 2 },
  block: { gap: spacing.md },
  dose: { flexDirection: "row", gap: spacing.md },
  grow: { flex: 1, gap: 2 },
});
