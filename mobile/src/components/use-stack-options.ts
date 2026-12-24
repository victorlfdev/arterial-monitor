import { useWindowDimensions } from "react-native";
import { useAppColors, useReduceMotion } from "@/theme";

/** Cabeçalho único para as quatro pilhas: mesma cor da tela, sem linha embaixo. */
export function useStackOptions() {
  const colors = useAppColors();
  const reduceMotion = useReduceMotion();
  // O conteúdo é uma coluna no meio: em tela larga, o título à esquerda ficaria longe dele.
  const wide = useWindowDimensions().width >= 700;
  return {
    headerStyle: { backgroundColor: colors.headerBackgroundColor },
    headerTintColor: colors.headerTintColor,
    headerTitleStyle: { fontSize: 20, fontWeight: "700" as const },
    headerTitleAlign: wide ? ("center" as const) : ("left" as const),
    headerShadowVisible: false,
    headerBackTitle: "Voltar",
    contentStyle: { backgroundColor: colors.secondarySystemBackground },
    animation: reduceMotion ? ("fade" as const) : ("default" as const),
  };
}
