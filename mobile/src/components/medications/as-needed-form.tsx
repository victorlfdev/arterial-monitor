import React, { useRef, useState } from "react";
import { Text } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { parseCount } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { showToast } from "@/components/ui/snackbar";
import { useAction } from "@/components/use-action";
import { confirm } from "@/lib/confirm";
import useAppStore from "@/store/useAppStore";
import { useAppColors, useType } from "@/theme";
import type { AsNeeded } from "@/types";

interface AsNeededFormProps {
  /** Sem ele, cadastra um novo */
  medication?: AsNeeded;
  /** Já gravado: hora de sair da tela. */
  onDone: () => void;
  /** Vai excluir: o remédio some da lista antes de a tela fechar. */
  onRemoving: (removing: boolean) => void;
}

/** Um remédio sem horário. O intervalo é o que a pessoa copia da receita; o app não sugere nenhum. */
export function AsNeededForm({ medication, onDone, onRemoving }: AsNeededFormProps) {
  const colors = useAppColors();
  const type = useType();
  const navigation = useNavigation();
  // Só o que a pessoa mexeu fica no rascunho: outro aparelho pode mudar o resto com esta tela aberta.
  const [nameDraft, setName] = useState<string | null>(null);
  const [doseDraft, setDose] = useState<string | null>(null);
  const [hoursDraft, setHours] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; hours?: string }>({});
  const [run, busy, failure] = useAction();
  const name = nameDraft ?? medication?.name ?? "";
  const dose = doseDraft ?? medication?.dose ?? "";
  const hours = hoursDraft ?? medication?.minHours?.toString() ?? "";

  // Continua ligado depois de salvar: desligá-lo ao sair fecha o app no Android (react-native-screens 4.26).
  const finished = useRef(false);
  const dirty = [nameDraft, doseDraft, hoursDraft].some(draft => draft !== null);
  usePreventRemove(dirty, ({ data }) => {
    if (finished.current) { navigation.dispatch(data.action); return; }
    if (busy) return;
    void confirm({ title: "Sair sem salvar?", message: "O que você digitou será perdido.", confirmLabel: "Sair sem salvar", destructive: true })
      .then(sure => { if (sure) navigation.dispatch(data.action); });
  });
  const leave = () => {
    finished.current = true;
    onDone();
  };

  const save = () => run(async () => {
    const minHours = hours.trim() ? parseCount(hours, 72) : null;
    const found = {
      name: name.trim() ? undefined : "Digite o nome do remédio.",
      hours: hours.trim() && !minHours ? "Digite um número inteiro, de 1 a 72, ou deixe em branco." : undefined,
    };
    setErrors(found);
    if (found.name || found.hours) return;
    await useAppStore.getState().saveAsNeeded({ key: medication?.key, name, dose: dose.trim() || null, minHours });
    showToast({ message: "Remédio salvo." });
    leave();
  });

  const remove = () => run(async () => {
    if (!medication) return;
    const { dataOwner } = useAppStore.getState();
    const sure = await confirm({
      title: `Excluir ${medication.name}?`, message: "Ele sai da lista. As vezes em que você marcou que tomou continuam no relatório.", confirmLabel: "Excluir", destructive: true,
    });
    if (!sure || useAppStore.getState().dataOwner !== dataOwner) return;
    onRemoving(true);
    try {
      await useAppStore.getState().deleteAsNeeded(medication.key);
    } catch (error) {
      onRemoving(false);
      throw error;
    }
    showToast({ message: `${medication.name} excluído.` });
    leave();
  });

  return (
    <Screen>
      <Field
        label="Nome do remédio" value={name} error={errors.name} maxLength={100} autoCapitalize="sentences" editable={!busy}
        onChangeText={text => { setName(text); setErrors({}); }}
      />
      <Field label="Dose (opcional)" value={dose} hint="Como está na receita, por exemplo “1 comprimido”." maxLength={60} editable={!busy} onChangeText={setDose} />
      <Field
        label="Intervalo mínimo da receita, em horas (opcional)" value={hours} error={errors.hours} maxLength={2} inputMode="numeric" editable={!busy}
        hint="Se você marcar antes disso, o app mostra há quanto tempo foi a última e pergunta se é isso mesmo."
        onChangeText={text => { setHours(text.replace(/\D/g, "")); setErrors({}); }}
      />
      <Text style={[type.callout, { color: colors.secondaryLabel }]}>
        Este remédio não toca alarme e não aparece para quem acompanha você. Siga sempre a sua receita.
      </Text>
      {failure && <Banner tone="attention" title="Não deu certo" message={failure} />}
      <Button title="Salvar" loading={busy} onPress={() => { void save(); }} />
      {medication && <Button title="Excluir remédio" variant="danger" icon="trash" disabled={busy} onPress={() => { void remove(); }} />}
    </Screen>
  );
}
