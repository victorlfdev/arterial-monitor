import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

interface GoalRingProps {
  current: number;
  target: number;
  size: number;
  color: string;
  track: string;
  children?: React.ReactNode;
}

/** O que falta tem traço fino e o que foi feito, grosso: a diferença não depende só da cor. Até este alvo, cada passo é um pedaço do anel; depois, o anel é contínuo. */
const MAX_SEGMENTS = 7;

function arc(center: number, radius: number, from: number, to: number): string {
  const at = (turn: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${(center + radius * Math.cos(angle)).toFixed(2)} ${(center + radius * Math.sin(angle)).toFixed(2)}`;
  };
  // Uma volta inteira precisa de dois arcos: início e fim no mesmo ponto não desenham nada.
  const middle = (from + to) / 2;
  return `M${at(from)}A${radius} ${radius} 0 0 1 ${at(middle)}A${radius} ${radius} 0 0 1 ${at(to)}`;
}

export function GoalRing({ current, target, size, color, track, children }: GoalRingProps) {
  const thick = Math.round(size * 0.1);
  const thin = Math.max(2, Math.round(size * 0.03));
  const radius = (size - thick) / 2;
  const segments = target <= MAX_SEGMENTS ? target : 1;
  // Espaço entre pedaços, já descontadas as pontas redondas.
  const gap = segments > 1 ? (thick * 1.6) / (2 * Math.PI * radius) : 0;
  const done = Math.min(1, Math.max(0, current / target));

  const paths = segments > 1
    ? Array.from({ length: segments }, (_, index) => {
        const filled = index < current;
        return { d: arc(size / 2, radius, index / segments + gap / 2, (index + 1) / segments - gap / 2), filled };
      })
    : [{ d: arc(size / 2, radius, 0, 1), filled: false }, ...(done > 0 ? [{ d: arc(size / 2, radius, 0, done), filled: true }] : [])];

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Svg width={size} height={size}>
        {paths.map(({ d, filled }, index) => (
          <Path key={index} d={d} fill="none" stroke={filled ? color : track} strokeWidth={filled ? thick : thin} strokeLinecap="round" />
        ))}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
});
