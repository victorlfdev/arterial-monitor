import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { SyncStatus } from "@/components/ui/sync-status";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { AccountBlock } from "./account-block";
import { DeleteAccount } from "./delete-account";
import { formatWhen, plural } from "./format";
import { LinkRow } from "./link-row";
import { ServerSettings } from "./server-settings";

export function SyncSection() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const account = useAppStore(state => state.account);
  const status = useAppStore(state => state.syncStatus);
  const syncError = useAppStore(state => state.syncError);
  const lastSync = useAppStore(state => state.lastSync);
  const readings = useAppStore(state => state.readings);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const [serverOpen, setServerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const rejected = useMemo(() => readings.filter(reading => reading.sync_error), [readings]);
  const last = formatWhen(lastSync);
  // Nestes estados o SyncStatus já oferece "Tentar de novo", que faz a mesma coisa.
  const failed = status === "offline" || status === "error";

  return (
    <Section title="Conta e sincronização">
      <SyncStatus />
      {status === "error" && syncError && <Text style={[type.callout, { color: colors.label }]}>{syncError}</Text>}
      {/* Quando deu certo, o SyncStatus já traz o horário. */}
      {account && status !== "ok" && (
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          {last ? `Última sincronização: ${last}.` : "Ainda não sincronizou com o servidor."}
        </Text>
      )}
      {account && rejected.length > 0 && (
        <View style={styles.rejected}>
          <Text style={[type.subhead, { color: colors.danger.text }]}>
            O servidor recusou {plural(rejected.length, "medição", "medições")}. Corrija para enviar:
          </Text>
          {rejected.map(reading => (
            <LinkRow
              key={reading.id}
              icon="edit"
              title={`${reading.systolic}/${reading.diastolic} mmHg, ${formatWhen(reading.created_at) ?? "sem data"}`}
              detail={reading.sync_error ?? undefined}
              accessibilityHint="Abre a medição para corrigir"
              onPress={() => router.push({ pathname: "/(home)/new-reading", params: { id: String(reading.id) } }, { withAnchor: true })}
            />
          ))}
        </View>
      )}
      {account && !failed && status !== "unauthorized" && (
        <Button title="Sincronizar agora" icon="sync" variant="secondary" loading={status === "syncing"} onPress={() => { void fetchReadings(); }} />
      )}
      <AccountBlock />
      <LinkRow
        quiet
        title="Servidor (avançado)"
        detail="Só mude se alguém pediu."
        expanded={serverOpen}
        onPress={() => setServerOpen(open => !open)}
      />
      {serverOpen && <ServerSettings />}
      {account && (
        <LinkRow quiet title="Excluir conta" detail="Apaga seus dados do servidor e deste aparelho." expanded={deleteOpen} onPress={() => setDeleteOpen(open => !open)} />
      )}
      {account && deleteOpen && <DeleteAccount key={account.id} account={account} />}
    </Section>
  );
}

const styles = StyleSheet.create({ rejected: { gap: spacing.xs } });
