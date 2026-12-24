import React from "react";
import { Text } from "react-native";
import { useRouter } from "expo-router";
import { Section } from "@/components/ui/section";
import useAppStore from "@/store/useAppStore";
import { useAppColors, useType } from "@/theme";
import { BlockedNotice } from "./blocked-notice";
import { formatTime, plural } from "./format";
import { LinkRow } from "./link-row";
import { useAlertSettings } from "./use-alert-settings";
import { canNotify, useReminderState } from "./use-reminder-state";

/** Resumo dos avisos em Ajustes. O que se muda fica nas duas telas que ele abre. */
export function RemindersSection() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const doses = useAppStore(state => state.doses);
  const reminders = useAppStore(state => state.reminders);
  const { state, refresh } = useReminderState();
  const { settings } = useAlertSettings();

  const taken = doses.filter(dose => dose.takenAt).length;
  const wanted = !!settings?.morning.enabled || !!settings?.evening.enabled || reminders.some(reminder => reminder.enabled);
  const usesAlarm = reminders.some(reminder => reminder.enabled && reminder.plan.alarm)
    || (!!settings?.measurementAlarm && (settings.morning.enabled || settings.evening.enabled));
  const missing = state?.permission && wanted && (state.exact === false || (usesAlarm && state.fullScreen === false));
  const times = settings ? [settings.morning, settings.evening].filter(alert => alert.enabled).map(formatTime) : [];
  const measuring = times.length ? `Medir às ${times.join(" e às ")}.` : "Nenhum aviso para medir.";

  return (
    <Section title="Lembretes">
      {canNotify && state && !state.permission && wanted && (
        <BlockedNotice message="Nenhum lembrete vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
      )}
      {!canNotify && (
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          No navegador não há avisos. Eles funcionam no aplicativo instalado no celular.
        </Text>
      )}
      <LinkRow
        title="Remédios"
        icon="pill"
        detail={reminders.length
          ? `${plural(reminders.length, "lembrete", "lembretes")}. ${doses.length ? `${plural(taken, "marcado como tomado", "marcados como tomados")} hoje.` : "Nenhum para hoje."}`
          : "Nenhum lembrete cadastrado."}
        onPress={() => router.push("/(profile)/medications")}
      />
      {canNotify && (
        <LinkRow
          title="Alarmes e avisos"
          icon="bell"
          detail={settings ? `${measuring}${missing ? " Falta liberar uma permissão do alarme." : ""}` : undefined}
          onPress={() => router.push("/(profile)/alertas")}
        />
      )}
    </Section>
  );
}
