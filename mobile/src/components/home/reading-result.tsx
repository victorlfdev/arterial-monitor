import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AudienceNote } from "@/components/home/audience-note";
import { BigPressure } from "@/components/home/display-text";
import { Call192Button, SevereSymptomNotice } from "@/components/home/emergency";
import { Page, WhenReady } from "@/components/home/page";
import { needsEmergencyNotice } from "@/components/home/reading-form-model";
import { longMoment, weekDaysLabel, weekStep, weekTarget } from "@/components/home/texts";
import { useClock } from "@/components/home/use-clock";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { useOwnerChanged } from "@/components/use-owner-changed";
import { ageOn } from "@/lib/age";
import { confirm } from "@/lib/confirm";
import { REFERENCE_NOTE, classifyPressure, guidanceFor } from "@/lib/bpClassification";
import { weekProgress } from "@/lib/measurementWeek";
import { weeklyGoal } from "@/lib/readingStats";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";

/** O resultado de uma medição. `inHistory`: aberta da lista do Histórico, na pilha dele. */
export function ReadingResult({ inHistory = false }: { inHistory?: boolean }) {
  const { id, mode, from } = useLocalSearchParams<{ id?: string; mode?: string; from?: string }>();
  const changed = useOwnerChanged(id);
  return <WhenReady key={id}>{() => <Result id={changed ? NaN : Number(id)} justSaved={mode === "new"} fromHistory={from === "history"} inHistory={inHistory} />}</WhenReady>;
}

