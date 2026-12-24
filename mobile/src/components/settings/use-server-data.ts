import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { errorMessage } from "./format";

/** Dados que só existem no servidor. Relê ao focar a tela e ao voltar ao app; se falhar, mantém o que já mostrava. `load` precisa ser estável. */
export function useServerData<T>(load: () => Promise<T>): {
  data: T | null;
  /** Já em português */
  error: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const call = ++latest.current;
    setState(previous => ({ ...previous, loading: true }));
    try {
      const data = await load();
      // Uma resposta mais antiga não pode sobrescrever a mais nova.
      if (call === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (call === latest.current) setState(({ data }) => ({ data, error: errorMessage(error, "Tente de novo."), loading: false }));
    }
  }, [load]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", status => { if (status === "active") void refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  return { ...state, refresh };
}
