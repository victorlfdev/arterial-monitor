import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { format, isToday, isValid, parseISO } from "date-fns";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

function when(lastSync: string | null): string {
  const date = lastSync ? parseISO(lastSync) : null;
  if (!date || !isValid(date)) return "";
  return isToday(date) ? `hoje às ${format(date, "HH:mm")}` : `em ${format(date, "dd/MM")} às ${format(date, "HH:mm")}`;
}

/** Diz onde estão os dados: neste aparelho, no servidor ou esperando envio. */
export function SyncStatus() {
  const account = useAppStore(state => state.account);
  const status = useAppStore(state => state.syncStatus);
  const lastSync = useAppStore(state => state.lastSync);
  const pending = useAppStore(state => state.pendingCount);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const colors = useAppColors();
  const type = useType();

  // Sem conta, nada espera envio: o aparelho é o lugar dos dados.
  const waiting = account && pending > 0 ? (pending === 1 ? "1 alteração espera envio." : `${pending} alterações esperam envio.`) : "";
  const last = when(lastSync);
  const looks: Record<typeof status, { icon: IconName; color: string; title: string; detail: string; retry: boolean }> = {
    idle: { icon: "cloud-done", color: colors.secondaryLabel, title: "Dados guardados neste aparelho", detail: waiting, retry: false },
    syncing: { icon: "sync", color: colors.accent, title: "Sincronizando…", detail: "", retry: false },
    ok: { icon: "cloud-done", color: colors.success.text, title: last ? `Sincronizado ${last}` : "Sincronizado", detail: waiting, retry: false },
    offline: { icon: "cloud-off", color: colors.warning.text, title: "Sem conexão com o servidor", detail: waiting || "Seus dados estão guardados neste aparelho.", retry: true },
    unauthorized: { icon: "lock", color: colors.warning.text, title: "Entre de novo na sua conta", detail: "Seus dados continuam neste aparelho. Para voltar a enviar, abra Ajustes, Mais opções, Conta, e toque em Entrar de novo com Google.", retry: false },
    error: { icon: "alert", color: colors.danger.text, title: "Não foi possível sincronizar", detail: waiting || "Seus dados estão guardados neste aparelho.", retry: true },
  };
  const look = looks[status] ?? looks.idle;

  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <Icon name={look.icon} size={24} color={look.color} />
      <View style={styles.text}>
        <Text style={[type.callout, { color: colors.label }]}>{look.title}</Text>
        {look.detail ? <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{look.detail}</Text> : null}
        {look.retry && (
          <Pressable
            onPress={() => { Promise.resolve(fetchReadings()).catch(() => {}); }}
            accessibilityRole="button"
            accessibilityLabel="Tentar sincronizar de novo"
            style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
          >
            <Text style={[type.subhead, { color: colors.accent }]}>Tentar de novo</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm },
  text: { flex: 1, gap: 2 },
  retry: { minHeight: 48, alignSelf: "flex-start", justifyContent: "center", paddingRight: spacing.lg },
  pressed: { opacity: 0.6 },
});
