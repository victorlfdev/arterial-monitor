import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Icon, type IconName } from "@/components/ui/Icon";
import { spacing, useAppColors, useFontScale, useType } from "@/theme";

const SIZE = 92;
const LOBES = 12;

/** Contorno ondulado de um selo. */
const seal = Array.from({ length: 145 }, (_, step) => {
  const angle = (step / 144) * 2 * Math.PI;
  const radius = SIZE / 2 - 4 + 3 * Math.cos(LOBES * angle);
  return `${step ? "L" : "M"}${(SIZE / 2 + radius * Math.cos(angle)).toFixed(1)} ${(SIZE / 2 + radius * Math.sin(angle)).toFixed(1)}`;
}).join("") + "Z";

/** Colunas que alargam com a letra. Os vazios no fim mantêm a última fileira alinhada às de cima. */
export function MedalShelf({ children }: { children: React.ReactNode }) {
  const column = [styles.column, { flexBasis: 100 * Math.min(useFontScale(), 1.6) }];
  return (
    <View style={styles.shelf}>
      {React.Children.map(children, child => <View style={column}>{child}</View>)}
      {[0, 1, 2, 3, 4].map(index => <View key={index} style={column} />)}
    </View>
  );
}

export function Medal({ title, description, icon, tone }: { title: string; description: string; icon: IconName; tone: "coral" | "teal" }) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Conquistada: ${title}. ${description}`} style={styles.medal}>
      <View style={styles.seal}>
        <Svg width={SIZE} height={SIZE}>
          <Path d={seal} fill={colors[tone]} />
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2 - 14} fill="none" stroke={colors.onGradient} strokeWidth={1.5} />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Icon name={icon} size={36} color={colors.onGradient} />
        </View>
      </View>
      <Text style={[type.subhead, styles.text, { color: colors.label }]}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shelf: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md, paddingTop: spacing.sm },
  column: { flexGrow: 1, flexShrink: 1 },
  medal: { alignItems: "center", gap: spacing.sm, paddingBottom: spacing.xl },
  seal: { width: SIZE, height: SIZE },
  center: { alignItems: "center", justifyContent: "center" },
  text: { textAlign: "center" },
});
