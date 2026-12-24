import type { IconName } from "./ui/Icon";

/** As quatro abas, na ordem. Hoje é a primeira e a rota inicial. */
export const tabs = [
  { name: "(home)", label: "Hoje", icon: "home", sf: { default: "house", selected: "house.fill" }, md: "home" },
  { name: "(remedios)", label: "Remédios", icon: "pill", sf: { default: "pills", selected: "pills.fill" }, md: "medication" },
  { name: "(graficos)", label: "Histórico", icon: "chart", sf: { default: "chart.xyaxis.line", selected: "chart.xyaxis.line" }, md: "trending_up" },
  { name: "(profile)", label: "Ajustes", icon: "settings", sf: { default: "gearshape", selected: "gearshape.fill" }, md: "settings" },
] as const satisfies readonly { name: string; label: string; icon: IconName; sf: object; md: string }[];
