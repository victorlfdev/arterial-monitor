import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useClock } from "@/components/home/use-clock";
import { DoseRow } from "@/components/settings/dose-row";
import { errorMessage } from "@/components/settings/format";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Section } from "@/components/ui/section";
import { dayKey } from "@/lib/dates";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { PastDose } from "@/types";
import { dayTitle } from "./taken-time";

/** De quanto em quanto tempo conferir se chegou o horário de mais uma dose. */
const REFRESH_MS = 15 * 60_000;

/** Hoje e os 7 dias anteriores, com a dona dos dados: uma leitura de outra conta não aparece. */
function usePastDoses(now: Date): { doses: PastDose[] | null; error: string | null; retry: () => void } {
  const owner = useAppStore(state => state.dataOwner);
  const loading = useAppStore(state => state.loading);
  const doses = useAppStore(state => state.doses);
  const load = useAppStore(state => state.loadPastDoses);
  const [read, setRead] = useState<{ owner: number; doses: PastDose[] | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const period = Math.floor(now.getTime() / REFRESH_MS);

  // `doses` muda a cada marcação, a cada sync com novidade e na virada do dia.
  useEffect(() => {
    if (loading) return;
    let current = true;
    load().then(
      list => { if (current) setRead({ owner, doses: list, error: null }); },
      error => {
        if (!current) return;
        const message = errorMessage(error, "Não foi possível ler as doses dos últimos dias.");
        setRead(previous => ({ owner, doses: previous?.owner === owner ? previous.doses : null, error: message }));
      },
    );
    return () => { current = false; };
  }, [load, owner, doses, loading, period, attempt]);

  const valid = read?.owner === owner ? read : null;
  return { doses: valid?.doses ?? null, error: valid?.error ?? null, retry: () => setAttempt(value => value + 1) };
}

/** As doses de hoje e dos últimos dias, por dia, para marcar o que faltou ou corrigir. */
export function PastDoses() {
  const colors = useAppColors();
  const type = useType();
  const owner = useAppStore(state => state.dataOwner);
  const occasional = useAppStore(state => state.asNeeded.length > 0);
  const now = useClock();
  const today = dayKey(now);
  const { doses, error, retry } = usePastDoses(now);
  const failure = error && <ErrorState message={error} onRetry={retry} />;

  const elsewhere = occasional && <Text style={[type.body, { color: colors.secondaryLabel }]}>Os remédios se necessário você corrige no cartão de cada um, em Remédios.</Text>;

  if (!doses) return failure || <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando as doses" />;
  if (!doses.length) {
    return failure || <><EmptyState icon="pill" title="Nenhuma dose por aqui" message="As doses de hoje e dos 7 dias anteriores aparecem depois do horário de cada uma." />{elsewhere}</>;
  }
  return (
    <>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>Marque o que faltou ou corrija a hora, de hoje e dos 7 dias anteriores.</Text>
      {elsewhere}
      {failure}
      {[...new Set(doses.map(({ day }) => day))].map(day => (
        <Section key={`${owner}-${day}`} title={dayTitle(day, today)}>
          <View style={styles.list}>
            {doses.filter(dose => dose.day === day).map(dose => (
              <Card key={dose.key} style={styles.card}><DoseRow dose={dose} day={day} /></Card>
            ))}
          </View>
        </Section>
      ))}
    </>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.md }, card: { padding: spacing.md } });
