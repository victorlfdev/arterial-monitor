import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { ChipGroup } from "@/components/history/chip-group";
import { periods } from "@/components/history/history-data";
import { ReportPreview } from "@/components/history/report-preview";
import { Banner } from "@/components/ui/banner";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { GradientButton } from "@/components/ui/gradient-button";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { SwitchRow } from "@/components/ui/switch-row";
import { reportAsNeeded, reportDays, reportDoses, reportRange, summarizeReport } from "@/lib/report";
import { getWeeks } from "@/services/localDB";
import { shareReport } from "@/services/report";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { DoseMark, Intake, MeasurementWeek } from "@/types";

export default function ReportScreen() {
  const colors = useAppColors();
  const type = useType();
  const readings = useAppStore(state => state.readings);
  const reminders = useAppStore(state => state.reminders);
  const about = useAppStore(state => state.about);
  const doses = useAppStore(state => state.doses);
  const loadDoseMarks = useAppStore(state => state.loadDoseMarks);
  const asNeeded = useAppStore(state => state.asNeeded);
  const intakes = useAppStore(state => state.intakes);
  const loadIntakes = useAppStore(state => state.loadIntakes);
  const owner = useAppStore(state => state.dataOwner);
  const activeWeek = useAppStore(state => state.week);
  const profileName = useAppStore(state => state.profile.name);
  const loading = useAppStore(state => state.loading);
  const loadError = useAppStore(state => state.loadError);
  const today = useAppStore(state => state.today);
  const fetchReadings = useAppStore(state => state.fetchReadings);

  const [choice, setChoice] = useState<number | "week">(7);
  const [lastWeek, setLastWeek] = useState<MeasurementWeek | null>(null);
  const [marks, setMarks] = useState<DoseMark[]>([]);
  // Com a dona: as tomadas de uma conta não aparecem na prévia de outra.
  const [taken, setTaken] = useState<{ owner: number; intakes: Intake[] } | null>(null);
  const [includeDoses, setIncludeDoses] = useState(true);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = typedName ?? profileName;

  // O store só guarda a semana em andamento; a última encerrada vem do banco.
  useEffect(() => {
    let current = true;
    getWeeks()
      .then(weeks => { if (current) setLastWeek(weeks[0] ?? null); })
      .catch(reason => console.warn("Semana guiada não carregada:", reason));
    return () => { current = false; };
  }, [activeWeek, loading]);

  useEffect(() => {
    let current = true;
    loadDoseMarks()
      .then(loaded => { if (current) setMarks(loaded); })
      .catch(reason => console.warn("Doses marcadas não carregadas:", reason));
    return () => { current = false; };
  }, [doses, loadDoseMarks]);

  // O store só guarda as tomadas dos últimos 7 dias; o período pode ser maior.
  useEffect(() => {
    let current = true;
    loadIntakes()
      .then(loaded => { if (current) setTaken({ owner, intakes: loaded }); })
      .catch(reason => console.warn("Remédios se necessário não carregados:", reason));
    return () => { current = false; };
  }, [intakes, owner, loadIntakes]);

  const { options, period, range, now, summary } = useMemo(() => {
    const at = new Date();
    const chosen = choice === "week" && lastWeek ? { week: lastWeek } : { days: choice === "week" ? 7 : choice };
    const window = reportRange(chosen, at);
    const choices: { value: number | "week"; label: string }[] = periods.map(days => ({ value: days, label: `${days} dias` }));
    if (lastWeek) {
      const { first, last } = reportDays(reportRange({ week: lastWeek }, at), at);
      const [start, end] = [first, last].map(day => format(day, "dd/MM"));
      choices.push({ value: "week", label: `Semana guiada, ${start === end ? `desde ${start}` : `${start} a ${end}`}` });
    }
    return { options: choices, period: chosen, range: window, now: at, summary: summarizeReport({ ...window, readings }) };
    // `today` refaz o período quando o dia vira; `doses` e `intakes`, para entrar o que foi marcado com a tela aberta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice, lastWeek, readings, today, doses, intakes]);

  const marked = useMemo(() => reportDoses(range, { reminders, marks, now }), [range, reminders, marks, now]);

  const occasional = useMemo(
    () => (taken?.owner === owner ? reportAsNeeded(range, { medications: asNeeded, intakes: taken.intakes }) : []), [range, asNeeded, taken, owner]);

  const share = async () => {
    setSharing(true);
    setError(null);
    try {
      await shareReport({ ...period, name, includeDoses });
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSharing(false);
    }
  };

  if (loadError) {
    return <View style={styles.content}><ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} /></View>;
  }
  if (loading && !readings.length) {
    return <View style={styles.content}><ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando medições" /></View>;
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.content}>
        <ChipGroup
          label="Período do relatório"
          options={options}
          value={choice}
          onChange={value => { setChoice(value); setError(null); }}
        />
        {summary.count === 0 ? (
          <EmptyState icon="document" title="Sem medições neste período" message={readings.length
              ? "Escolha outro período ou registre uma medição para gerar o relatório."
              : "O relatório reúne suas medições. Registre a primeira para começar."} />
        ) : (
          <>
            <Field
              label="Nome no relatório (opcional)"
              value={name}
              onChangeText={setTypedName}
              hint="Ajuda o médico a saber de quem são as medidas."
              autoComplete="name"
              autoCapitalize="words"
              maxLength={80}
            />
            <Section title="O que vai no relatório">
              {marked.rows.length || occasional.length ? (
                <SwitchRow
                  label="Incluir as doses de remédio"
                  description="Quantas você marcou como tomadas ou puladas, com o motivo, e quantas ficaram sem marcação. Também os remédios tomados se necessário."
                  value={includeDoses}
                  onValueChange={setIncludeDoses}
                />
              ) : null}
              <ReportPreview name={name} range={range} now={now} summary={summary} reminders={reminders} about={about} doses={includeDoses ? marked : null} asNeeded={includeDoses ? occasional : null} />
            </Section>
            <View style={styles.share}>
              <Text style={[type.body, { color: colors.label }]}>
                O arquivo tem dados da sua saúde. Ele só vai para quem você escolher.
              </Text>
              {error ? <Banner tone="attention" title="O relatório não foi gerado" message={error} /> : null}
              <GradientButton title={sharing ? "Preparando o PDF…" : "Compartilhar PDF"} loading={sharing} onPress={() => { void share(); }} />
              {Platform.OS === "web" ? (
                <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                  O navegador abre a janela de impressão. Nela, escolha “Salvar como PDF”.
                </Text>
              ) : null}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 672, alignSelf: "center", padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.xxl },
  share: { gap: spacing.md },
});
