import { useRef, useState } from "react";
import { errorMessage } from "@/components/settings/format";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import useAppStore from "@/store/useAppStore";
import type { AsNeeded } from "@/types";
import { intakesOf, intervalNotice } from "./as-needed-model";

/** "Tomei agora" de um remédio sem horário, com desfazer. Só pergunta antes se a última foi há menos que o intervalo anotado. */
export function useTakeNow(medication: AsNeeded): [take: () => Promise<void>, busy: boolean] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const undo = async (owner: number, key: string) => {
    // O aviso fica alguns segundos na tela e pode sobreviver a uma troca de conta.
    if (useAppStore.getState().dataOwner !== owner) return;
    try {
      await useAppStore.getState().deleteIntake(key);
      showToast({ type: "info", message: `Desfeito: ${medication.name}.` });
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível desfazer.") });
    }
  };

  const take = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const { dataOwner, intakes, addIntake } = useAppStore.getState();
      const notice = intervalNotice(medication, intakesOf(medication, intakes)[0], new Date());
      if (notice && !await confirm({ title: `Marcar ${medication.name} agora?`, message: notice, confirmLabel: "Marcar que tomei" })) return;
      if (useAppStore.getState().dataOwner !== dataOwner) return;
      const before = new Set(useAppStore.getState().intakes.map(({ key }) => key));
      const at = new Date();
      await addIntake(medication.key, at);
      const added = intakesOf(medication, useAppStore.getState().intakes).find(({ key, takenAt }) => !before.has(key) && takenAt === at.toISOString());
      showToast({
        message: `Marcado: ${medication.name}, agora.`,
        ...(added ? { actionLabel: "Desfazer", onAction: () => { void undo(dataOwner, added.key); } } : {}),
      });
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível marcar que tomou.") });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return [take, busy];
}
