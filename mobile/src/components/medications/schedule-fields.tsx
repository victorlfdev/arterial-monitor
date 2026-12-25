import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatDay, maskDate } from "@/components/settings/reminder-model";
import { Chip } from "@/components/ui/chip";
import { Field } from "@/components/ui/input";
import { addDays, dayKey } from "@/lib/dates";
import { ALL_WEEKDAYS, hasWeekday, toggleWeekday, WEEK_ORDER } from "@/lib/schedule";
import { spacing, useAppColors, useType } from "@/theme";
import type { Days, DaysProblems, Duration } from "./treatment-draft";

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const digits = (text: string) => text.replace(/\D/g, "");

interface DurationFieldsProps {
  value: Duration;
  problem?: string;
  onChange: (change: Partial<Duration>) => void;
  /** No cadastro, a pergunta já é o título do passo. */
  creating: boolean;
}

export function DurationFields({ value, problem, onChange, creating }: DurationFieldsProps) {
  const colors = useAppColors();
  const type = useType();
  const { kind } = value;
  return (
    <View style={styles.group}>
      {!creating && <Text style={[type.subhead, { color: colors.label }]}>Por quanto tempo?</Text>}
      <View accessibilityRole="radiogroup" accessibilityLabel="Por quanto tempo?" style={styles.chips}>
        <Chip label="Sem data para acabar" selected={kind === "never"} onPress={() => onChange({ kind: "never" })} />
        <Chip label="Por alguns dias" selected={kind === "days"} onPress={() => onChange({ kind: "days" })} />
        <Chip label="Até uma data" selected={kind === "until"} onPress={() => onChange({ kind: "until" })} />
      </View>
      {kind === "days" && (
        <Field
          label="Quantos dias?" value={value.days} error={problem} maxLength={3} inputMode="numeric"
          hint={creating ? "A contar da primeira dose." : "A contar da próxima dose, e não do começo do tratamento."}
          onChangeText={text => onChange({ kind, days: digits(text) })}
        />
      )}
      {kind === "until" && (
        <Field
          label="Último dia" value={value.until} error={problem} hint="Esse dia ainda conta." placeholder="dd/mm/aaaa" maxLength={10} inputMode="numeric"
          onChangeText={text => onChange({ kind, until: maskDate(text) })}
        />
      )}
    </View>
  );
}

interface DaysFieldsProps {
  value: Days;
  problems: DaysProblems;
  onChange: (change: Partial<Days>) => void;
  /** Falso quando os horários de hoje já passaram: a próxima dose não pode ser hoje. */
  today: boolean;
  now: Date;
}

export function DaysFields({ value, problems, onChange, today, now }: DaysFieldsProps) {
  const colors = useAppColors();
  const type = useType();
  const { kind, weekdays, next } = value;
  const cycle = kind === "alternate" || kind === "every";
  // Fixa a data que está à vista: ela não pode mudar sozinha depois da escolha.
  const setCycle = (change: Partial<Days>) => onChange({ kind, every: value.every, next, ...change });

  const day = dayKey(now);
  const near = [...(today ? [{ label: "Hoje", date: formatDay(day) }] : []), { label: "Amanhã", date: formatDay(addDays(day, 1)) }];
  const other = value.otherDate || !near.some(({ date }) => date === next);

  return (
    <View style={styles.group}>
      <Text style={[type.subhead, { color: colors.label }]}>Em quais dias?</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Em quais dias?" style={styles.chips}>
        <Chip label="Todos os dias" selected={kind === "daily"} onPress={() => onChange({ kind: "daily" })} />
        <Chip label="Dias da semana" selected={kind === "weekdays"} onPress={() => onChange({ kind: "weekdays", weekdays: weekdays === ALL_WEEKDAYS ? 0 : weekdays })} />
        <Chip label="Dia sim, dia não" selected={kind === "alternate"} onPress={() => setCycle({ kind: "alternate" })} />
        <Chip label="A cada X dias" selected={kind === "every"} onPress={() => setCycle({ kind: "every" })} />
      </View>

      {kind === "weekdays" && (
        <>
          <Text style={[type.subhead, { color: colors.label }]}>Quais dias da semana?</Text>
          <View style={styles.chips}>
            {WEEK_ORDER.map(index => (
              <Chip
                key={index} role="checkbox" label={WEEKDAYS[index]} selected={hasWeekday(weekdays, index)}
                onPress={() => onChange({ kind, weekdays: toggleWeekday(weekdays, index) })}
              />
            ))}
          </View>
          {problems.weekdays && <Text accessibilityLiveRegion="polite" style={[type.callout, { color: colors.danger.text }]}>{problems.weekdays}</Text>}
        </>
      )}
      {kind === "every" && (
        <Field
          label="De quantos em quantos dias?" value={value.every} error={problems.every} hint="De 2 a 90." maxLength={2} inputMode="numeric"
          onChangeText={text => setCycle({ every: digits(text) })}
        />
      )}
      {cycle && (
        <>
          <Text style={[type.subhead, { color: colors.label }]}>Próxima dose</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Próxima dose" style={styles.chips}>
            {near.map(({ label, date }) => (
              <Chip key={label} label={label} selected={!other && next === date} onPress={() => setCycle({ next: date, otherDate: false })} />
            ))}
            <Chip label="Outra data" selected={other} onPress={() => { if (!other) setCycle({ next: "", otherDate: true }); }} />
          </View>
          {other && (
            <Field
              label="Data da próxima dose" value={next} error={problems.next} placeholder="dd/mm/aaaa" maxLength={10} inputMode="numeric"
              onChangeText={text => setCycle({ next: maskDate(text), otherDate: true })}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
