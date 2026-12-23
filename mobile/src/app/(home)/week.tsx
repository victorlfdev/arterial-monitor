import React, { useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useRouter, type Href } from "expo-router";
import { BigPressure } from "@/components/home/display-text";
import { LoadError, Page, WhenReady } from "@/components/home/page";
import { plural, weekDaysLabel, weekStep, weekTarget } from "@/components/home/texts";
import { useClock } from "@/components/home/use-clock";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section";
import { assessHomeAverage } from "@/lib/bpClassification";
import { confirm } from "@/lib/confirm";
import { dayToDate } from "@/lib/dates";
import { READINGS_PER_PERIOD, weekProgress, type WeekProgress } from "@/lib/measurementWeek";
import { periodOf } from "@/lib/readingStats";
import useAppStore from "@/store/useAppStore";
import { maxScale, radius, spacing, useAppColors, useType } from "@/theme";
import type { MeasurementWeek } from "@/types";

const REPORT = "/(graficos)/report" as Href;

const HOW_TO = [
  "Fique 30 minutos sem café, cigarro ou exercício e esvazie a bexiga.",
  "Sente-se com as costas apoiadas e os pés no chão. Descanse 5 minutos.",
  "Apoie o braço na altura do coração e ponha a braçadeira direto na pele.",
  "Meça 3 vezes, em silêncio, com 1 minuto entre cada medida.",
  "De manhã, meça antes de comer e de tomar os remédios.",
];

export default function WeekScreen() {
  return <WhenReady>{() => <Week />}</WhenReady>;
}

/** Executa uma ação por vez e mostra o erro na própria tela. */
function useAction(): [run: (action: () => Promise<void>) => Promise<void>, busy: boolean, error: string | null] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [run, busy, error];
}

function Week() {
  const now = useClock();
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const week = useAppStore(state => state.week);
  const readings = useAppStore(state => state.readings);
  const loadError = useAppStore(state => state.loadError);
  const [run, busy, error] = useAction();

  const progress = week && weekProgress(week, readings, now);
  const step = progress && weekStep(progress, now);
  // Sem próximo passo, a semana acabou: por prazo ou por estar completa.
  const finished = !!progress && !step;
  const start = () => run(async () => {
    const store = useAppStore.getState();
    // Na última noite já não há o que medir, mas o prazo só vence à meia-noite.
    if (finished) await store.endWeek();
    await store.startWeek();
  });
  const end = () => run(async () => {
    const sure = await confirm({
      title: "Encerrar a semana de medição?",
      message: "Suas medições continuam no histórico e no relatório.",
      confirmLabel: "Encerrar",
      destructive: true,
    });
    if (sure) await useAppStore.getState().endWeek();
  });
  const failure = error && (
    <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, { color: colors.danger.text }]}>{error}</Text>
  );

  if (!week || !progress) {
    return (
      <Page>
        {loadError && <LoadError message={loadError} />}
        <Intro />
        <View style={styles.group}>
          {periodOf(now).period !== "morning" && (
            <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
              Você pode começar hoje ou amanhã de manhã, para aproveitar o primeiro dia inteiro.
            </Text>
          )}
          {failure}
          <Button title="Começar a semana" onPress={start} loading={busy} />
        </View>
        <HowTo />
      </Page>
    );
  }

  const ready = progress.status === "ready" || progress.status === "complete";
  const missed = finished && !ready;
  return (
    <Page>
      {loadError && <LoadError message={loadError} />}
      {missed ? (
        <Banner
          tone="info" title="A semana terminou"
          message={`Foram ${weekDaysLabel(progress)}, o mínimo para calcular a média. As medidas feitas continuam valendo no seu histórico. Se quiser, comece outra semana.`}
        />
      ) : finished ? (
        <Banner tone="info" title="Semana de medição concluída" message={`Você completou ${plural(progress.completeDays, "dia", "dias")}. Leve o relatório ao seu médico.`} />
      ) : (
        <Section title="Próximo passo">
          <Text style={[type.body, { color: colors.label }]}>{step?.text}</Text>
          {step?.now && <Button title="Medir agora" onPress={() => router.push("/new-reading")} />}
        </Section>
      )}

      {ready && progress.average && <Average average={progress.average} total={progress.totalReadings} />}
      {ready && <Button title="Abrir relatório para o médico" icon="document" variant={finished ? "primary" : "secondary"} onPress={() => router.push(REPORT)} />}

      <Section title="Dia por dia">
        <ProgressBar progress={progress.completeDays / weekTarget(progress)} label={weekDaysLabel(progress)} />
        <Days week={week} progress={progress} today={periodOf(now).day} />
      </Section>

      <View style={styles.group}>
        {failure}
        {finished
          ? <Button title="Começar uma nova semana" variant={missed ? "primary" : "secondary"} onPress={start} loading={busy} />
          : <Button title="Encerrar esta semana" variant="ghost" onPress={end} loading={busy} />}
      </View>
      {!finished && <HowTo />}
    </Page>
  );
}

