import { useState } from "react";
import useAppStore from "@/store/useAppStore";

/**
 * true se a conta mudou depois que a tela recebeu este id. Os ids se repetem entre
 * contas: ele apontaria para um item de outra pessoa.
 */
export function useOwnerChanged(id: string | undefined): boolean {
  const owner = useAppStore(state => state.dataOwner);
  const [received, setReceived] = useState({ id, owner });
  // Uma tela já aberta pode receber outro id, que é da conta atual.
  if (received.id !== id) setReceived({ id, owner });
  return received.id === id && received.owner !== owner;
}
