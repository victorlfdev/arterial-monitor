import React, { useEffect, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { hasVoice, openVoiceSettings } from "@/services/notifications";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage } from "./format";

/** Liga a voz do alarme e diz se o aparelho não tem uma que sirva. Só onde há alarme. */
export function VoiceSection({ value, disabled, onChange }: { value: boolean; disabled: boolean; onChange: (voice: boolean) => void }) {
  const colors = useAppColors();
  const type = useType();
  const [able, setAble] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const result = await hasVoice();
      if (active) setAble(result);
    };
    void check();
    // A pessoa pode voltar dos ajustes do aparelho com a voz instalada.
    const subscription = AppState.addEventListener("change", status => { if (status === "active") void check(); });
    return () => { active = false; subscription.remove(); };
  }, []);

  const open = async () => {
    try {
      await openVoiceSettings();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível abrir os ajustes. Procure por “conversão de texto em voz” nos ajustes do aparelho.") });
    }
  };

  return (
    <Section title="Voz">
      <SwitchRow
        label="Falar o nome do remédio"
        description="O alarme em tela cheia diz qual remédio tomar e a dose. Quem estiver perto também ouve."
        value={value} disabled={disabled} onValueChange={onChange}
      />
      {able === false && (
        <View style={styles.missing} accessibilityLiveRegion="polite">
          <Text style={[type.callout, { color: colors.warning.text }]}>
            Este aparelho não tem uma voz em português que funcione sem internet. Sem ela, o alarme toca só com o som.
          </Text>
          <Button title="Abrir ajustes de voz" variant="secondary" onPress={() => { void open(); }} />
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({ missing: { gap: spacing.md } });
