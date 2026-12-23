import { useAppColors, useReduceMotion } from "@/theme";

/** Cabeçalho único para as quatro pilhas: mesma cor da tela, sem linha embaixo. */
export function useStackOptions() {
  const colors = useAppColors();
  const reduceMotion = useReduceMotion();
  return {
    headerStyle: { backgroundColor: colors.headerBackgroundColor },
    headerTintColor: colors.headerTintColor,
    headerTitleStyle: { fontSize: 20, fontWeight: "700" as const },
    headerShadowVisible: false,
    headerBackTitle: "Voltar",
    contentStyle: { backgroundColor: colors.secondarySystemBackground },
    animation: reduceMotion ? ("fade" as const) : ("default" as const),
  };
}
