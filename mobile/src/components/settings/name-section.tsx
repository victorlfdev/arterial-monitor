import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import useAppStore from "@/store/useAppStore";
import { errorMessage } from "./format";

export function NameSection() {
  const saved = useAppStore(state => state.profile.name);
  const setName = useAppStore(state => state.setName);
  /** null = campo intocado: mostra o nome salvo, que pode chegar depois da tela. */
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = draft !== null && draft.trim() !== saved;

  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    try {
      await setName(draft);
      setDraft(null);
      showToast({ message: draft.trim() ? "Nome salvo." : "Nome apagado." });
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível salvar o nome.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Seu nome">
      <Field
        label="Como quer ser chamado (opcional)"
        value={draft ?? saved}
        onChangeText={setDraft}
        hint="Aparece na saudação e no relatório para o médico."
        maxLength={80}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="done"
        onSubmitEditing={save}
        editable={!saving}
      />
      {changed && <Button title="Salvar nome" loading={saving} onPress={save} />}
    </Section>
  );
}
