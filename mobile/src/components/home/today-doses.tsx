import React from "react";
import { View } from "react-native";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { DoseRow } from "@/components/settings/dose-row";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Section } from "@/components/ui/section";
import useAppStore from "@/store/useAppStore";

/** Os remédios de hoje. Some quando não há nenhum para hoje. */
export function TodayDoses() {
  const doses = useAppStore(state => state.doses);
  const { state, refresh } = useReminderState();
  if (!doses.length) return null;
  return (
    <Section title="Remédios de hoje">
      {/* Em um celular novo os lembretes chegam pela conta, mas não tocam sem permissão. */}
      {canNotify && state && !state.permission && doses.some(dose => dose.enabled) && (
        <BlockedNotice message="Nenhum lembrete de remédio vai tocar neste aparelho enquanto as notificações do PressãoViva não forem permitidas." onChange={refresh} />
      )}
      <View>{doses.map((dose, index) => <DoseRow key={dose.key} dose={dose} first={index === 0} />)}</View>
    </Section>
  );
}
