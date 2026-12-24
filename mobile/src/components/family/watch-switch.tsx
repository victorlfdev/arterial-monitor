import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { errorMessage } from "@/components/settings/format";
import { useReminderState } from "@/components/settings/use-reminder-state";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { isFamilyWatchOn, isFamilyWatchSupported, setFamilyWatch } from "@/services/family-watch";
import { spacing } from "@/theme";

/** Vale por aparelho e para todas as pessoas acompanhadas. `needed` = há alguém para acompanhar. */
export function WatchSwitch({ needed }: { needed: boolean }) {
  const { state, refresh } = useReminderState();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);

  useFocusEffect(useCallback(() => {
    let current = true;
    isFamilyWatchOn().then(value => { if (current) setOn(value); }).catch(() => { if (current) setOn(false); });
    return () => { current = false; };
  }, []));

  // Ligado e sem ninguém para acompanhar, ainda precisa dar para desligar.
  if (!isFamilyWatchSupported() || on === null || !(needed || on)) return null;

  const change = async (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await setFamilyWatch(enabled);
      setOn(enabled);
      setRefused(false);
    } catch (reason) {
      setRefused(enabled);
      showToast({ type: "error", message: errorMessage(reason, "Não foi possível mudar os avisos. Tente de novo.") });
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  return (
    <View style={styles.block}>
      <SwitchRow
        label="Avisar neste aparelho se uma dose ficar sem marcação"
        description="Vale para todos que você acompanha, a partir de 2 horas depois do horário. Depende da internet dos dois celulares e pode atrasar ou não chegar. Não é um serviço de emergência."
        value={on}
        disabled={busy}
        onValueChange={value => { void change(value); }}
      />
      {(on || refused) && state && !state.permission && (
        <BlockedNotice message="Sem permissão, os avisos da família não aparecem neste aparelho." onChange={() => { void refresh(); }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: spacing.md } });