function Result({ id, justSaved, fromHistory, inHistory }: { id: number; justSaved: boolean; fromHistory: boolean; inHistory: boolean }) {
  const router = useRouter();
  const reading = useAppStore(state => state.readings.find(item => item.id === id));
  /** Excluir some com a medição antes de a tela fechar. */
  const [leaving, setLeaving] = useState(false);
  const finish = () => {
    if (inHistory) return router.dismissTo("/historico");
    router.dismissTo("/");
    // Quem veio do Histórico volta para lá, com a pilha de Início já limpa.
    if (fromHistory) router.navigate("/historico");
  };

  if (!reading) {
    if (leaving) return <Page>{null}</Page>;
    return (
      <Page>
        <EmptyState
          icon="search" title="Medição não encontrada" message="Ela pode ter sido excluída."
          action={{ label: inHistory ? "Voltar ao histórico" : "Voltar ao início", onPress: finish }}
        />
      </Page>
    );
  }
  const remove = async () => {
    const sure = await confirm({
      title: "Excluir esta medição?",
      message: `A medição ${reading.systolic}/${reading.diastolic} sai do seu histórico e não pode ser recuperada.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!sure) return;
    setLeaving(true);
    try {
      await useAppStore.getState().deleteReading(reading.id);
      showToast({ message: "Medição excluída.", type: "success" });
      finish();
    } catch (error) {
      setLeaving(false);
      showToast({ message: (error as Error).message, type: "error" });
    }
  };
  return <Found reading={reading} justSaved={justSaved} fromHistory={fromHistory || inHistory} onFinish={finish} onDelete={remove} />;
}

interface FoundProps { reading: Reading; justSaved: boolean; fromHistory: boolean; onFinish: () => void; onDelete: () => void }

function Found({ reading, justSaved, fromHistory, onFinish, onDelete }: FoundProps) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const now = useClock();
  const readings = useAppStore(state => state.readings);
  const week = useAppStore(state => state.week);

  const { systolic, diastolic } = reading;
  const category = classifyPressure(systolic, diastolic);
  const { birthDate, pregnant } = useAppStore(state => state.about);
  const context = { pregnant, age: ageOn(birthDate, now) };
  const guidance = guidanceFor(systolic, diastolic, context);
  const severe = needsEmergencyNotice(systolic, diastolic, reading.symptoms, context);
  const urgent = guidance.level === "urgent";
  // Com alerta na tela, nada de metas: a pessoa precisa ler o alerta.
  const showProgress = justSaved && !urgent && !severe;

  const guided = week && weekProgress(week, readings, now);
  const step = guided && weekStep(guided, now);
  const goal = weeklyGoal(readings, now);
  const nextIsNow = showProgress && !!step?.now;

  const measure = () => router.push("/new-reading");
  const repeat = guidance.actions.includes("repeat");
  const outlined = { backgroundColor: colors.systemBackground };

  return (
    <Page>
      <View
        accessible
        accessibilityLabel={`Pressão ${systolic} por ${diastolic} milímetros de mercúrio. ${category.label}. ${longMoment(reading.created_at, now)}`}
        style={styles.hero}
      >
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>{longMoment(reading.created_at, now)}</Text>
        <View style={styles.pressure}>
          <BigPressure systolic={systolic} diastolic={diastolic} />
          <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg</Text>
        </View>
        <Badge label={category.label} tone={category.tone} />
      </View>

      <View style={styles.group}>
        {severe && <SevereSymptomNotice symptoms={reading.symptoms} />}
        <Banner tone={guidance.level} title={guidance.title} message={guidance.message}>
          {guidance.actions.includes("call192") && !severe && <Call192Button />}
          {repeat && !nextIsNow && <Button title="Medir de novo" variant="secondary" style={outlined} onPress={measure} />}
        </Banner>
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{REFERENCE_NOTE}</Text>
        <AudienceNote />
      </View>

      {showProgress && (guided && step ? (
        <Section title="Semana de medição">
          <Text style={[type.body, { color: colors.label }]}>{step.text}</Text>
          <ProgressBar progress={guided.completeDays / weekTarget(guided)} label={weekDaysLabel(guided)} />
        </Section>
      ) : (
        <ProgressBar
          progress={goal.measuredDays / goal.goal}
          label={goal.reached ? `Meta da semana cumprida: ${goal.measuredDays} dias com medição` : `${goal.measuredDays} de ${goal.goal} dias nesta semana`}
        />
      ))}

      <Details reading={reading} />

      <View style={styles.actions}>
        {nextIsNow && <Button title="Fazer a próxima medida" onPress={measure} />}
        <Button title="Concluir" variant={nextIsNow || urgent || severe ? "secondary" : "primary"} onPress={onFinish} />
        <Button
          title="Editar" icon="edit" variant="ghost"
          onPress={() => router.push({ pathname: "/new-reading", params: { id: String(reading.id), ...(fromHistory ? { from: "history" } : {}) } })}
        />
        {!justSaved && <Button title="Excluir" icon="trash" variant="ghost" onPress={onDelete} />}
      </View>
    </Page>
  );
}

function Details({ reading }: { reading: Reading }) {
  const colors = useAppColors();
  const type = useType();
  const rows: { icon: IconName; text: string }[] = [];
  if (reading.heart_rate) rows.push({ icon: "heart", text: `Pulso: ${reading.heart_rate} batimentos por minuto` });
  if (reading.arm) rows.push({ icon: "hand", text: reading.arm === "left" ? "Braço esquerdo" : "Braço direito" });
  if (reading.medication_used !== null || reading.medication_name) {
    rows.push({
      icon: "pill",
      text: reading.medication_used === 0 ? "Não tomou o remédio antes de medir" : `Tomou ${reading.medication_name ?? "o remédio"} antes de medir`,
    });
  }
  if (reading.symptoms) rows.push({ icon: "symptom", text: reading.symptoms });
  if (reading.notes) rows.push({ icon: "notes", text: reading.notes });
  if (reading.sync_error) rows.push({ icon: "cloud-off", text: `Não sincronizada: ${reading.sync_error}` });
  if (!rows.length) return null;
  return (
    <View style={styles.group}>
      {rows.map(row => (
        <View key={row.icon} style={styles.row}>
          <Icon name={row.icon} size={22} color={colors.tertiaryLabel} />
          <Text style={[type.body, styles.rowText, { color: colors.secondaryLabel }]}>{row.text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: spacing.sm },
  pressure: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: spacing.sm },
  group: { gap: spacing.md },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  rowText: { flex: 1 },
  actions: { gap: spacing.sm },
});
