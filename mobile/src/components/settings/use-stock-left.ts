import { useEffect, useState } from "react";
import useAppStore from "@/store/useAppStore";
import type { DoseMark } from "@/types";

/**
 * As doses marcadas, de onde sai o que resta de cada remédio. null enquanto não foram lidas, ou se
 * a pessoa não controla o estoque de nenhum.
 */
export function useStockMarks(): readonly DoseMark[] | null {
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

  return needed && read?.owner === owner ? read.marks : null;
}
