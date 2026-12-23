import { useMemo } from "react";
import type { TextStyle } from "react-native";
import { scaleFont, useFontScale } from "./fontScale";

/** Escala tipográfica. Nada abaixo de 14; texto corrido em 17. Cor não entra aqui. */
export const type = {
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: "700" },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  headline: { fontSize: 18, lineHeight: 24, fontWeight: "600" },
  body: { fontSize: 17, lineHeight: 24, fontWeight: "400" },
  callout: { fontSize: 16, lineHeight: 22, fontWeight: "400" },
  subhead: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  footnote: { fontSize: 15, lineHeight: 20, fontWeight: "400" },
  caption: { fontSize: 14, lineHeight: 18, fontWeight: "500" },
  pressureLarge: { fontSize: 56, lineHeight: 62, fontWeight: "700" },
  pressureMedium: { fontSize: 32, lineHeight: 38, fontWeight: "700" },
  unit: { fontSize: 16, lineHeight: 22, fontWeight: "400" },
} as const satisfies Record<string, TextStyle>;

export type TypeName = keyof typeof type;

/** `type` pronto para usar; na web já vem multiplicado por `--font-scale`. */
export function useType(): Record<TypeName, TextStyle> {
  const fontScale = useFontScale();
  return useMemo(
    () =>
      Object.fromEntries(
        Object.entries(type).map(([name, style]) => [
          name,
          {
            ...style,
            fontSize: scaleFont(style.fontSize, fontScale),
            lineHeight: scaleFont(style.lineHeight, fontScale),
          },
        ])
      ) as Record<TypeName, TextStyle>,
    [fontScale]
  );
}

/** Teto de ampliação para números enormes e rótulos presos a um desenho. */
export const maxScale = { display: 1.4, fixed: 1.3 } as const;
