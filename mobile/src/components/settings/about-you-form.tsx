import React from "react";
import { Text, View } from "react-native";
import { PersonFields, PurposeChips, useAboutForm } from "@/components/onboarding/about-form";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/snackbar";
import { useAction } from "@/components/use-action";
import { spacing, useAppColors, useType } from "@/theme";

/** Nome, nascimento, sexo, gravidez e objetivo, com um só "Salvar". */
export function AboutYouForm() {
  const colors = useAppColors();
  const type = useType();
  const form = useAboutForm({ nameRequired: false });
  const [run, busy, error] = useAction();
  const save = () => run(async () => {
    if (await form.save()) showToast({ message: "Dados salvos." });
  });
  return (
    <View style={{ gap: spacing.xl }}>
      <PersonFields form={form} nameLabel="Como quer ser chamado (opcional)" />
      <PurposeChips form={form} />
      {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.callout, { color: colors.danger.text }]}>{error}</Text>}
      {form.changed && <Button title="Salvar" accessibilityLabel="Salvar seus dados" loading={busy} onPress={() => { void save(); }} />}
    </View>
  );
}
