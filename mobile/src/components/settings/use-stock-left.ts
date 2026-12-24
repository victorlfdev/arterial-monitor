import { useEffect, useState } from "react";
import { stockLeft } from "@/lib/stock";
import useAppStore from "@/store/useAppStore";
import type { DoseMark } from "@/types";

/**
 * Quantos comprimidos restam de cada lembrete (pela key), inclusive dos que não valem hoje, que não
 * estão em `doses`. Só traz os que a pessoa controla, e só depois de ler as marcações.
 */
export function useStockLeft(): ReadonlyMap<string, number> {
  const reminders = useAppStore(state => state.reminders);
  const doses = useAppStore(state => state.doses);
  const owner = useAppStore(state => state.dataOwner);
  const loadDoseMarks = useAppStore(state => state.loadDoseMarks);
  const [read, setRead] = useState<{ owner: number; marks: DoseMark[] } | null>(null);
  const needed = reminders.some(reminder => reminder.plan.stock !== null);

  useEffect(() => {
    if (!needed) return;
    let current = true;
    // Sem as marcações, a tela só deixa de mostrar a contagem.
    loadDoseMarks().then(marks => { if (current) setRead({ owner, marks }); }, () => {});
    return () => { current = false; };
  }, [needed, doses, reminders, owner, loadDoseMarks]);

  const left = new Map<string, number>();
  if (read?.owner !== owner) return left;
  for (const { key, plan } of reminders) {
    const taken = plan.stockAt === null ? 0
      : read.marks.filter(mark => mark.reminderKey === key && mark.status === "taken" && mark.at >= plan.stockAt!).length;
    const count = stockLeft(plan, taken);
    if (count !== null) left.set(key, count);
  }
  return left;
}
