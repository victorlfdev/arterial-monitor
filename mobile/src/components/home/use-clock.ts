import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import useAppStore from "@/store/useAppStore";

/**
 * A hora atual, lida a cada desenho da tela, que se refaz de minuto em minuto e
 * ao voltar o foco. Guardar a hora em estado faria uma medição recém-salva
 * parecer do futuro e sumir das contas de hoje.
 */
export function useClock(): Date {
  const [, tick] = useState(0);
  useFocusEffect(useCallback(() => tick(value => value + 1), []));
  useEffect(() => {
    const timer = setInterval(() => tick(value => value + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  // Também se refaz na virada do dia.
  useAppStore(state => state.today);
  return new Date();
}

/** O store já leu o banco? A lista de remédios nunca fica vazia depois disso. */
export function useDataReady(): boolean {
  return useAppStore(state => state.medications.length > 0);
}
