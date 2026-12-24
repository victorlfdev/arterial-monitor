import React from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { FamilyRow } from "@/components/settings/family-row";
import { formatTime } from "@/components/settings/format";
import { LinkCard } from "@/components/settings/link-card";
import { Screen } from "@/components/settings/screen";
import { useAccountProblem } from "@/components/settings/use-account-problem";
import { useAlertSettings } from "@/components/settings/use-alert-settings";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { ErrorState } from "@/components/ui/error-state";
import useAppStore from "@/store/useAppStore";
import { spacing } from "@/theme";

/** O que a pessoa usa no dia a dia. O que é técnico fica em "Mais opções". */
export default function SettingsScreen() {
  const router = useRouter();
  const loadError = useAppStore(state => state.loadError);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const name = useAppStore(state => state.profile.name);
  // Os convites são da pessoa que estava na tela.
  const owner = useAppStore(state => state.dataOwner);
  const { settings } = useAlertSettings();
  const { state } = useReminderState();
  const problem = useAccountProblem();

  const times = settings ? [settings.morning, settings.evening].filter(alert => alert.enabled).map(formatTime) : [];
  const measuring = !settings || !state ? undefined
    : !times.length ? "Nenhum aviso para medir"
    : state.permission ? times.join(" e ") : "Avisos bloqueados neste aparelho";

  return (
    <Screen title="Ajustes">
      {loadError && <ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} />}
      <View style={styles.list}>
        {/* Gravidez e idade não aparecem aqui: a tela pode estar à vista de outra pessoa. */}
        <LinkCard icon="user" title="Meus dados" detail={name || "Nome, nascimento e para que usa o app"} onPress={() => router.push("/(profile)/voce")} />
        {canNotify && <LinkCard icon="clock" title="Horários de medir" detail={measuring} onPress={() => router.push("/(profile)/horarios")} />}
        <FamilyRow key={owner} />
        <LinkCard icon="help" title="Como medir direito" onPress={() => router.push("/(profile)/como-medir")} />
      </View>
      <LinkCard
        icon={problem ? "alert" : "settings"} title="Mais opções" detail={problem ?? "Conta, cópia dos dados, privacidade e alarmes"} attention={!!problem}
        onPress={() => router.push("/(profile)/mais-opcoes")}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.md } });
