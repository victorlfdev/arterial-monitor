import React, { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { BigPressure, DisplayText } from "@/components/home/display-text";
import { LoadError, Page, WhenReady } from "@/components/home/page";
import { greeting, longMoment, plural, weekDaysLabel, weekStep, weekTarget } from "@/components/home/texts";
import { TodayDoses } from "@/components/home/today-doses";
import { useClock } from "@/components/home/use-clock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { GradientButton } from "@/components/ui/gradient-button";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SyncStatus } from "@/components/ui/sync-status";
import { WeekStrip } from "@/components/ui/week-strip";
import { classifyPressure } from "@/lib/bpClassification";
import { weekProgress } from "@/lib/measurementWeek";
import { periodOf, readingStreaks, todayStatus, weeklyGoal } from "@/lib/readingStats";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Purpose, Reading } from "@/types";

/** O que a pessoa veio fazer aparece logo depois de "Nova medição". */
const ORDER = {
  pressure: ["last", "doses", "week", "guided"],
  medication: ["doses", "last", "week", "guided"],
  appointment: ["guided", "last", "doses", "week"],
} as const satisfies Record<Purpose, readonly string[]>;

export default function HomeScreen() {
  const colors = useAppColors();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.secondarySystemBackground }]} edges={["top"]}>
      <WhenReady>{() => <Home />}</WhenReady>
    </SafeAreaView>
  );
}

function Home() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const now = useClock();
  const readings = useAppStore(state => state.readings);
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
  const measure = () => router.push("/new-reading");
  const today = format(now, "EEEE, d 'de' MMMM", { locale: ptBR });

  const order = ORDER[purpose ?? "pressure"];
  const sections = {
    last: readings.length > 0 && <LastReading reading={readings[0]} now={now} />,
    doses: <TodayDoses />,
    week: <ThisWeek readings={readings} now={now} />,
    guided: <GuidedWeek readings={readings} now={now} />,
  };

  return (
    <Page
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.systemBackground} />}
    >
      <View>
        <DisplayText name="largeTitle" accessibilityRole="header">{greeting(now, name)}</DisplayText>
        <Text style={[type.body, { color: colors.secondaryLabel }]}>{today[0].toUpperCase() + today.slice(1)}</Text>
      </View>

      {loadError && <LoadError message={loadError} />}
      {readings.length ? (
        <>
          <View style={styles.group}>
            <Today readings={readings} now={now} />
            <GradientButton title="Nova medição" onPress={measure} />
          </View>
          {order.map(name => <React.Fragment key={name}>{sections[name]}</React.Fragment>)}
        </>
      ) : !loadError && (
        <>
          {purpose === "medication" && sections.doses}
          <EmptyState
            icon="heart" title="Faça sua primeira medição"
            message="Tenha o aparelho de pressão por perto. Você digita os números do visor e o app guarda tudo para você."
            action={{ label: "Nova medição", onPress: measure }}
          />
          {(purpose === "appointment" || week) && sections.guided}
          {purpose !== "medication" && sections.doses}
        </>
      )}
      <SyncStatus />
    </Page>
  );
}

function Today({ readings, now }: { readings: Reading[]; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const { morning, evening } = todayStatus(readings, now);
  const { period } = periodOf(now);
  // De manhã, a medida da manhã ainda está por fazer; depois do meio-dia, ela não veio.
  const morningText = morning ? "feita" : period === "morning" ? "pendente" : "sem medição";
  const eveningText = evening ? "feita" : "pendente";
  return (
    <View accessible accessibilityLabel={`Hoje: manhã ${morningText}, noite ${eveningText}`} style={styles.today}>
      {([["sun", "Manhã", morning, morningText], ["moon", "Noite", evening, eveningText]] as const).map(([icon, label, done, text]) => (
        <View key={label} style={styles.period}>
          <Icon name={done ? "check-circle" : icon} size={24} color={done ? colors.success.text : colors.secondaryLabel} />
          <Text style={[type.headline, styles.shrink, { color: done ? colors.success.text : colors.label }]}>{label} {text}</Text>
        </View>
      ))}
    </View>
  );
}

function LastReading({ reading, now }: { reading: Reading; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const result = classifyPressure(reading.systolic, reading.diastolic);
  const moment = longMoment(reading.created_at, now);
  const pulse = reading.heart_rate ? `Pulso: ${reading.heart_rate} batimentos por minuto` : null;
  return (
    <Section title="Última medição">
      <Pressable
        onPress={() => router.push({ pathname: "/result", params: { id: String(reading.id) } })}
        accessibilityRole="button"
        accessibilityLabel={[`Pressão ${reading.systolic} por ${reading.diastolic}`, result.label, moment, pulse].filter(Boolean).join(". ")}
        accessibilityHint="Abre o resultado desta medição"
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.last}>
          <View style={styles.lastBody}>
            <View style={styles.pressure}>
              <BigPressure systolic={reading.systolic} diastolic={reading.diastolic} reserved={68} />
              <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg</Text>
            </View>
            <Badge label={result.label} tone={result.tone} />
            <Text style={[type.body, { color: colors.label }]}>{moment}</Text>
            {pulse && <Text style={[type.callout, { color: colors.secondaryLabel }]}>{pulse}</Text>}
          </View>
          <Icon name="forward" size={28} color={colors.tertiaryLabel} />
        </Card>
      </Pressable>
    </Section>
  );
}

function ThisWeek({ readings, now }: { readings: Reading[]; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const pauses = useAppStore(state => state.streakPauses);
  const [busy, setBusy] = useState(false);
  const goal = weeklyGoal(readings, now);
  const { current } = readingStreaks(readings, now, pauses);
  const paused = pauses.includes(periodOf(now).day);
  const measuredToday = goal.days.some(day => day.isToday && day.any);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await useAppStore.getState().togglePauseToday();
    } catch (error) {
      showToast({ message: (error as Error).message, type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Esta semana">
      <WeekStrip days={goal.days} />
      <Text style={[type.body, { color: colors.label }]}>
        {goal.reached
          ? `Meta cumprida: ${goal.measuredDays} dias com medição nesta semana.`
          : `${goal.measuredDays} de ${goal.goal} dias nesta semana.`}
        {current > 1 ? ` Você mede há ${current} dias seguidos.` : ""}
      </Text>
      {/* Pausar só faz diferença quando há sequência a proteger e hoje ainda não teve medição. */}
      {!measuredToday && (paused || current > 0) && (
        <View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            {paused ? "Hoje está pausado: sua sequência continua, mesmo sem medir." : "Não vai conseguir medir hoje? Pause o dia e mantenha sua sequência."}
          </Text>
          <Button title={paused ? "Retomar hoje" : "Pausar hoje"} icon={paused ? "play" : "pause"} variant="ghost" onPress={toggle} disabled={busy} style={styles.textButton} />
        </View>
      )}
    </Section>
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
        <Button title="Ver como funciona" variant="ghost" onPress={open} style={styles.textButton} />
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
      <Button title={step ? "Ver a semana" : "Ver resultado"} variant="ghost" onPress={open} style={styles.textButton} />
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { paddingTop: spacing.lg },
  group: { gap: spacing.lg },
  today: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.xl, rowGap: spacing.sm },
  period: { flexDirection: "row", alignItems: "center", gap: spacing.sm, maxWidth: "100%" },
  shrink: { flexShrink: 1 },
  last: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lastBody: { flex: 1, gap: spacing.sm },
  pressure: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: spacing.sm },
  textButton: { alignSelf: "flex-start", paddingHorizontal: 0 },
  pressed: { opacity: 0.75 },
});
