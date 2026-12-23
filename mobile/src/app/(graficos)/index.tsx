import React, { memo, useCallback, useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { ChipGroup } from "@/components/history/chip-group";
import { formatCount, historySections, measures, noFilters, periods, type Filters, type HistorySection, type PeriodDays } from "@/components/history/history-data";
import { HistoryFilters } from "@/components/history/history-filters";
import { PeriodSummary } from "@/components/history/period-summary";
import { SyncNotice } from "@/components/history/sync-notice";
import { PressureTrendChart } from "@/components/pressure-trend-chart";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ReadingCard } from "@/components/ui/reading-card";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { filterByDays } from "@/lib/readingStats";
import { reportRange, summarizeReport } from "@/lib/report";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";

const periodOptions = periods.map(value => ({ value, label: `${value} dias` }));

interface RowProps {
  reading: Reading;
  onEdit: (id: number) => void;
  onDelete: (reading: Reading) => void;
}
const Row = memo(function Row({ reading, onEdit, onDelete }: RowProps) {
  return (
    <View style={styles.row}>
      <ReadingCard reading={reading} onEdit={() => onEdit(reading.id)} onDelete={() => onDelete(reading)} />
    </View>
  );
});

/** Gráfico e médias do período. Fica à parte para a lista não refazer o desenho a cada filtro. */
const Overview = memo(function Overview({ readings, today, onReport }: { readings: Reading[]; today: string; onReport: () => void }) {
  const [days, setDays] = useState<PeriodDays>(7);
  const { visible, summary } = useMemo(() => {
    const now = new Date();
    return { visible: filterByDays(readings, days, now), summary: summarizeReport({ ...reportRange({ days }, now), readings }) };
    // `today` refaz a conta quando o dia vira.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readings, days, today]);

  return (
    <View style={styles.overview}>
      <ChipGroup label="Período do gráfico" options={periodOptions} value={days} onChange={setDays} />
      {visible.length > 0
        ? <Card><PressureTrendChart readings={visible} days={days} /></Card>
        : <PressureTrendChart readings={visible} days={days} />}
      <PeriodSummary title={`Média de ${days} dias`} summary={summary} />
      <Button title="Relatório para o médico" icon="document" onPress={onReport} />
    </View>
  );
});

export default function HistoryScreen() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const readings = useAppStore(state => state.readings);
  const loading = useAppStore(state => state.loading);
  const loadError = useAppStore(state => state.loadError);
  const today = useAppStore(state => state.today);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const deleteReading = useAppStore(state => state.deleteReading);
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [refreshing, setRefreshing] = useState(false);

  const sections = useMemo(() => historySections(readings, filters, today), [readings, filters, today]);
  const found = useMemo(() => sections.reduce((sum, section) => sum + section.data.length, 0), [sections]);

  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchReadings();
    } finally {
      setRefreshing(false);
    }
  }, [fetchReadings]);
  const clear = useCallback(() => setFilters(current => ({ ...noFilters, order: current.order })), []);
  const add = useCallback(() => router.push("/new-reading"), [router]);
  const report = useCallback(() => router.push("/report"), [router]);
  const edit = useCallback((id: number) => router.push({ pathname: "/new-reading", params: { id: String(id), from: "history" } }), [router]);
  const remove = useCallback(async (reading: Reading) => {
    const sure = await confirm({
      title: "Excluir esta medição?",
      message: `A medição ${reading.systolic}/${reading.diastolic} sai do seu histórico e não pode ser recuperada.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!sure) return;
    try {
      await deleteReading(reading.id);
      showToast({ message: "Medição excluída.", type: "success" });
    } catch (error) {
      showToast({ message: (error as Error).message, type: "error" });
    }
  }, [deleteReading]);

  const renderItem = useCallback(
    ({ item }: { item: Reading }) => <Row reading={item} onEdit={edit} onDelete={remove} />,
    [edit, remove],
  );
  const renderSectionHeader = useCallback(
    ({ section }: { section: HistorySection }) => (
      <Text accessibilityRole="header" aria-level={3} style={[type.headline, styles.row, styles.day, { color: colors.label }]}>{section.title}</Text>
    ),
    [colors, type],
  );

  if (loadError) {
    return <View style={styles.message}><ErrorState message={loadError} onRetry={() => { void reload(); }} /></View>;
  }
  if (!readings.length) {
    return loading ? (
      <View style={styles.message}>
        <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando medições" />
      </View>
    ) : (
      <View style={styles.message}>
        <SyncNotice />
        <EmptyState
          icon="chart"
          title="Seu histórico começa aqui"
          message="Depois da primeira medição, você vê aqui o gráfico, as médias e a lista completa."
          action={{ label: "Registrar medição", onPress: add }}
        />
      </View>
    );
  }

  const filtered = found !== readings.length;
  return (
    <SectionList
      sections={sections}
      keyExtractor={keyOf}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      contentInsetAdjustmentBehavior="automatic"
      stickySectionHeadersEnabled={false}
      initialNumToRender={6}
      maxToRenderPerBatch={8}
      windowSize={9}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={colors.accent} />}
      contentContainerStyle={styles.content}
      ListHeaderComponent={
        <View style={[styles.row, styles.header]}>
          <SyncNotice />
          <Overview readings={readings} today={today} onReport={report} />
          <View style={styles.listIntro}>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>Todas as medições</Text>
            <Text accessibilityLiveRegion="polite" style={[type.body, { color: colors.secondaryLabel }]}>
              {filtered
                ? `${measures(found)} de ${formatCount(readings.length)}, em todo o histórico.`
                : `${measures(found)} em todo o histórico, não só no período do gráfico.`}
            </Text>
            <HistoryFilters filters={filters} onChange={setFilters} onClear={clear} />
          </View>
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          icon="search"
          title="Nada com esses filtros"
          message="Suas medições continuam guardadas. Limpe os filtros para ver todas."
          action={{ label: "Limpar filtros", onPress: clear }}
        />
      }
    />
  );
}

const keyOf = (reading: Reading) => String(reading.id);

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  row: { width: "100%", maxWidth: 640, alignSelf: "center", marginBottom: spacing.md },
  day: { marginTop: spacing.md, marginBottom: spacing.sm },
  header: { gap: spacing.lg, paddingTop: spacing.sm },
  overview: { gap: spacing.xl },
  listIntro: { gap: spacing.sm, marginTop: spacing.xl },
  message: { flex: 1, width: "100%", maxWidth: 672, alignSelf: "center", padding: spacing.lg },
});
