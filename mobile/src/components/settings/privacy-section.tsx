import React from "react";
import { Platform, Text } from "react-native";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { useAction } from "@/components/use-action";
import { disableAppLock, enableAppLock, useAppLock } from "@/services/app-lock";
import { useAppColors, useType } from "@/theme";

export function PrivacySection() {
  const colors = useAppColors();
  const type = useType();
  const enabled = useAppLock(state => state.enabled === true);
  const [run, busy, error] = useAction();

  const change = (on: boolean) => run(async () => {
    const done = await (on ? enableAppLock() : disableAppLock());
    if (done) showToast({ message: on ? "Bloqueio do app ligado." : "Bloqueio do app desligado." });
  });

  return (
    <Section title="Privacidade">
      {Platform.OS === "web" ? (
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          O bloqueio do app funciona só no aplicativo instalado no celular.
        </Text>
      ) : (
        <>
          <SwitchRow
            label="Pedir desbloqueio para abrir o app"
            description="Usa a digital, o rosto ou a senha deste aparelho ao abrir e depois de mais de 1 minuto fora do app"
            value={enabled} disabled={busy} onValueChange={on => { void change(on); }}
          />
          {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.callout, { color: colors.danger.text }]}>{error}</Text>}
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            Vale só neste aparelho. Os alarmes tocam mesmo com o app bloqueado, e os avisos podem mostrar o nome do remédio.
          </Text>
        </>
      )}
    </Section>
  );
}
