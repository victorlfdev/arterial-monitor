import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field } from "@/components/ui/input";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Reading } from "@/types";

interface MedicationFieldsProps {
  used: Reading["medication_used"];
  name: string;
  onUsedChange: (used: Reading["medication_used"]) => void;
  onNameChange: (name: string) => void;
  /** Nome digitado e ainda não adicionado: salvar a medição também o guarda. */
  draft: string | null;
  onDraftChange: (draft: string | null) => void;
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");

/** Guarda o nome na lista e devolve a forma como ele ficou gravado. */
export async function rememberMedication(name: string): Promise<string> {
  const clean = name.trim().replace(/\s+/g, " ");
  const known = () => useAppStore.getState().medications.find(item => same(item, clean));
  if (!known()) await useAppStore.getState().addMedication(clean);
  return known() ?? clean;
}

export function MedicationFields({ used, name, onUsedChange, onNameChange, draft, onDraftChange }: MedicationFieldsProps) {
  const colors = useAppColors();
  const type = useType();
  const medications = useAppStore(state => state.medications);
  const reminders = useAppStore(state => state.reminders);
  const readings = useAppStore(state => state.readings);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Os remédios da própria pessoa primeiro; "Outro" vira o botão de adicionar.
  const options = useMemo(() => {
    const own = [...reminders.map(item => item.name), ...readings.flatMap(item => item.medication_name ?? [])];
    const names: string[] = [];
    for (const item of [...own, ...medications, ...(name ? [name] : [])]) {
      if ((!same(item, "Outro") || same(item, name)) && !names.some(known => same(known, item))) names.push(item);
    }
    return names;
  }, [medications, name, readings, reminders]);

  const add = async () => {
    if (adding) return;
    if (!draft?.trim()) return setError("Digite o nome do remédio.");
    setAdding(true);
    try {
      onNameChange(await rememberMedication(draft));
      onDraftChange(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setAdding(false);
    }
  };

  return (
    <View style={styles.group}>
      <Text style={[type.subhead, { color: colors.label }]}>Tomou o remédio antes de medir?</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Tomou o remédio antes de medir?">
        {([["Sim", 1], ["Não", 0]] as const).map(([label, value]) => (
          <Chip key={label} label={label} selected={used === value} onPress={() => onUsedChange(used === value ? null : value)} />
        ))}
      </View>
      {used === 1 && (
        <>
          <Text style={[type.subhead, { color: colors.label }]}>Qual remédio?</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Qual remédio?">
            {options.map(item => (
              <Chip key={item} label={item} selected={same(item, name)} onPress={() => onNameChange(same(item, name) ? "" : item)} />
            ))}
          </View>
          {draft === null ? (
            <Button title="Adicionar outro remédio" icon="add" variant="ghost" onPress={() => { setError(null); onDraftChange(""); }} style={styles.start} />
          ) : (
            <View style={styles.group}>
              <Field
                label="Nome do remédio" value={draft} error={error} autoFocus maxLength={100}
                onChangeText={text => { setError(null); onDraftChange(text); }} onSubmitEditing={add} returnKeyType="done"
              />
              <View style={styles.chips}>
                <Button title="Adicionar" variant="secondary" onPress={add} loading={adding} />
                <Button title="Cancelar" variant="ghost" onPress={() => onDraftChange(null)} />
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  start: { alignSelf: "flex-start" },
});
