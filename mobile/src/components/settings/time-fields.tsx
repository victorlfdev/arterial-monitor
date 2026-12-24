import React, { useRef } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Field } from "@/components/ui/input";
import { spacing } from "@/theme";
import type { TimeErrors, TimeText } from "./reminder-model";

interface TimeFieldsProps {
  value: TimeText;
  onChange: (value: TimeText) => void;
  errors?: TimeErrors;
  /** Distingue um horário do outro quando há mais de um na tela, como "2º horário". */
  which?: string;
}

/** Hora e minutos, lado a lado enquanto couberem. */
export function TimeFields({ value, onChange, errors = {}, which }: TimeFieldsProps) {
  const minuteField = useRef<TextInput>(null);
  const label = (text: string) => (which ? `${text}, ${which}` : text);
  return (
    <View style={styles.time}>
      <View style={styles.part}>
        <Field
          label="Hora" accessibilityLabel={label("Hora")} large value={value.hour} error={errors.hour} placeholder="08" maxLength={2} inputMode="numeric"
          selectTextOnFocus returnKeyType="next" onSubmitEditing={() => minuteField.current?.focus()}
          onChangeText={text => onChange({ ...value, hour: text.replace(/\D/g, "") })}
        />
      </View>
      <View style={styles.part}>
        <Field
          ref={minuteField} label="Minutos" accessibilityLabel={label("Minutos")} large value={value.minute} error={errors.minute} placeholder="00" maxLength={2} inputMode="numeric"
          selectTextOnFocus returnKeyType="done"
          onChangeText={text => onChange({ ...value, minute: text.replace(/\D/g, "") })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  time: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, maxWidth: 360 },
  part: { flexGrow: 1, flexShrink: 1, flexBasis: 110 },
});
