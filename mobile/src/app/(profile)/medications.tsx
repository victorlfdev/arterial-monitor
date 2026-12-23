import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { DoseRow } from "@/components/settings/dose-row";
import { errorMessage, formatTime } from "@/components/settings/format";
import { Screen } from "@/components/settings/screen";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder } from "@/types";

export default function MedicationsScreen() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const { account, doses, loading, loadError, fetchReadings, saveReminder, toggleDose } = useAppStore();
  const { state, refresh } = useReminderState();
  const [busy, setBusy] = useState<number | null>(null);
  const [refused, setRefused] = useState(false);

  const permission = state?.permission ?? false;
  const blocked = canNotify && !!state && !permission && (refused || doses.some(dose => dose.enabled));
  const add = () => router.push("/(profile)/reminder");

  const run = async (id: number, task: () => Promise<void>, fallback: string, needsPermission = false) => {
    if (busy !== null) return;
    setBusy(id);
    try {
      await task();
      if (needsPermission) await refresh();
    } catch (error) {
      if (needsPermission && !(await refresh()).permission) setRefused(true);
      else showToast({ type: "error", message: errorMessage(error, fallback) });
    } finally {
      setBusy(null);
    }
  };

  // Só o que mudou: o nome ou a hora podem ter sido corrigidos em outro aparelho.
  const setEnabled = ({ id }: MedicationReminder, enabled: boolean) =>
    run(id, () => saveReminder({ id, enabled }), "Não foi possível alterar o aviso.", enabled);

  if (loadError) {
    return <Screen><ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} /></Screen>;
  }
  if (!doses.length) {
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

  return (
    <Screen>
      <Section title="Hoje">
        {doses.map(dose => (
          <DoseRow
            key={dose.id}
            dose={dose}
            disabled={busy !== null}
            onToggle={() => run(dose.id, () => toggleDose(dose.id), "Não foi possível marcar a dose.")}
          />
        ))}
      </Section>

      <Section title="Avisos">
        {blocked && (
          <BlockedNotice message="Os remédios continuam na lista, mas nenhum aviso vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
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
        {doses.map((dose, index) => (
          <View key={dose.id} style={[styles.item, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}>
            <SwitchRow
              label={dose.name}
              description={`Todos os dias, às ${formatTime(dose)}`}
              value={permission && dose.enabled}
              disabled={!canNotify || !state || busy !== null}
              onValueChange={enabled => setEnabled(dose, enabled)}
            />
            <Button
              title="Editar"
              icon="edit"
              variant="ghost"
              accessibilityLabel={`Editar ${dose.name}, ${formatTime(dose)}`}
              style={styles.edit}
              onPress={() => router.push({ pathname: "/(profile)/reminder", params: { id: String(dose.id) } })}
            />
          </View>
        ))}
        <Button title="Adicionar lembrete" icon="add" onPress={add} style={styles.add} />
      </Section>

      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
        Siga sempre a receita do seu médico. O PressãoViva não indica remédio, dose nem horário.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: spacing.xs },
  edit: { alignSelf: "flex-start", paddingHorizontal: 0 },
  add: { marginTop: spacing.sm },
});
