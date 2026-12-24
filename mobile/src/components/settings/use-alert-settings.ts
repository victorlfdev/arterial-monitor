import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { getAlertSettings, saveAlertSettings, type AlertSettings } from "@/services/notifications";

/** Horários de medir e jeito de avisar, deste aparelho. Relê ao focar a tela. */
export function useAlertSettings(): { settings: AlertSettings | null; save: (change: Partial<AlertSettings>) => Promise<void> } {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const latest = useRef(0);

  useFocusEffect(useCallback(() => {
    const call = ++latest.current;
    // Uma leitura mais antiga não pode sobrescrever o que acabou de ser salvo.
    getAlertSettings().then(value => { if (call === latest.current) setSettings(value); }, () => {});
  }, []));

  const save = useCallback(async (change: Partial<AlertSettings>) => {
    latest.current++;
    setSettings(await saveAlertSettings(change));
  }, []);

  return { settings, save };
}
