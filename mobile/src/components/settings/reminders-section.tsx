import React, { useState } from "react";
import { Linking, Platform, Text } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { sendTestNotification, setMeasurementReminder, type MeasurementPeriod } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { useAppColors, useType } from "@/theme";
import { BlockedNotice } from "./blocked-notice";
import { errorMessage, plural } from "./format";
import { LinkRow } from "./link-row";
import { canNotify, useReminderState } from "./use-reminder-state";

export function RemindersSection() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const doses = useAppStore(state => state.doses);
  const account = useAppStore(state => state.account);
  const { state, refresh } = useReminderState();
  const [busy, setBusy] = useState<MeasurementPeriod | "test" | null>(null);
  /** A pessoa tentou ligar algo e o aparelho recusou. */
  const [refused, setRefused] = useState(false);

  const run = async (what: MeasurementPeriod | "test", task: () => Promise<void>, done?: string) => {
    if (busy) return;
    setBusy(what);
    try {
      await task();
      if (done) showToast({ message: done });
      await refresh();
    } catch (error) {
      const { permission } = await refresh();
      // Sem permissão, a explicação com o botão aparece na própria tela.
      if (!permission) setRefused(true);
      else showToast({ type: "error", message: errorMessage(error, "Não foi possível alterar o lembrete.") });
    } finally {
      setBusy(null);
    }
  };

  const permission = state?.permission ?? false;
  const wanted = refused || state?.morning || state?.evening || doses.some(dose => dose.enabled);
  const taken = doses.filter(dose => dose.takenAt).length;
  const row = (period: MeasurementPeriod, label: string, description: string) => (
    <SwitchRow
      label={label}
      description={description}
      // Agendado, mas bloqueado pelo sistema, não toca: para a pessoa, está desligado.
      value={permission && !!state?.[period]}
      disabled={!canNotify || !state || busy === period}
      onValueChange={enabled => run(period, () => setMeasurementReminder(period, enabled))}
    />
  );

  return (
    <Section title="Lembretes">
      {canNotify && state && !permission && wanted && (
        <BlockedNotice message="Nenhum lembrete vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
      )}
      {!canNotify && (
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          No navegador não há avisos. Eles funcionam no aplicativo instalado no celular.
        </Text>
      )}
      {row("morning", "Medir de manhã", "Todos os dias, às 8h")}
      {row("evening", "Medir à noite", "Todos os dias, às 20h")}
      {account && canNotify && (
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Os lembretes de medir valem só neste aparelho.</Text>
      )}
      <LinkRow
        title="Remédios"
        icon="pill"
        detail={doses.length
          ? `${plural(doses.length, "lembrete", "lembretes")}. ${plural(taken, "tomado", "tomados")} hoje.`
          : "Nenhum lembrete cadastrado."}
        onPress={() => router.push("/(profile)/medications")}
      />
      {/* Do Android 13 em diante, USE_EXACT_ALARM já vem concedida e não há o que permitir. */}
      {Platform.OS === "android" && Number(Platform.Version) < 33 && canNotify && permission && wanted && (
        <LinkRow
          title="Avisos na hora certa"
          icon="clock"
          detail="Se os avisos atrasarem, toque aqui e permita alarmes para o PressãoViva."
          onPress={() => {
            Linking.sendIntent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM").catch(() => Linking.openSettings());
          }}
        />
      )}
      {canNotify && (
        <Button
          title="Testar notificação"
          icon="bell"
          variant="secondary"
          loading={busy === "test"}
          onPress={() => run("test", sendTestNotification, "Notificação de teste enviada.")}
        />
      )}
    </Section>
  );
}
