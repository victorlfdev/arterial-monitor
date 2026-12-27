import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useHeaderHeight, usePreventRemove } from "expo-router/react-navigation";
import { SevereSymptomNotice } from "@/components/home/emergency";
import { MedicationFields, rememberMedication } from "@/components/home/medication-fields";
import { MonitorCamera } from "@/components/home/monitor-camera";
import { Page, WhenReady } from "@/components/home/page";
import {
  SYMPTOMS, canAssess, changedFields, formatWhen, initialValues, isUnusual, joinSymptoms, maskDate, maskTime, needsEmergencyNotice, readForm, readNumberInput,
  type FormErrors, type FormValues,
} from "@/components/home/reading-form-model";
import { useRail } from "@/components/use-layout";
import { useClock } from "@/components/home/use-clock";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { GradientButton } from "@/components/ui/gradient-button";
import { Icon } from "@/components/ui/Icon";
import { Field } from "@/components/ui/input";
import { useOwnerChanged } from "@/components/use-owner-changed";
import { ageOn } from "@/lib/age";
import { confirm } from "@/lib/confirm";
import { isOcrAvailable } from "@/services/ocr";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useFontScale, useType } from "@/theme";
import type { Reading } from "@/types";

const FIELD_ORDER = ["systolic", "diastolic", "heartRate", "date", "time"] as const;
const NUMBER_FIELDS = ["systolic", "diastolic", "heartRate"] as const;
/** Espaço para o rótulo acima do campo com erro. */
const LABEL_ROOM = 48;
/** Depois que "Mais detalhes" abre e a mensagem ocupa seu lugar. */
const REVEAL_DELAY_MS = 100;
type FieldName = (typeof FIELD_ORDER)[number];
type NumberField = (typeof NUMBER_FIELDS)[number];

/** Nova medição ou, com `id`, a edição de uma. `inHistory`: aberta pelo Histórico, na pilha dele. */
export function ReadingFormScreen({ inHistory = false }: { inHistory?: boolean }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const changed = useOwnerChanged(id);
  return <WhenReady key={id ?? "new"}>{() => (id ? <EditReading id={changed ? NaN : Number(id)} inHistory={inHistory} /> : <ReadingForm original={null} />)}</WhenReady>;
}

function EditReading({ id, inHistory }: { id: number; inHistory: boolean }) {
  const router = useRouter();
  // Congela a medição ao abrir: um sync no meio da edição não troca o que está na tela.
  const [original] = useState(() => useAppStore.getState().readings.find(reading => reading.id === id) ?? null);
  if (original) return <ReadingForm original={original} inHistory={inHistory} />;
  return (
    <Page>
      <EmptyState
        icon="search" title="Medição não encontrada" message="Ela pode ter sido excluída."
        action={inHistory ? { label: "Voltar ao histórico", onPress: () => router.dismissTo("/historico") } : { label: "Voltar ao início", onPress: () => router.dismissTo("/") }}
      />
    </Page>
  );
}