function Intro() {
  const colors = useAppColors();
  const type = useType();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>Uma semana para conhecer sua média</Text>
      <Text style={[type.body, { color: colors.label }]}>
        Faça 3 medidas de manhã e 3 à noite, por 4 a 6 dias, em até 7 dias corridos. Pode pular um dia.
      </Text>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        A média de vários dias mostra melhor como está sua pressão em casa. No fim, você leva um relatório ao médico.
      </Text>
    </View>
  );
}

function HowTo() {
  const colors = useAppColors();
  const type = useType();
  return (
    <Section title="Como medir direito">
      <View style={styles.group}>
        {HOW_TO.map((text, index) => (
          <View key={text} accessible accessibilityLabel={`${index + 1}. ${text}`} style={styles.step}>
            <View style={[styles.number, { backgroundColor: colors.tealSoft }]}>
              <Text maxFontSizeMultiplier={maxScale.fixed} style={[type.subhead, { color: colors.label }]}>{index + 1}</Text>
            </View>
            <Text style={[type.body, styles.stepText, { color: colors.label }]}>{text}</Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

function Average({ average, total }: { average: { systolic: number; diastolic: number }; total: number }) {
  const colors = useAppColors();
  const type = useType();
  const systolic = Math.round(average.systolic);
  const diastolic = Math.round(average.diastolic);
  return (
    <Section title="Sua média na semana">
      <View accessible accessibilityLabel={`Média de ${systolic} por ${diastolic} milímetros de mercúrio, em ${plural(total, "medida", "medidas")}`} style={styles.pressure}>
        <BigPressure systolic={systolic} diastolic={diastolic} />
        <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg</Text>
      </View>
      {/* Avalia o mesmo número que aparece na tela. */}
      <Text style={[type.body, { color: colors.label }]}>
        {assessHomeAverage(systolic, diastolic).label}, em {plural(total, "medida", "medidas")}.
      </Text>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>Quem interpreta este resultado é o seu médico. Não mude remédios por conta própria.</Text>
    </Section>
  );
}

function Days({ week, progress, today }: { week: MeasurementWeek; progress: WeekProgress; today: string }) {
  const colors = useAppColors();
  const type = useType();
  const count = (done: number) => `${Math.min(done, READINGS_PER_PERIOD)} de ${READINGS_PER_PERIOD}`;
  return (
    <View key={week.id}>
      {progress.days.map((day, index) => {
        const isToday = day.day === today;
        const future = day.day > today;
        const color = future ? colors.tertiaryLabel : colors.label;
        const name = `${isToday ? "Hoje, " : ""}${format(dayToDate(day.day), "EEEE, d", { locale: ptBR })}`;
        return (
          <View
            key={day.day}
            accessible
            accessibilityLabel={`Dia ${index + 1}, ${name}. ${future ? "Ainda vai chegar." : `Manhã: ${count(day.morning)}. Noite: ${count(day.evening)}.${day.complete ? " Dia completo." : ""}`}`}
            style={[styles.day, { borderTopColor: colors.separator }, index === 0 && styles.firstDay, isToday && [styles.today, { backgroundColor: colors.accentSoft }]]}
          >
            <View style={styles.dayName}>
              <Text style={[isToday ? type.subhead : type.callout, { color }]}>{name}</Text>
              {day.complete && (
                <View style={styles.done}>
                  <Icon name="check-circle" size={20} color={colors.success.text} />
                  <Text style={[type.footnote, { color: colors.success.text }]}>Dia completo</Text>
                </View>
              )}
            </View>
            {!future && (
              <View style={styles.counts}>
                {([["Manhã", day.morning], ["Noite", day.evening]] as const).map(([label, done]) => (
                  <Text key={label} style={[type.footnote, { color: colors.secondaryLabel }]}>
                    {label}: <Text style={{ color: colors.label, fontWeight: done >= READINGS_PER_PERIOD ? "700" : "400" }}>{count(done)}</Text>
                  </Text>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  step: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  number: { width: 32, height: 32, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  stepText: { flex: 1, paddingTop: spacing.xs },
  pressure: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: spacing.sm },
  day: { minHeight: 56, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: spacing.md, rowGap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  firstDay: { borderTopWidth: 0 },
  today: { borderTopWidth: 0, borderRadius: radius.md, paddingHorizontal: spacing.md, marginHorizontal: -spacing.md },
  dayName: { gap: 2, flexShrink: 1 },
  done: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  counts: { gap: 2 },
});
