import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { getReminderState } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";

export type ReminderState = Awaited<ReturnType<typeof getReminderState>>;

/** Na web não existem avisos agendados. */
export const canNotify = Platform.OS !== "web";

/** Estado real dos avisos no sistema. Relê ao focar a tela e quando o app volta ao primeiro plano. */
export function useReminderState(): { state: ReminderState | null; refresh: () => Promise<ReminderState> } {
  const [state, setState] = useState<ReminderState | null>(null);
  const previous = useRef<ReminderState | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const call = ++latest.current;
    const next = await getReminderState();
    // Uma leitura mais antiga não pode sobrescrever a mais nova.
    if (call !== latest.current) return next;
    // Permissão recém-liberada nos ajustes do aparelho: refaz os avisos que estavam sem tocar ou sem hora exata.
    const before = previous.current;
    if (before && ((!before.permission && next.permission) || (before.exact === false && next.exact))) {
      void useAppStore.getState().restoreReminders();
    }
    previous.current = next;
    setState(next);
    return next;
  }, []);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", status => { if (status === "active") void refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  return { state, refresh };
}
