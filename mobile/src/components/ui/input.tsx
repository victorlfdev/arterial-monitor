import React, { useId, useState } from "react";
import { Platform, StyleSheet, Text, TextInput, TextInputProps, View } from "react-native";
import { maxScale, radius, spacing, useAppColors, useType } from "@/theme";
import { Icon } from "./Icon";

export interface FieldProps extends Omit<TextInputProps, "value" | "onChangeText"> {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string | null;
  hint?: string;
  unit?: string;
  /** Números grandes, para sistólica, diastólica e pulso. */
  large?: boolean;
  ref?: React.Ref<TextInput>;
}

export function Field({
  label, value, onChangeText, error, hint, unit, large = false, ref, style, multiline, onFocus, onBlur, ...rest
}: FieldProps) {
  const colors = useAppColors();
  const type = useType();
  const id = useId();
  const [focused, setFocused] = useState(false);
  const message = error || hint;
  const borderColor = error ? colors.danger.text : focused ? colors.accent : colors.controlBorder;
  // Na web, a mensagem é ligada ao campo por aria-describedby; no celular, pelo hint.
  const web = Platform.OS === "web"
    ? { "aria-invalid": !!error, "aria-describedby": message ? id : undefined }
    : null;

  return (
    <View style={styles.field}>
      <Text style={[type.subhead, { color: colors.label }]}>
        {label}
        {/* Com números grandes a unidade sobe para o rótulo: três dígitos cabem até em 320px. */}
        {large && unit ? <Text style={[type.footnote, { color: colors.tertiaryLabel }]}> ({unit})</Text> : null}
      </Text>
      <View
        style={[
          styles.box,
          { backgroundColor: colors.systemBackground, borderColor },
          (focused || error) && styles.boxStrong,
        ]}
      >
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChangeText}
          multiline={multiline}
          accessibilityLabel={unit ? `${label}, em ${unit}` : label}
          accessibilityHint={message || undefined}
          placeholderTextColor={colors.tertiaryLabel}
          selectionColor={colors.accent}
          maxFontSizeMultiplier={large ? maxScale.display : undefined}
          onFocus={event => { setFocused(true); onFocus?.(event); }}
          onBlur={event => { setFocused(false); onBlur?.(event); }}
          {...web}
          {...rest}
          style={[
            // lineHeight em TextInput corta o texto no iOS: só o tamanho entra.
            { fontSize: large ? type.pressureMedium.fontSize : type.body.fontSize, color: colors.label },
            styles.input,
            large && styles.large,
            multiline && styles.multiline,
            style,
          ]}
        />
        {unit && !large && <Text style={[type.unit, { color: colors.tertiaryLabel }]}>{unit}</Text>}
      </View>
      {message ? (
        <View style={styles.message} accessibilityLiveRegion={error ? "polite" : "none"}>
          {error ? <Icon name="alert" size={20} color={colors.danger.text} /> : null}
          <Text nativeID={id} style={[type.footnote, styles.messageText, { color: error ? colors.danger.text : colors.secondaryLabel }]}>
            {message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  box: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: 14.5,
  },
  // A borda cresce para dentro: o conteúdo não se mexe ao focar.
  boxStrong: { borderWidth: 2.5, paddingHorizontal: 13.5 },
  input: { flex: 1, minWidth: 0, alignSelf: "stretch", paddingVertical: spacing.md, paddingHorizontal: 0, ...Platform.select({ web: { outlineStyle: "none" as never } }) },
  large: { fontWeight: "700", minHeight: 68 },
  multiline: { minHeight: 96, textAlignVertical: "top" },
  message: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  messageText: { flex: 1 },
});
