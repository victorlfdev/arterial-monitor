import { useWindowDimensions } from "react-native";
import { useFontScale } from "@/theme";

/** Largura do menu lateral. */
export const RAIL_WIDTH = 112;
/** A partir daqui o menu vai para o lado: tablet deitado e janela larga do navegador. */
const RAIL_MIN = 840;
/** Duas colunas só quando cada uma ainda tem o tamanho de um celular. */
const COLUMNS_MIN = 760;

export const useRail = () => useWindowDimensions().width >= RAIL_MIN;

/** Com a letra ampliada, o conteúdo pede mais espaço, e as duas colunas viram uma mais cedo. */
export function useTwoColumns(): boolean {
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  return width >= RAIL_MIN && (width - RAIL_WIDTH) / fontScale >= COLUMNS_MIN;
}
