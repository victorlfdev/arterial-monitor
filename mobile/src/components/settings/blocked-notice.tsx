import React from "react";
import { Linking } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/snackbar";
import { useAppColors } from "@/theme";

/** Os avisos estão bloqueados no aparelho: explica e leva até onde se resolve. */
export function BlockedNotice({ message, children }: { message: string; children?: React.ReactNode }) {
  const colors = useAppColors();
  const open = () => Linking.openSettings().catch(() => showToast({
    type: "error", message: "Não foi possível abrir os ajustes. Procure por PressãoViva nos ajustes do aparelho.",
  }));
  return (
    <Banner tone="attention" title="Os avisos estão bloqueados" message={message}>
      <Button title="Abrir ajustes do aparelho" icon="settings" variant="secondary" onPress={open} style={{ backgroundColor: colors.systemBackground }} />
      {children}
    </Banner>
  );
}
