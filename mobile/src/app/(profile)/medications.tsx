import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { DoseRow } from "@/components/settings/dose-row";
import { errorMessage, formatTime, plural } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import { formatDay, parseCount } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { useStockLeft } from "@/components/settings/use-stock-left";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/Icon";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { doseDay } from "@/lib/dates";
import { describeWeekdays } from "@/lib/schedule";
import { daysUntilOut } from "@/lib/stock";
import { isAlarmSupported } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder } from "@/types";

/** A partir de quantos dias avisar que o remédio está acabando. */
const LOW_STOCK_DAYS = 7;

export default function MedicationsScreen() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const { account, dataOwner, doses, reminders, loading, loadError, fetchReadings, saveReminder } = useAppStore();
  const { state, refresh } = useReminderState();
  const stock = useStockLeft();
  const [busy, setBusy] = useState<number | null>(null);
  const [refused, setRefused] = useState(false);

  const permission = state?.permission ?? false;
  const now = new Date();
  const hasEnded = ({ hour, plan }: MedicationReminder) => !!plan.endsOn && plan.endsOn < doseDay(hour, now);
  const active = reminders.filter(reminder => reminder.enabled && !hasEnded(reminder));
  const blocked = canNotify && !!state && !permission && (refused || active.length > 0);
  const alarmLimited = isAlarmSupported() && permission
    && ((state?.exact === false && active.length > 0) || (state?.fullScreen === false && active.some(reminder => reminder.plan.alarm)));
  const add = () => router.push("/(profile)/reminder");

  // Só o que mudou: o nome ou a hora podem ter sido corrigidos em outro aparelho.
  const setEnabled = async ({ id }: MedicationReminder, enabled: boolean) => {
    if (busy !== null) return;
    setBusy(id);
    try {
      await saveReminder({ id, enabled });
      if (enabled) await refresh();
    } catch (error) {
      if (enabled && !(await refresh()).permission) setRefused(true);
      else showToast({ type: "error", message: errorMessage(error, "Não foi possível alterar o aviso.") });
    } finally {
      setBusy(null);
    }
  };

  if (loadError) {
    return <Screen><ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} /></Screen>;
  }
  if (!reminders.length) {
    return (
      <Screen>
        {loading ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Carregando…</Text>
        ) : (
          <EmptyState
            icon="pill"
            title="Nenhum remédio cadastrado"
            message="Cadastre o nome e o horário que o médico indicou para receber um aviso e marcar quando tomar."
            action={{ label: "Adicionar lembrete", onPress: add }}
          />
        )}
      </Screen>
    );
  }

  const describe = (reminder: MedicationReminder) => {
    const { dose, weekdays, endsOn, alarm } = reminder.plan;
    const when = `${describeWeekdays(weekdays)}, às ${formatTime(reminder)}`;
    if (hasEnded(reminder)) return [dose, when, `Terminou em ${formatDay(endsOn!)}`];
    const alert = !reminder.enabled ? "Sem aviso"
      : !permission ? "Aviso bloqueado neste aparelho"
      : alarm && isAlarmSupported() ? "Alarme em tela cheia" : "Notificação comum";
    return [dose, when, endsOn && `Até ${formatDay(endsOn)}`, canNotify && !!state && alert];
  };

  return (
    <Screen>
      <Section title="Hoje">
        {doses.length
          ? <View>{doses.map((dose, index) => <DoseRow key={`${dataOwner}-${dose.key}`} dose={dose} first={index === 0} />)}</View>
          : <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhum remédio para hoje.</Text>}
      </Section>

      <Section title="Avisos">
        {blocked && (
          <BlockedNotice message="Os remédios continuam na lista, mas nenhum aviso vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
        )}
        {alarmLimited && (
          <Banner tone="attention" title="Falta liberar o alarme" message="Sem a permissão que falta, o alarme pode atrasar ou não aparecer em tela cheia neste aparelho.">
            <Button title="Ver o que falta" variant="secondary" style={{ backgroundColor: colors.systemBackground }} onPress={() => router.push("/(profile)/alertas")} />
          </Banner>
        )}
        {account && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            Ligar, desligar ou mudar um lembrete vale em todos os aparelhos em que você usa esta conta.
          </Text>
        )}
        {!canNotify && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            No navegador não há avisos. Eles funcionam no aplicativo instalado no celular.
          </Text>
        )}
        {reminders.map((reminder, index) => {
          const ended = hasEnded(reminder);
          const dose = doses.find(item => item.id === reminder.id);
          return (
            <View key={`${dataOwner}-${reminder.key}`} style={[styles.item, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}>
              <SwitchRow
                label={reminder.name}
                description={describe(reminder).filter(Boolean).join(". ")}
                value={permission && reminder.enabled && !ended}
                disabled={!canNotify || !state || busy !== null || ended}
                onValueChange={enabled => { void setEnabled(reminder, enabled); }}
              />
              {reminder.plan.stock !== null && !ended && (
                <Stock
                  reminder={reminder}
                  left={stock.get(reminder.key) ?? null}
                  days={daysUntilOut(reminder.plan, stock.get(reminder.key) ?? null, doseDay(reminder.hour, now), !!dose?.takenAt || !!dose?.skippedAt)}
                />
              )}
              <Button
                title="Editar"
                icon="edit"
                variant="ghost"
                accessibilityLabel={`Editar ${reminder.name}, ${formatTime(reminder)}`}
                style={styles.link}
                onPress={() => router.push({ pathname: "/(profile)/reminder", params: { id: String(reminder.id) } })}
              />
            </View>
          );
        })}
        <Button title="Adicionar lembrete" icon="add" onPress={add} style={styles.add} />
        {canNotify && (
          <LinkRow title="Alarmes e avisos" icon="bell" detail="Permissões, teste e tempo para adiar" onPress={() => router.push("/(profile)/alertas")} />
        )}
      </Section>

      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
        Siga sempre a receita do seu médico. O PressãoViva não indica remédio, dose nem horário.
      </Text>
    </Screen>
  );
}

