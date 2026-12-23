import React from "react";
import { Text, TextProps, useWindowDimensions } from "react-native";
import { maxScale, spacing, type, useAppColors, useFontScale } from "@/theme";

interface DisplayTextProps extends TextProps {
  name: "pressureLarge" | "largeTitle";
  /** Texto que precisa caber em uma linha. Sem isto, o texto quebra normalmente. */
  fit?: { text: string; reserved: number };
}

/**
 * Letra enorme com teto de ampliação igual no celular e na web. A escala é
 * aplicada aqui, e não pelo <Text>, para poder encolher o que não caberia:
 * uma pressão cortada na borda viraria outro número.
 */
export function DisplayText({ name, fit, style, ...rest }: DisplayTextProps) {
  const colors = useAppColors();
  const scale = Math.min(useFontScale(), maxScale.display);
  const { width } = useWindowDimensions();
  const base = type[name];
  // Um algarismo em negrito ocupa perto de 0,6 da altura da letra.
  const room = fit ? (Math.min(width, 640) - 2 * spacing.lg - fit.reserved) / (fit.text.length * 0.6) : Infinity;
  const fontSize = Math.floor(Math.min(base.fontSize * scale, room));
  return (
    <Text
      allowFontScaling={false}
      style={[base, { color: colors.label, fontSize, lineHeight: Math.ceil(fontSize * (base.lineHeight / base.fontSize)) }, style]}
      {...rest}
    />
  );
}

/** "142/88", em destaque. `reserved` é o espaço já tomado ao lado do número. */
export function BigPressure({ systolic, diastolic, reserved = 0 }: { systolic: number; diastolic: number; reserved?: number }) {
  const text = `${systolic}/${diastolic}`;
  return <DisplayText name="pressureLarge" fit={{ text, reserved }}>{text}</DisplayText>;
}
