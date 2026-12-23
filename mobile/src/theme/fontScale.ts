import { useEffect, useState } from "react";
import { Platform, useWindowDimensions } from "react-native";

function webFontScale(): number {
  if (Platform.OS !== "web" || typeof document === "undefined") return 1;
  return parseFloat(document.documentElement.style.getPropertyValue("--font-scale")) || 1;
}

/**
 * Escala de fonte escolhida pela pessoa. No celular serve para decidir layout
 * (ex.: empilhar em vez de pôr lado a lado); o tamanho do texto já é escalado
 * pelo próprio <Text>. Na web vem da variável CSS `--font-scale`.
 */
export function useFontScale(): number {
  const native = useWindowDimensions().fontScale;
  const [web, setWeb] = useState(webFontScale);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setWeb(webFontScale()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, []);

  return Platform.OS === "web" ? web : native || 1;
}

/**
 * Tamanho de fonte para `StyleSheet`. No iOS e no Android devolve a base:
 * o <Text> já aplica a escala do sistema, multiplicar aqui dobraria o efeito.
 */
export function scaleFont(baseSize: number, fontScale: number = 1): number {
  return Platform.OS === "web" ? baseSize * fontScale : baseSize;
}