/** Quanto resta, aviso de que está acabando e um campo para corrigir a contagem. */
function Stock({ reminder, left, days }: { reminder: MedicationReminder; left: number | null; days: number | null }) {
  const colors = useAppColors();
  const type = useType();
  const saveReminder = useAppStore(state => state.saveReminder);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const low = days !== null && days <= LOW_STOCK_DAYS;

  const save = async () => {
    if (busy) return;
    const stock = parseCount(text ?? "", 9999);
    if (stock === null) return setError("Digite um número inteiro, de 0 a 9999.");
    setBusy(true);
    try {
      await saveReminder({ id: reminder.id, plan: { stock } });
      setText(null);
      showToast({ message: "Estoque atualizado." });
    } catch (failure) {
      showToast({ type: "error", message: errorMessage(failure, "Não foi possível atualizar o estoque.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.stock}>
      {left !== null && (
        <View style={styles.line} accessible>
          {low && <Icon name="alert" size={20} color={colors.warning.text} />}
          <Text style={[type.callout, styles.lineText, { color: low ? colors.warning.text : colors.secondaryLabel }]}>
            {low && (days === 0 ? "Não há o bastante para a dose de hoje. " : `Acaba em ${plural(days, "dia", "dias")}. `)}
            {left === 1 ? "Resta 1 comprimido" : left === 0 ? "Não resta nenhum comprimido" : `Restam ${left} comprimidos`}, pelo que você marcou.
          </Text>
        </View>
      )}
      {text === null ? (
        <Button
          title="Atualizar estoque" variant="ghost" style={styles.link}
          accessibilityLabel={`Atualizar estoque de ${reminder.name}, ${formatTime(reminder)}`}
          onPress={() => { setText(""); setError(null); }}
        />
      ) : (
        <>
          <Field
            label="Quantos comprimidos você tem agora?" value={text} error={error} inputMode="numeric" maxLength={4} autoFocus
            hint="Conte só os que são para este horário."
            onChangeText={value => { setText(value.replace(/\D/g, "")); setError(null); }}
          />
          <View style={styles.actions}>
            <Button title="Salvar estoque" variant="secondary" loading={busy} onPress={() => { void save(); }} />
            <Button title="Cancelar" variant="ghost" disabled={busy} onPress={() => setText(null)} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: spacing.xs },
  link: { alignSelf: "flex-start", paddingHorizontal: 0 },
  add: { marginTop: spacing.sm },
  stock: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  lineText: { flex: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
