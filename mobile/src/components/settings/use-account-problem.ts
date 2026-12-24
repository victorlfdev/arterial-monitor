import useAppStore from "@/store/useAppStore";
import { plural } from "./format";

/** O que só a pessoa resolve em "Conta e sincronização", em uma frase. null = nada. Falta de internet passa sozinha. */
export function useAccountProblem(): string | null {
  const account = useAppStore(state => state.account);
  const status = useAppStore(state => state.syncStatus);
  const rejected = useAppStore(state => state.readings.filter(reading => reading.sync_error).length);
  if (status === "unauthorized") return "Entre de novo na sua conta";
  if (account && rejected) return `Corrija ${plural(rejected, "medição", "medições")} para enviar`;
  return null;
}
