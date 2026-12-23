import { useSyncExternalStore } from "react";
import { Platform, useColorScheme } from "react-native";

/**
 * Paleta do app. Tudo é string hexadecimal nas três plataformas, para que o
 * contraste possa ser calculado em teste (theme/__tests__/contrast.test.js).
 *
 * Regra da casa: cor viva é preenchimento, nunca texto. Texto usa `label`,
 * `secondaryLabel`, `tertiaryLabel`, `accent` ou os tokens `.text`.
 */
export interface AppColors {
  isDark: boolean;

  /** Texto principal, de apoio e discreto. Os três são legíveis em qualquer superfície neutra. */
  label: string;
  secondaryLabel: string;
  tertiaryLabel: string;

  /** Superfície: cartões, campos, cabeçalho das abas. */
  systemBackground: string;
  /** Fundo da tela, atrás dos cartões. */
  secondarySystemBackground: string;
  /** Preenchimento neutro: trilhos, botões secundários, círculos de ícone. */
  tertiarySystemBackground: string;
  /** Linha decorativa. Não serve para contornar controles. */
  separator: string;
  /** Contorno de campos e chips (3:1 ou mais). */
  controlBorder: string;

  /** Ação: links, seleção, botão primário. */
  accent: string;
  onAccent: string;
  accentSoft: string;

  /** Cores da marca. Só preenchimento, sempre com `onGradient` por cima. */
  coral: string;
  teal: string;
  gradientStart: string;
  gradientMiddle: string;
  gradientEnd: string;
  onGradient: string;

  /** Versões da marca que passam de 3:1: linhas, marcadores, barras, ícones. */
  coralStrong: string;
  tealStrong: string;
  coralSoft: string;
  tealSoft: string;

  pressure: Record<"normal" | "elevated" | "high", { fill: string; text: string; soft: string }>;
  success: { text: string; soft: string };
  warning: { text: string; soft: string };
  danger: { text: string; soft: string };

  /** Nomes de sistema mantidos por compatibilidade; já apontam para tons legíveis. */
  systemBlue: string;
  systemGreen: string;
  systemOrange: string;
  systemRed: string;
  headerBackgroundColor: string;
  headerTintColor: string;
}

const brand = {
  coral: "#FF6B6B",
  teal: "#2EC4B6",
  gradientStart: "#FF6B6B",
  // Sem este meio-termo, coral e teal se misturam em cinza no centro do botão.
  gradientMiddle: "#F7B58C",
  gradientEnd: "#2EC4B6",
  onGradient: "#1C1C1E",
};

const fills = { normal: "#06D6A0", elevated: "#FFD166", high: "#EF476F" };

export const lightColors: AppColors = {
  ...brand,
  isDark: false,
  label: "#16191B",
  secondaryLabel: "#474D52",
  tertiaryLabel: "#5C6368",
  systemBackground: "#FFFFFF",
  secondarySystemBackground: "#F3F6F6",
  tertiarySystemBackground: "#E6ECEB",
  separator: "#D3DAD9",
  controlBorder: "#7B8488",
  accent: "#0062CC",
  onAccent: "#FFFFFF",
  accentSoft: "#E3EFFC",
  coralStrong: "#D6453F",
  tealStrong: "#068F82",
  coralSoft: "#FFE4E1",
  tealSoft: "#D8F3EF",
  pressure: {
    normal: { fill: fills.normal, text: "#00634A", soft: "#DAF7EE" },
    elevated: { fill: fills.elevated, text: "#744A00", soft: "#FFF1CC" },
    high: { fill: fills.high, text: "#A31238", soft: "#FDE4EA" },
  },
  success: { text: "#00634A", soft: "#DAF7EE" },
  warning: { text: "#744A00", soft: "#FFF1CC" },
  danger: { text: "#A8182B", soft: "#FDE5E5" },
  systemBlue: "#0062CC",
  systemGreen: "#00634A",
  systemOrange: "#744A00",
  systemRed: "#A8182B",
  headerBackgroundColor: "#F3F6F6",
  headerTintColor: "#16191B",
};

export const darkColors: AppColors = {
  ...brand,
  isDark: true,
  label: "#F4F6F6",
  secondaryLabel: "#CDD3D5",
  tertiaryLabel: "#A9B1B4",
  systemBackground: "#1C1F21",
  secondarySystemBackground: "#0F1112",
  tertiarySystemBackground: "#2C3133",
  separator: "#373D40",
  controlBorder: "#7E878B",
  accent: "#64D2FF",
  onAccent: "#1C1C1E",
  accentSoft: "#14313E",
  coralStrong: "#F0625F",
  tealStrong: "#1FA296",
  coralSoft: "#46211F",
  tealSoft: "#103632",
  pressure: {
    normal: { fill: fills.normal, text: "#6BEAC4", soft: "#0E372C" },
    elevated: { fill: fills.elevated, text: "#FFDB8A", soft: "#3B2F10" },
    high: { fill: fills.high, text: "#FFA6B9", soft: "#451825" },
  },
  success: { text: "#6BEAC4", soft: "#0E372C" },
  warning: { text: "#FFDB8A", soft: "#3B2F10" },
  danger: { text: "#FFA9A6", soft: "#451A1B" },
  systemBlue: "#64D2FF",
  systemGreen: "#6BEAC4",
  systemOrange: "#FFDB8A",
  systemRed: "#FFA9A6",
  headerBackgroundColor: "#0F1112",
  headerTintColor: "#F4F6F6",
};

/**
 * O useColorScheme do react-native-web refaz a inscrição a cada desenho: quando
 * o pai se redesenha primeiro, os filhos perdem o aviso e ficam no tema antigo.
 */
function useWebColorScheme(): "dark" | "light" {
  return useSyncExternalStore(subscribeToScheme, readScheme, () => "light");
}
const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)");
const readScheme = () => (darkQuery().matches ? "dark" : "light");
function subscribeToScheme(notify: () => void) {
  const query = darkQuery();
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

const useScheme = Platform.OS === "web" ? useWebColorScheme : useColorScheme;

export function useAppColors(): AppColors {
  return useScheme() === "dark" ? darkColors : lightColors;
}
