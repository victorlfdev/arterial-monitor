import { useState } from "react";
import { showToast } from "@/components/ui/snackbar";
import { requirePermission, type AlertSettings } from "@/services/notifications";
import { errorMessage } from "./format";
import { useAlertSettings } from "./use-alert-settings";
import { useReminderState } from "./use-reminder-state";

/** Os ajustes dos avisos e como mudá-los, com a falha dita na tela. */
export function useAlertChanges() {
  const { settings, save } = useAlertSettings();
  const { state, refresh } = useReminderState();
  const [busy, setBusy] = useState(false);

  /** Devolve se gravou. */
  const change = async (value: Partial<AlertSettings>, turnsOn = false): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      // Ligado, mas bloqueado pelo sistema, aparece desligado: tocar nele precisa pedir a permissão.
      if (turnsOn) await requirePermission();
      await save(value);
      return true;
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível mudar os avisos.") });
      return false;
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  return { settings, change, permission: state?.permission ?? false, disabled: !settings || !state || busy };
}