function ReadingForm({ original, inHistory = false }: { original: Reading | null; inHistory?: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  // Com o menu ao lado, nada separa o rodapé da barra do sistema.
  const rail = useRail();
  const headerHeight = useHeaderHeight();
  const fontScale = useFontScale();
  const stacked = fontScale > 1.3;
  const now = useClock();
  const about = useAppStore(state => state.about);

  const [initial] = useState(() => initialValues(original, useAppStore.getState().readings[0]?.arm ?? null));
  const [values, setValues] = useState<FormValues>(initial);
  const [medicationDraft, setMedicationDraft] = useState<string | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(() => !!original && (original.medication_used !== null || !!original.symptoms || !!original.notes));
  const [focusField, setFocusField] = useState<{ name: FieldName } | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const busy = useRef(false);
  const inputs = useRef<Partial<Record<FieldName, TextInput | null>>>({});
  const scroller = useRef<ScrollView>(null);
  const column = useRef<View>(null);
  /** O campo com erro que ainda precisa ficar à vista. */
  const pending = useRef<FieldName | null>(null);

  const dirty = JSON.stringify(values) !== JSON.stringify(initial) || !!medicationDraft?.trim();
  const update = (change: Partial<FormValues>) => {
    setValues(current => ({ ...current, ...change }));
    setSaveError(null);
  };

  const asking = useRef(false);
  const saved = useRef(false);
  // Continua ligada depois de salvar: desligá-la muda o cabeçalho no mesmo quadro em que a
  // tela sai da pilha, e isso fecha o app no Android (react-native-screens 4.26).
  usePreventRemove(dirty, ({ data }) => {
    if (saved.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (asking.current || busy.current) return;
    asking.current = true;
    Keyboard.dismiss();
    void confirm({
      title: "Sair sem salvar?",
      message: "O que você digitou será perdido.",
      confirmLabel: "Sair sem salvar",
      destructive: true,
    }).then(leave => {
      asking.current = false;
      if (leave) navigation.dispatch(data.action);
    });
  });
  // Fechar ou recarregar a página também perderia o que foi digitado.
  useEffect(() => {
    if (Platform.OS !== "web" || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // O foco só traz o campo à vista: a mensagem, logo abaixo, ficaria atrás do rodapé. Com ele no alto, os dois aparecem.
  const reveal = useCallback(() => {
    const input = pending.current && inputs.current[pending.current];
    if (!input || !column.current) return;
    input.measureLayout(column.current, (left, top) => scroller.current?.scrollTo({ y: Math.max(0, top - LABEL_ROOM * fontScale), animated: true }));
  }, [fontScale]);

  // O campo com erro pode estar em "Mais detalhes", que acabou de abrir.
  useEffect(() => {
    if (!focusField) return;
    inputs.current[focusField.name]?.focus();
    pending.current = focusField.name;
    const timer = setTimeout(reveal, REVEAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [focusField, reveal]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Keyboard.addListener("keyboardDidShow", () => { setKeyboardOpen(true); reveal(); });
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, [reveal]);

  const changeNumber = (field: NumberField) => (text: string) => {
    const index = NUMBER_FIELDS.indexOf(field);
    const { values: typed, advance } = readNumberInput(text, values[field]);
    const change: Partial<Record<NumberField, string>> = {};
    typed.slice(0, NUMBER_FIELDS.length - index).forEach((value, offset) => { change[NUMBER_FIELDS[index + offset]] = value; });
    update(change);
    setErrors(current => ({ ...current, ...Object.fromEntries(Object.keys(change).map(key => [key, undefined])) }));
    const next = NUMBER_FIELDS[index + 1];
    // Só pula para um campo vazio: numa correção, a pessoa fica onde está.
    if (advance && next && !original && !values[next]) inputs.current[next]?.focus();
  };

  const when = values.when ?? formatWhen(now);
  const changeWhen = (change: Partial<typeof when>) => {
    update({ when: { ...when, ...change } });
    setErrors(current => ({ ...current, date: undefined, time: undefined }));
  };

  const save = async () => {
    // O ref barra o segundo toque antes mesmo de a tela se redesenhar.
    if (busy.current) return;
    busy.current = true;
    setSaveError(null);
    const { errors: found, input } = readForm(values, original);
    setErrors(found);
    if (!input) {
      busy.current = false;
      const first = FIELD_ORDER.find(field => found[field]);
      if (first === "date" || first === "time") setOpen(true);
      if (first) setFocusField({ name: first });
      return;
    }
    try {
      if (isUnusual(input)) {
        const pulse = input.heart_rate ? `, com pulso ${input.heart_rate}` : "";
        const sure = await confirm({
          title: "Confira os números",
          message: `Você digitou ${input.systolic} por ${input.diastolic}${pulse}. É um valor pouco comum. Está igual ao visor do aparelho?`,
          confirmLabel: "Está igual, salvar",
        });
        if (!sure) return;
      }
      setSaving(true);
      if (values.medicationUsed === 1 && medicationDraft?.trim()) input.medication_name = await rememberMedication(medicationDraft);
      const store = useAppStore.getState();
      const id = original ? original.id : await store.addReading(input);
      if (original) {
        const changes = changedFields(input, original);
        if (Object.keys(changes).length) await store.updateReading(original.id, changes);
      }
      saved.current = true;
      Keyboard.dismiss();
      // Volta ao resultado já aberto, se houver.
      router.dismissTo({ pathname: inHistory ? "/medicao" : "/result", params: { id: String(id), mode: original ? "edited" : "new" } });
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      if (!saved.current) {
        busy.current = false;
        setSaving(false);
      }
    }
  };

  const numberField = (field: NumberField, label: string, unit: string) => (
    <Field
      ref={input => { inputs.current[field] = input; }}
      label={label} unit={unit} large
      value={values[field]} onChangeText={changeNumber(field)} error={errors[field]}
      keyboardType="number-pad" autoFocus={field === "systolic" && !original} selectTextOnFocus={!!original}
      autoComplete="off" submitBehavior="submit"
      onSubmitEditing={() => {
        const next = NUMBER_FIELDS[NUMBER_FIELDS.indexOf(field) + 1];
        if (next) inputs.current[next]?.focus();
        else void save();
      }}
    />
  );

  const symptoms = joinSymptoms(values.symptoms, values.otherSymptoms);
  const [systolic, diastolic] = canAssess(values) ? [Number(values.systolic), Number(values.diastolic)] : [NaN, NaN];
  const showEmergency = needsEmergencyNotice(systolic, diastolic, symptoms, { pregnant: about.pregnant, age: ageOn(about.birthDate, now) });
  // No iOS a barra de abas flutua sobre a tela; no Android e na web ela já ocupa o próprio espaço.
  const footerInset = (rail || Platform.OS === "ios") && !keyboardOpen ? insets.bottom : 0;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" enabled={Platform.OS !== "web"} keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroller} onScrollBeginDrag={() => { pending.current = null; }} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <View ref={column} style={styles.column}>
          {!original && (
            <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
              Antes de medir, sente-se e descanse 5 minutos, com o braço apoiado.
            </Text>
          )}
          <View style={styles.group}>
            <View style={!stacked && styles.pair}>
              <View style={!stacked && styles.half}>{numberField("systolic", "Máxima (sistólica)", "mmHg")}</View>
              <View style={stacked ? styles.stackedGap : styles.half}>{numberField("diastolic", "Mínima (diastólica)", "mmHg")}</View>
            </View>
            {numberField("heartRate", "Pulso, se o aparelho mostrar", "bpm")}
            {isOcrAvailable() && (
              <MonitorCamera
                onRead={({ systolic, diastolic, heartRate }) => {
                  const text = (value: number | null) => (value === null ? "" : String(value));
                  update({ systolic: text(systolic), diastolic: text(diastolic), heartRate: text(heartRate) });
                  setErrors({});
                }}
              />
            )}
          </View>

          <View style={styles.group}>
            <Text style={[type.subhead, { color: colors.label }]}>Braço</Text>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Braço">
              {([["Esquerdo", "left"], ["Direito", "right"]] as const).map(([label, arm]) => (
                <Chip key={arm} label={label} selected={values.arm === arm} onPress={() => update({ arm: values.arm === arm ? null : arm })} />
              ))}
            </View>
          </View>

          <View style={styles.details}>
            <Pressable
              onPress={() => setOpen(!open)}
              accessibilityRole="button" accessibilityLabel="Mais detalhes" aria-expanded={open}
              accessibilityHint="Remédio, sintomas, observações, data e hora"
              style={({ pressed }) => [styles.toggle, { borderColor: colors.separator }, pressed && styles.pressed]}
            >
              <View style={styles.toggleText}>
                <Text style={[type.headline, { color: colors.label }]}>Mais detalhes</Text>
                {!open && <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Remédio, sintomas, observações, data e hora</Text>}
              </View>
              <Icon name={open ? "chevron-up" : "chevron-down"} size={28} color={colors.secondaryLabel} />
            </Pressable>

            {open && (
              <View style={styles.detailsBody}>
                <MedicationFields
                  used={values.medicationUsed} name={values.medicationName} draft={medicationDraft}
                  onUsedChange={medicationUsed => { update({ medicationUsed }); if (medicationUsed !== 1) setMedicationDraft(null); }}
                  onNameChange={medicationName => update({ medicationName })}
                  onDraftChange={setMedicationDraft}
                />

                <View style={styles.group}>
                  <Text style={[type.subhead, { color: colors.label }]}>Está sentindo algo?</Text>
                  <View style={styles.chips}>
                    {SYMPTOMS.map(symptom => {
                      const selected = values.symptoms.includes(symptom);
                      return (
                        <Chip
                          key={symptom} label={symptom} role="checkbox" selected={selected}
                          onPress={() => update({ symptoms: selected ? values.symptoms.filter(item => item !== symptom) : [...values.symptoms, symptom] })}
                        />
                      );
                    })}
                  </View>
                  {showEmergency && <SevereSymptomNotice symptoms={symptoms} />}
                  <Field label="Outros sintomas" value={values.otherSymptoms} onChangeText={otherSymptoms => update({ otherSymptoms })} maxLength={1500} />
                </View>

                <Field label="Observações" value={values.notes} onChangeText={notes => update({ notes })} multiline maxLength={2000} />

                <View style={styles.group}>
                  <View style={!stacked && styles.pair}>
                    <View style={!stacked && styles.half}>
                      <Field
                        ref={input => { inputs.current.date = input; }}
                        label="Data da medição" value={when.date} error={errors.date} placeholder="dd/mm/aaaa"
                        onChangeText={text => changeWhen({ date: maskDate(text, when.date) })}
                        keyboardType="number-pad" selectTextOnFocus maxLength={10} autoComplete="off"
                      />
                    </View>
                    <View style={stacked ? styles.stackedGap : styles.half}>
                      <Field
                        ref={input => { inputs.current.time = input; }}
                        label="Hora" value={when.time} error={errors.time} placeholder="hh:mm"
                        onChangeText={text => changeWhen({ time: maskTime(text, when.time) })}
                        keyboardType="number-pad" selectTextOnFocus maxLength={5} autoComplete="off"
                      />
                    </View>
                  </View>
                  {values.when
                    ? <Button title="Agora" icon="clock" variant="secondary" accessibilityLabel="Usar a data e a hora de agora" style={styles.start} onPress={() => { update({ when: null }); setErrors(current => ({ ...current, date: undefined, time: undefined })); }} />
                    : <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Será usada a hora em que você salvar.</Text>}
                </View>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: spacing.md + footerInset, borderTopColor: colors.separator, backgroundColor: colors.secondarySystemBackground }]}>
        <View style={styles.footerColumn}>
          {saveError && (
            <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, { color: colors.danger.text }]}>{saveError}</Text>
          )}
          <GradientButton title="Salvar" onPress={save} loading={saving} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  column: { width: "100%", maxWidth: 640, gap: spacing.xl },
  group: { gap: spacing.md },
  pair: { flexDirection: "row", gap: spacing.md },
  half: { flex: 1 },
  stackedGap: { marginTop: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  start: { alignSelf: "flex-start" },
  details: { gap: spacing.lg },
  detailsBody: { gap: spacing.xxl },
  toggle: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.md, borderTopWidth: 1, paddingTop: spacing.md },
  toggleText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.6 },
  footer: { alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  footerColumn: { width: "100%", maxWidth: 640, gap: spacing.sm },
});
