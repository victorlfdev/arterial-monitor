import React, { useState } from "react";
import { Linking, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { spacing, useAppColors, useType } from "@/theme";
import { severeSymptoms } from "./reading-form-model";

export function Call192Button({ variant }: { variant?: "primary" | "secondary" }) {
  const colors = useAppColors();
  const type = useType();
  const [failed, setFailed] = useState(false);
  const call = async () => {
    try {
      setFailed(false);
      await Linking.openURL("tel:192");
    } catch {
      setFailed(true);
    }
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <Button title="Ligar 192" variant={variant} icon="phone" onPress={call} accessibilityHint="Abre o telefone com o número do SAMU" />
      {failed && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, { color: colors.danger.text }]}>
          Não foi possível abrir o telefone. Disque 192 em qualquer aparelho.
        </Text>
      )}
    </View>
  );
}

function list(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

/** Sintoma que pode pedir socorro. Pressão normal não afasta o risco. */
export function SevereSymptomNotice({ symptoms }: { symptoms: string | null }) {
  const named = list(severeSymptoms(symptoms).map(symptom => symptom.toLocaleLowerCase("pt-BR")));
  return (
    <Banner
      tone="urgent"
      title="Procure ajuda agora"
      message={`Você informou: ${named}. Se estiver sentindo isso agora, ligue 192 e não dirija, qualquer que seja a pressão.`}
    >
      <Call192Button />
    </Banner>
  );
}
