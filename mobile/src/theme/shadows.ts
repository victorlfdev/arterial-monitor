import type { ViewStyle } from "react-native";

/** Só dois níveis: cartão pousado na tela e aviso flutuando sobre ela. */
export const shadows = {
  card: { boxShadow: "0px 1px 2px rgba(22, 25, 27, 0.08)" },
  overlay: { boxShadow: "0px 6px 20px rgba(0, 0, 0, 0.22)" },
} as const satisfies Record<string, ViewStyle>;
