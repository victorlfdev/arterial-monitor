import React, { useState } from "react";
import { Linking } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/snackbar";
import { askPermission } from "@/services/notifications";
import { useAppColors } from "@/theme";

/** Os avisos estão bloqueados no aparelho: explica, pede a permissão ou leva até onde ela se resolve. */
export function BlockedNotice({ message, onChange, children }: { message: string; onChange?: () => void; children?: React.ReactNode }) {
  const colors = useAppColors();
  const [busy, setBusy] = useState(false);
  const allow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // Em um celular novo o sistema ainda pode perguntar; depois de recusado, só os ajustes do aparelho.
      if (await askPermission() === "blocked") await Linking.openSettings();
      onChange?.();
    } catch {
      showToast({ type: "error", message: "Não foi possível abrir os ajustes. Procure por PressãoViva nos ajustes do aparelho." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Banner tone="attention" title="Os avisos estão bloqueados" message={message}>
      <Button title="Permitir avisos" icon="bell" variant="secondary" disabled={busy} onPress={allow} style={{ backgroundColor: colors.systemBackground }} />
      {children}
    </Banner>
  );
}
