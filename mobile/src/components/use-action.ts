import { useRef, useState } from "react";

/** Executa uma ação por vez e guarda a mensagem do erro, para mostrar na própria tela. */
export function useAction(): [run: (action: () => Promise<void>) => Promise<void>, busy: boolean, error: string | null] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [run, busy, error];
}
