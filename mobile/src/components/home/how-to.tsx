import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { maxScale, radius, spacing, useAppColors, useType } from "@/theme";

const HOW_TO = [
  "Fique 30 minutos sem café, cigarro ou exercício e esvazie a bexiga.",
  "Sente-se com as costas apoiadas e os pés no chão. Descanse 5 minutos.",
  "Apoie o braço na altura do coração e ponha a braçadeira direto na pele.",
  "Meça 3 vezes, em silêncio, com 1 minuto entre cada medida.",
  "De manhã, meça antes de comer e de tomar os remédios.",
];

/** Como medir direito, em cinco passos. */
export function HowToSteps() {
  const colors = useAppColors();
  const type = useType();
  return (
    <View style={styles.list}>
      {HOW_TO.map((text, index) => (
        <View key={text} accessible accessibilityLabel={`${index + 1}. ${text}`} style={styles.step}>
          <View style={[styles.number, { backgroundColor: colors.tealSoft }]}>
            <Text maxFontSizeMultiplier={maxScale.fixed} style={[type.subhead, { color: colors.label }]}>{index + 1}</Text>
          </View>
          <Text style={[type.body, styles.text, { color: colors.label }]}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  step: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  number: { width: 32, height: 32, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, paddingTop: spacing.xs },
});
