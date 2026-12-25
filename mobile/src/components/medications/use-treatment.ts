import { useState } from "react";
import { groupReminders, type Treatment } from "@/lib/treatments";
import useAppStore from "@/store/useAppStore";

/**
 * O remédio a que pertence este lembrete. O id é só a porta de entrada: se aquele horário sair, aqui ou
 * em outro aparelho, a tela segue com os outros horários que já mostrava. Quem chama confere a conta,
 * porque os ids se repetem entre elas.
 */
export function useTreatment(id: number | undefined): Treatment | undefined {
  const reminders = useAppStore(state => state.reminders);
  const [seen, setSeen] = useState<{ id?: number; keys: string[] }>({ keys: [] });
  if (id === undefined) return undefined;

  const treatments = groupReminders(reminders);
  const known = seen.id === id ? seen.keys : [];
  const found = treatments.find(treatment => treatment.reminders.some(item => item.id === id))
    ?? treatments.find(treatment => treatment.reminders.some(item => known.includes(item.key)));
  const keys = found?.reminders.map(({ key }) => key);
  if (keys && keys.join() !== known.join()) setSeen({ id, keys });
  return found;
}
