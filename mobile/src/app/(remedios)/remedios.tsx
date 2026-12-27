import React, { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { AsNeededSection } from "@/components/medications/as-needed-section";
import { ReminderForm } from "@/components/medications/reminder-form";
import { describeDay, nextDoseDay } from "@/components/medications/treatment-draft";
import { useTreatment } from "@/components/medications/use-treatment";
import { AlarmCheck } from "@/components/settings/alarm-check";
import { plural } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import { describeTimes, formatDay } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { useStockMarks } from "@/components/settings/use-stock-left";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/Icon";
import { useTwoColumns } from "@/components/use-layout";
import { confirm } from "@/lib/confirm";
import { addDays, doseDay } from "@/lib/dates";
import { groupReminders, treatmentDaysUntilOut, treatmentStock, type Treatment } from "@/lib/treatments";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";

/** A partir de quantos dias avisar que o remédio está acabando. */
const LOW_STOCK_DAYS = 7;

/** `days`: em quantos dias falta para alguma dose, contando de hoje. Por isso a data, e não "mais N dias": a dose de hoje pode já ter sido tomada. */
function stockWarning(left: number, units: number, days: number, now: Date): string | null {
  if (left === 0) return "Acabou, pelo que marcou.";
  if (left < units || days === 0) return "Não há o bastante para a próxima dose.";
  if (days > LOW_STOCK_DAYS) return null;
  if (days === 1) return "Não dá para todas as doses de amanhã, pelo que marcou.";
  return `Dura até ${formatDay(addDays(doseDay(4, now), days - 1)).slice(0, 5)}, pelo que marcou.`;
}

/** Todos os remédios. Em tela larga, o escolhido abre ao lado da lista. */
export default function MedicationsScreen() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const wide = useTwoColumns();
  const { dataOwner, reminders, loading, loadError, fetchReadings } = useAppStore();
  const marks = useStockMarks();
  const [selection, setSelection] = useState<{ id: number; owner: number } | null>(null);
  const dirty = useRef(false);
  const onDirty = useCallback((value: boolean) => { dirty.current = value; }, []);

  // Os ids se repetem entre contas: o escolhido em uma não vale na outra.
  const selected = useTreatment(selection?.owner === dataOwner ? selection.id : undefined);
  const treatments = groupReminders(reminders);
  const now = new Date();
  const hasEnded = (treatment: Treatment) => treatment.reminders.every(({ hour, plan }) => !!plan.endsOn && plan.endsOn < doseDay(hour, now));
  const add = () => router.push("/(remedios)/remedio");
  const close = () => { dirty.current = false; setSelection(null); };

  const open = async (treatment: Treatment) => {
    const [{ id }] = treatment.reminders;
    if (!wide) return router.push({ pathname: "/(remedios)/remedio", params: { id: String(id) } });
    if (treatment.id === selected?.id) return;
    if (selected && dirty.current && !await confirm({
      title: "Trocar sem salvar?", message: `O que você mudou em ${selected.name} será perdido.`, confirmLabel: "Trocar sem salvar", destructive: true,
    })) return;
    dirty.current = false;
    setSelection({ id, owner: dataOwner });
  };

  if (loadError) {
    return <Screen title="Remédios"><ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} /></Screen>;
  }
  if (!reminders.length) {
    return (
      <Screen title="Remédios">
        {loading ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Carregando…</Text>
        ) : (
          <>
            <EmptyState
              icon="pill"
              title="Nenhum remédio cadastrado"
              message="Diga o nome e o horário da sua receita. O app avisa na hora, e você marca quando tomar."
              action={{ label: "Adicionar remédio", onPress: add }}
            />
            <AsNeededSection />
          </>
        )}
      </Screen>
    );
  }

  const row = (treatment: Treatment) => {
    const { name, plan, enabled } = treatment;
    const ended = hasEnded(treatment);
    const days = marks && !ended ? treatmentDaysUntilOut(treatment, marks, now) : null;
    const left = marks && !ended ? treatmentStock(treatment, marks) : null;
    const nextDay = plan.everyDays ? treatment.reminders.flatMap(item => nextDoseDay([item], item.plan, now) ?? []).sort()[0] : null;
    const lines = [
      plan.dose, ...describeTimes(treatment.reminders, plan),
      nextDay && `Próxima dose: ${describeDay(nextDay, now)}`,
      ended ? `Terminou em ${formatDay(plan.endsOn!)}` : plan.endsOn && `Até ${formatDay(plan.endsOn)}`,
      !ended && !enabled && "Sem aviso",
      left !== null && left > 0 && `${left === 1 ? "Resta" : "Restam"} ${plural(left, "comprimido", "comprimidos")}`,
    ].filter(Boolean) as string[];
    const warning = left === null || days === null ? null : stockWarning(left, plan.units, days, now);
    const active = treatment.id === selected?.id;
    return (
      <Pressable
        key={`${dataOwner}-${treatment.id}`} onPress={() => { void open(treatment); }}
        accessibilityRole="button" accessibilityLabel={[name, ...lines, warning].filter(Boolean).join(". ")} accessibilityHint="Abre para mudar ou excluir"
        aria-selected={active} style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={[styles.row, { borderColor: active ? colors.accent : "transparent" }, active && { backgroundColor: colors.accentSoft }]}>
          <Icon name="pill" size={28} color={ended ? colors.tertiaryLabel : colors.accent} />
          <View style={styles.text}>
            <Text style={[type.headline, { color: colors.label }]}>{name}</Text>
            {lines.map(line => <Text key={line} style={[type.callout, { color: colors.secondaryLabel }]}>{line}</Text>)}
            {warning && (
              <View style={styles.warning}>
                <Icon name="alert" size={20} color={colors.warning.text} />
                <Text style={[type.callout, styles.text, { color: colors.warning.text }]}>{warning}</Text>
              </View>
            )}
          </View>
          <Icon name="forward" size={26} color={colors.tertiaryLabel} />
        </Card>
      </Pressable>
    );
  };

  // Só quem espera um aviso precisa saber se ele pode tocar.
  const check = treatments.some(treatment => treatment.enabled && !hasEnded(treatment)) && <Card><AlarmCheck brief /></Card>;

  return (
    <View style={[styles.columns, { backgroundColor: colors.secondarySystemBackground }]}>
      {/* Ao virar o tablet em pé com um remédio aberto, fica só ele: o que foi digitado não se perde. */}
      <View style={[styles.list, !wide && selected && styles.hidden]}>
        <Screen title="Remédios">
          <Button title="Adicionar remédio" icon="add" onPress={add} style={styles.add} />
          <View style={styles.rows}>{treatments.map(row)}</View>
          <AsNeededSection />
          <Card><LinkRow title="Corrigir doses dos últimos dias" icon="calendar" onPress={() => router.push("/(remedios)/doses")} /></Card>
          {check}
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            Siga sempre a receita do seu médico. O PressãoViva não indica remédio, dose nem horário.
          </Text>
        </Screen>
      </View>
      {selected && (
        <View style={[styles.detail, { backgroundColor: colors.systemBackground }]}>
          <ReminderForm key={`${dataOwner}-${selection?.id}`} treatment={selected} beside onDone={close} onDirty={onDirty} />
          {!wide && <Button title="Voltar à lista" icon="back" variant="secondary" style={styles.back} onPress={close} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: "row" },
  list: { flex: 1 },
  detail: { flex: 1 },
  hidden: { display: "none" },
  add: { minHeight: 60 },
  rows: { gap: spacing.md },
  row: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 2, padding: spacing.md + 2 },
  text: { flex: 1, gap: 2 },
  warning: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs, marginTop: 2 },
  pressed: { opacity: 0.75 },
  back: { margin: spacing.lg },
});
