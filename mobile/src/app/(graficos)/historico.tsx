import React, { memo, useCallback, useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, SectionList, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChipGroup } from "@/components/history/chip-group";
import { formatCount, historySections, measures, noFilters, periods, type Filters, type HistorySection, type PeriodDays } from "@/components/history/history-data";
import { HistoryFilters } from "@/components/history/history-filters";
import { PeriodSummary } from "@/components/history/period-summary";
import { SyncNotice } from "@/components/history/sync-notice";
import { DisplayText } from "@/components/home/display-text";
import { LinkRow } from "@/components/settings/link-row";
import { useTwoColumns } from "@/components/use-layout";
import { PressureTrendChart } from "@/components/pressure-trend-chart";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ReadingCard } from "@/components/ui/reading-card";
import { filterByDays } from "@/lib/readingStats";
import { reportRange, summarizeReport } from "@/lib/report";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";

const periodOptions = periods.map(value => ({ value, label: `${value} dias` }));

interface RowProps {
  reading: Reading;
  onOpen: (id: number) => void;
}
const Row = memo(function Row({ reading, onOpen }: RowProps) {
  return (
    <View style={styles.row}>
      <ReadingCard reading={reading} onPress={() => onOpen(reading.id)} />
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
      <Button title="Relatório para o médico" icon="document" onPress={onReport} style={styles.report} />
      <ChipGroup label="Período do gráfico" options={periodOptions} value={days} onChange={setDays} />
      {visible.length > 0
        ? <Card><PressureTrendChart readings={visible} days={days} /></Card>
        : <PressureTrendChart readings={visible} days={days} />}
      <PeriodSummary title={`Média de ${days} dias`} summary={summary} />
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
  const insets = useSafeAreaInsets();
  const wide = useTwoColumns();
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
  const open = useCallback((id: number) => router.push({ pathname: "/medicao", params: { id: String(id) } }), [router]);

  const renderItem = useCallback(
    ({ item }: { item: Reading }) => <Row reading={item} onOpen={open} />,
    [open],
  );
  const renderSectionHeader = useCallback(
    ({ section }: { section: HistorySection }) => (
      <Text accessibilityRole="header" aria-level={3} style={[type.headline, styles.row, styles.day, { color: colors.label }]}>{section.title}</Text>
    ),
    [colors, type],
  );

  const title = <DisplayText name="largeTitle" accessibilityRole="header">Histórico</DisplayText>;
  const top = { paddingTop: insets.top + spacing.lg };
  if (loadError) {
    return <View style={[styles.message, top]}>{title}<ErrorState message={loadError} onRetry={() => { void reload(); }} /></View>;
  }
  if (!readings.length) {
    return loading ? (
      <View style={[styles.message, top]}>
        {title}
        <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando medições" />
      </View>
    ) : (
      <View style={[styles.message, top]}>
        {title}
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
  const overview = (
    <>
      {title}
      <SyncNotice />
      <Overview readings={readings} today={today} onReport={report} />
      <View>
        <LinkRow title="Conquistas" icon="trophy" detail="Sua constância, dias seguidos e pausa" onPress={() => router.push("/conquistas")} />
        <LinkRow title="Semana de medição" icon="calendar" detail="Descubra sua média em casa, para levar à consulta" onPress={() => router.push("/week")} />
      </View>
    </>
  );
  const list = (
    <SectionList
      style={styles.list}
      sections={sections}
      keyExtractor={keyOf}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      stickySectionHeadersEnabled={false}
      initialNumToRender={6}
      maxToRenderPerBatch={8}
      windowSize={9}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={colors.accent} />}
      contentContainerStyle={[styles.content, top]}
      ListHeaderComponent={
        <View style={[styles.row, styles.header]}>
          {!wide && overview}
          <View style={!wide && styles.listIntro}>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>Medições</Text>
            <Text accessibilityLiveRegion="polite" style={[type.body, styles.count, { color: colors.secondaryLabel }]}>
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
  return (
    <View style={styles.columns}>
      {wide && <ScrollView style={styles.list} contentContainerStyle={[styles.content, styles.header, top]}>{overview}</ScrollView>}
      {list}
    </View>
  );
}

const keyOf = (reading: Reading) => String(reading.id);

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  row: { width: "100%", maxWidth: 640, alignSelf: "center", marginBottom: spacing.md },
  day: { marginTop: spacing.md, marginBottom: spacing.sm },
  header: { gap: spacing.lg },
  columns: { flex: 1, flexDirection: "row", width: "100%", maxWidth: 1240, alignSelf: "center" },
  list: { flex: 1 },
  count: { marginVertical: spacing.sm },
  report: { minHeight: 60 },
  overview: { gap: spacing.xl },
  listIntro: { marginTop: spacing.md },
  message: { flex: 1, width: "100%", maxWidth: 672, alignSelf: "center", padding: spacing.lg, gap: spacing.lg },
});
