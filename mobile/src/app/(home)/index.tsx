import React, { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { AsNeededToday } from "@/components/home/as-needed-today";
import { BigPressure, DisplayText } from "@/components/home/display-text";
import { FamilyToday } from "@/components/home/family-today";
import { NowCard } from "@/components/home/now-card";
import { LoadError, Page, WhenReady } from "@/components/home/page";
import { RecentAlert } from "@/components/home/recent-alert";
import { greeting, longMoment, plural, weekDaysLabel, weekStep, weekTarget } from "@/components/home/texts";
import { BlockedDoses, TodayDoses } from "@/components/home/today-doses";
import { useClock } from "@/components/home/use-clock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { GradientButton } from "@/components/ui/gradient-button";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section";
import { SyncStatus } from "@/components/ui/sync-status";
import { WeekStrip } from "@/components/ui/week-strip";
import { useTwoColumns } from "@/components/use-layout";
import { classifyPressure } from "@/lib/bpClassification";
import { dueDoses } from "@/lib/due-doses";
import { weekProgress } from "@/lib/measurementWeek";
import { weeklyGoal } from "@/lib/readingStats";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";

export default function TodayScreen() {
  const colors = useAppColors();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.secondarySystemBackground }]} edges={["top"]}>
      <WhenReady>{() => <Today />}</WhenReady>
    </SafeAreaView>
  );
}

/** O que fazer agora vem primeiro: o remédio da hora, ou medir. A última medição está sempre à vista. */
function Today() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const wide = useTwoColumns();
  const now = useClock();
  const readings = useAppStore(state => state.readings);
  const doses = useAppStore(state => state.doses);
  const loadError = useAppStore(state => state.loadError);
  const name = useAppStore(state => state.profile.name);
  const purpose = useAppStore(state => state.about.purpose);
  const week = useAppStore(state => state.week);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await useAppStore.getState().fetchReadings();
    } finally {
      setRefreshing(false);
    }
  };
  const today = format(now, "EEEE, d 'de' MMMM", { locale: ptBR });
  const due = dueDoses(doses, now);

  const heading = (
    <View>
      <DisplayText name="largeTitle" accessibilityRole="header">{greeting(now, name)}</DisplayText>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>{today[0].toUpperCase() + today.slice(1)}</Text>
    </View>
  );
  // A chave refaz o cartão quando uma das doses é marcada ou chega outro horário.
  const card = due.at && <NowCard key={due.now.map(dose => dose.key).join()} doses={due.now} at={due.at} now={now} />;
  const alert = readings.length > 0 && <RecentAlert reading={readings[0]} now={now} />;
  const last = readings.length ? <LastReading reading={readings[0]} now={now} /> : !loadError && (
    <Text style={[type.body, { color: colors.secondaryLabel }]}>
      Tenha o aparelho de pressão por perto. Você digita os números do visor e o app guarda tudo para você.
    </Text>
  );
  const measure = <GradientButton title="Medir a pressão" icon="heart" onPress={() => router.push("/new-reading")} style={styles.measure} />;
  const others = <TodayDoses due={due} now={now} />;
  const family = <FamilyToday now={now} />;
  const asNeeded = <AsNeededToday now={now} />;
  // Quem está na semana guiada, ou usa o app para a consulta, vê o próximo passo dela.
  const guided = (week || purpose === "appointment") && <GuidedWeek readings={readings} now={now} />;
  const thisWeek = readings.length > 0 && <ThisWeek readings={readings} now={now} />;

  return (
    <Page
      wide={wide}
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.systemBackground} />}
    >
      {wide ? (
        <View style={styles.columns}>
          <View style={styles.column}>
            {heading}
            {loadError && <LoadError message={loadError} />}
            {alert}
            <BlockedDoses />
            {card ? <>{card}{others}{asNeeded}</> : <>{measure}{last}</>}
          </View>
          <View style={styles.column}>
            {card ? <>{measure}{last}{family}{guided}{thisWeek}</> : <>{others}{asNeeded}{family}{guided}{thisWeek}</>}
            <SyncStatus />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.column}>
            {heading}
            {loadError && <LoadError message={loadError} />}
            {alert}
            <BlockedDoses />
            {card ? <>{card}{last}{measure}</> : <>{measure}{last}</>}
          </View>
          {others}
          {asNeeded}
          {family}
          {guided}
          {thisWeek}
          <SyncStatus />
        </>
      )}
    </Page>
  );
}

function LastReading({ reading, now }: { reading: Reading; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const result = classifyPressure(reading.systolic, reading.diastolic);
  const moment = longMoment(reading.created_at, now);
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/result", params: { id: String(reading.id) } })}
      accessibilityRole="button"
      accessibilityLabel={[`Última medição: pressão ${reading.systolic} por ${reading.diastolic}`, result.label, moment].join(". ")}
      accessibilityHint="Abre o resultado desta medição"
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card style={styles.last}>
        <View style={styles.lastTop}>
          <Text style={[type.subhead, styles.grow, { color: colors.secondaryLabel }]}>Última medição</Text>
          <Icon name="forward" size={26} color={colors.tertiaryLabel} />
        </View>
        <View style={styles.pressure}>
          <BigPressure systolic={reading.systolic} diastolic={reading.diastolic} reserved={36} />
          <Badge label={result.label} tone={result.tone} />
        </View>
        <Text style={[type.body, { color: colors.secondaryLabel }]}>{moment}</Text>
      </Card>
    </Pressable>
  );
}

function ThisWeek({ readings, now }: { readings: Reading[]; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  return (
    <Card style={styles.week}>
      <Text accessibilityRole="header" style={[type.subhead, { color: colors.secondaryLabel }]}>Dias medidos nesta semana</Text>
      <WeekStrip days={weeklyGoal(readings, now).days} />
    </Card>
  );
}

function GuidedWeek({ readings, now }: { readings: Reading[]; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const week = useAppStore(state => state.week);
  const open = () => router.push("/week");

  if (!week) {
    return (
      <Section title="Semana de medição">
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Descubra sua média em casa, medindo de manhã e à noite por alguns dias.</Text>
        <Button title="Ver como funciona" variant="secondary" onPress={open} />
      </Section>
    );
  }
  const progress = weekProgress(week, readings, now);
  const step = weekStep(progress, now);
  const finished = progress.completeDays >= 4 ? "Semana concluída. Veja sua média e o relatório." : `A semana terminou com ${plural(progress.completeDays, "dia completo", "dias completos")}.`;
  return (
    <Section title="Semana de medição">
      <Text style={[type.body, { color: colors.label }]}>{step?.text ?? finished}</Text>
      <ProgressBar progress={progress.completeDays / weekTarget(progress)} label={weekDaysLabel(progress)} />
      <Button title={step ? "Ver a semana" : "Ver resultado"} variant="secondary" onPress={open} />
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { paddingTop: spacing.lg },
  columns: { flexDirection: "row", gap: spacing.xxl },
  column: { flex: 1, gap: spacing.lg },
  measure: { minHeight: 72 },
  last: { gap: spacing.xs },
  lastTop: { flexDirection: "row", alignItems: "center" },
  grow: { flex: 1 },
  pressure: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.sm, rowGap: spacing.xs },
  week: { gap: spacing.md },
  pressed: { opacity: 0.75 },
});
