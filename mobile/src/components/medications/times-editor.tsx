import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatTime } from "@/components/settings/format";
import { joinList, type TimeText } from "@/components/settings/reminder-model";
import { TimeFields } from "@/components/settings/time-fields";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { INTERVAL_HOURS } from "@/lib/schedule";
import { spacing, useAppColors, useType } from "@/theme";
import type { MedicationReminder } from "@/types";
import { LiveText } from "./live-text";
import { EMPTY_TIME, MAX_TIMES, timeRows, type Slot, type Times, type TimesProblems } from "./treatment-draft";

const PRESETS = [{ hour: 8, label: "De manhã, 08:00" }, { hour: 12, label: "No almoço, 12:00" }, { hour: 20, label: "À noite, 20:00" }];

interface TimesEditorProps {
  value: Times;
  /** Os horários gravados; vazio ao cadastrar, quando aparecem também os horários prontos. */
  saved: readonly MedicationReminder[];
  /** O que `value` resulta, em ordem do relógio */
  slots: Slot[];
  problems: TimesProblems;
  onChange: (change: Partial<Times>) => void;
}

/** Os horários de um remédio: um a um, ou de tantas em tantas horas. */
export function TimesEditor({ value, saved, slots, problems, onChange }: TimesEditorProps) {
  const colors = useAppColors();
  const type = useType();
  const creating = !saved.length;
  const { mode, presets, added, hours, first } = value;
  // Cada mudança fixa também o que está à vista: outro aparelho não troca o modo no meio da edição.
  const setFixed = (change: Partial<Times>) => onChange({ mode: "fixed", ...change });
  const setInterval = (change: Partial<Times>) => onChange({ mode: "interval", hours, first, ...change });

  const rows = timeRows(value, saved);
  const count = presets.length + rows.length;
  const addedAt = (index: number) => index - (rows.length - added.length);
  const setRow = (index: number, text: TimeText) => {
    const { id } = rows[index];
    setFixed(id === undefined ? { added: added.map((item, at) => (at === addedAt(index) ? text : item)) } : { changed: { ...value.changed, [id]: text } });
  };
  const removeRow = (index: number) => {
    const { id } = rows[index];
    setFixed(id === undefined ? { added: added.filter((_, at) => at !== addedAt(index)) } : { removed: [...value.removed, id] });
  };
  const rowName = (index: number) => (rows.length < 2 ? undefined : creating ? `outro horário ${index + 1}` : `${index + 1}º horário`);

  const problem = (message?: string) => message
    ? <Text accessibilityLiveRegion="polite" style={[type.callout, { color: colors.danger.text }]}>{message}</Text>
    : null;

  return (
    <View style={styles.times}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Como são os horários?" style={styles.chips}>
        <Chip label="Horários fixos" selected={mode === "fixed"} onPress={() => setFixed({})} />
        <Chip label="De tantas em tantas horas" selected={mode === "interval"} onPress={() => setInterval({})} />
      </View>

      {mode === "interval" ? (
        <>
          <View style={styles.group}>
            <Text style={[type.subhead, { color: colors.label }]}>De quantas em quantas horas?</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="De quantas em quantas horas?" style={styles.chips}>
              {INTERVAL_HOURS.map(item => <Chip key={item} label={`${item} horas`} selected={hours === item} onPress={() => setInterval({ hours: item })} />)}
            </View>
            {problem(problems.hours)}
          </View>
          <View style={styles.group}>
            <Text style={[type.subhead, { color: colors.label }]}>Primeira dose do dia</Text>
            <TimeFields value={first} errors={problems.first} which="primeira dose do dia" onChange={text => setInterval({ first: text })} />
          </View>
          <LiveText style={[type.body, { color: colors.label }]}>
            {slots.length ? `Você vai tomar às ${joinList(slots.map(formatTime))}.` : "Escolha o intervalo e a primeira hora para ver os horários."}
          </LiveText>
        </>
      ) : (
        <>
          {creating && PRESETS.map(({ hour, label }) => {
            const selected = presets.includes(hour);
            return (
              <Button
                key={hour} title={label} role="checkbox" checked={selected} icon={selected ? "check" : undefined} variant={selected ? "primary" : "secondary"} style={styles.main}
                disabled={!selected && count >= MAX_TIMES}
                onPress={() => setFixed({ presets: selected ? presets.filter(item => item !== hour) : [...presets, hour] })}
              />
            );
          })}
          {rows.map(({ id, text }, index) => (
            <View key={id ?? `novo-${addedAt(index)}`} style={styles.group}>
              {!creating && rows.length > 1 && <Text style={[type.subhead, { color: colors.label }]}>{rowName(index)}</Text>}
              <TimeFields value={text} errors={problems.rows?.[index]} which={rowName(index)} onChange={next => setRow(index, next)} />
              {/* O último horário não sai: para isso existe Excluir. */}
              {(creating || rows.length > 1) && (
                <Button
                  title="Tirar este horário" variant="ghost" style={styles.link} accessibilityLabel={rowName(index) && `Tirar ${rowName(index)}`}
                  onPress={() => removeRow(index)}
                />
              )}
            </View>
          ))}
          {count < MAX_TIMES && (
            <Button title="Outro horário" icon="add" variant="secondary" style={styles.main} onPress={() => setFixed({ added: [...added, EMPTY_TIME] })} />
          )}
          {creating && <Text style={[type.callout, { color: colors.secondaryLabel }]}>Pode marcar mais de um.</Text>}
        </>
      )}
      {problem(problems.choice)}
    </View>
  );
}

const styles = StyleSheet.create({
  times: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  group: { gap: spacing.sm },
  main: { minHeight: 60 },
  link: { alignSelf: "flex-start", paddingHorizontal: 0 },
});
