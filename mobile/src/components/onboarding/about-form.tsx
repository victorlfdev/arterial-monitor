import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { maskDate } from "@/components/home/reading-form-model";
import { Chip } from "@/components/ui/chip";
import { Field } from "@/components/ui/input";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { About, Purpose, Sex } from "@/types";
import { PURPOSES, SEXES, formatBirth, readBirth } from "./about-model";

/** Só o que a pessoa mexeu: o resto pode chegar da conta com a tela aberta. */
interface Draft { name?: string; birth?: string; pregnant?: boolean | null; purpose?: Purpose; sex?: Sex }

export function useAboutForm({ nameRequired }: { nameRequired: boolean }) {
  const savedName = useAppStore(state => state.profile.name);
  const accountName = useAppStore(state => state.account?.name ?? "");
  const about = useAppStore(state => state.about);
  const [draft, setDraft] = useState<Draft>({});
  const [errors, setErrors] = useState<{ name?: string; birth?: string }>({});

  // O nome da conta Google é só uma sugestão: vale depois que a pessoa salva.
  const name = draft.name ?? (savedName || (nameRequired ? accountName : ""));
  const birth = draft.birth ?? formatBirth(about.birthDate);
  const sex = draft.sex ?? about.sex;
  const values = {
    name, birth, sex,
    // Quem escolhe "Masculino" não vê a pergunta: uma resposta anterior não pode continuar valendo escondida.
    pregnant: draft.sex === "male" ? null : draft.pregnant === undefined ? about.pregnant : draft.pregnant,
    /** "Prefiro não dizer" só aparece marcado depois de tocado. */
    declined: draft.pregnant === null,
    purpose: draft.purpose ?? about.purpose,
  };
  /** Uma gravidez já informada continua à vista, para poder ser corrigida. */
  const asksPregnancy = sex === "female" || sex === "undisclosed" || (about.pregnant === true && draft.sex !== "male");
  const changed = name.trim() !== savedName || birth !== formatBirth(about.birthDate)
    || values.pregnant !== about.pregnant || values.purpose !== about.purpose || sex !== about.sex;

  const update = (change: Draft) => {
    setDraft(current => ({ ...current, ...change }));
    setErrors({});
  };

  /** false = há algo a corrigir na tela. Rejeita se não gravar. */
  const save = async (): Promise<boolean> => {
    const read = readBirth(birth, new Date());
    const found = {
      name: nameRequired && !name.trim() ? "Digite como quer ser chamado." : undefined,
      birth: read.error ?? undefined,
    };
    setErrors(found);
    if (found.name || found.birth) return false;
    const store = useAppStore.getState();
    const change: Partial<About> = {
      ...(read.day !== about.birthDate ? { birthDate: read.day } : {}),
      ...(values.pregnant !== about.pregnant ? { pregnant: values.pregnant } : {}),
      ...(values.purpose !== about.purpose ? { purpose: values.purpose } : {}),
      ...(sex && sex !== about.sex ? { sex } : {}),
    };
    if (name.trim() !== savedName) await store.setName(name);
    if (Object.keys(change).length) await store.setAbout(change);
    setDraft({});
    return true;
  };

  return { values, asksPregnancy, errors, changed, update, save };
}

export type AboutForm = ReturnType<typeof useAboutForm>;

export function PersonFields({ form, nameLabel }: { form: AboutForm; nameLabel: string }) {
  const colors = useAppColors();
  const type = useType();
  const { values, asksPregnancy, errors, update } = form;
  const answers = [
    { label: "Sim", selected: values.pregnant === true, value: true },
    { label: "Não", selected: values.pregnant === false, value: false },
    { label: "Prefiro não dizer", selected: values.declined, value: null },
  ];
  return (
    <>
      <Field
        label={nameLabel} value={values.name} error={errors.name} onChangeText={name => update({ name })}
        hint="Aparece na saudação e no relatório para o médico." maxLength={80}
        autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="done"
      />
      <Field
        label="Data de nascimento (opcional)" value={values.birth} error={errors.birth} placeholder="dd/mm/aaaa"
        onChangeText={text => update({ birth: maskDate(text, values.birth) })}
        hint="Antes dos 18 anos, os limites da pressão são outros." keyboardType="number-pad" maxLength={10} autoComplete="off"
      />
      <View style={styles.group}>
        <Text style={[type.subhead, { color: colors.label }]}>Sexo (opcional)</Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Sexo">
          {SEXES.map(({ value, title }) => (
            <Chip key={value} label={title} selected={values.sex === value} onPress={() => update({ sex: value })} />
          ))}
        </View>
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Usado só para saber se o app deve perguntar sobre gravidez.</Text>
      </View>
      {asksPregnancy && (
        <View style={styles.group}>
          <Text style={[type.subhead, { color: colors.label }]}>Está grávida? (opcional)</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Está grávida?">
            {answers.map(({ label, selected, value }) => (
              <Chip key={label} label={label} selected={selected} onPress={() => update({ pregnant: value })} />
            ))}
          </View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            Na gravidez, uma pressão alta precisa ser avaliada mais cedo. A resposta muda os avisos que o app mostra.
          </Text>
        </View>
      )}
    </>
  );
}

export function PurposeChips({ form }: { form: AboutForm }) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View style={styles.group}>
      <Text style={[type.subhead, { color: colors.label }]}>Para que mais usa o app</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Para que mais usa o app">
        {PURPOSES.map(({ value, title }) => (
          <Chip key={value} label={title} selected={form.values.purpose === value} onPress={() => form.update({ purpose: value })} />
        ))}
      </View>
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Muda só o que o app destaca para você.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
