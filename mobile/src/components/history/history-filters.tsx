import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { radius, spacing, useAppColors, useType } from "@/theme";
import { ChipGroup } from "./chip-group";
import { activeFilters, plural, type Filters } from "./history-data";

const tones = [
  { value: "all", label: "Todas" },
  { value: "normal", label: "Normal" },
  { value: "elevated", label: "Pré-hipertensão" },
  { value: "high", label: "Alta" },
] as const;
const medications = [
  { value: "all", label: "Tanto faz" },
  { value: "with", label: "Com remédio" },
  { value: "without", label: "Sem remédio" },
] as const;
const orders = [
  { value: "date", label: "Mais recentes" },
  { value: "pressure", label: "Maior pressão" },
] as const;

interface HistoryFiltersProps {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onClear: () => void;
}

export function HistoryFilters({ filters, onChange, onClear }: HistoryFiltersProps) {
  const colors = useAppColors();
  const type = useType();
  const [open, setOpen] = useState(false);
  const active = activeFilters(filters);
  const status = active ? plural(active, "filtro ativo", "filtros ativos") : "Nenhum filtro ativo";

  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`Filtrar e ordenar. ${status}`}
        aria-expanded={open}
        style={({ pressed }) => [styles.toggle, { backgroundColor: colors.tertiarySystemBackground }, pressed && styles.pressed]}
      >
        <View style={styles.text}>
          <Text style={[type.subhead, { color: colors.label }]}>Filtrar e ordenar</Text>
          {active > 0 && <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{status}</Text>}
        </View>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={26} color={colors.secondaryLabel} />
      </Pressable>
      {open && (
        <View style={styles.panel}>
          <ChipGroup label="Faixa da pressão" options={tones} value={filters.tone} onChange={tone => onChange({ ...filters, tone })} />
          <ChipGroup label="Remédio" options={medications} value={filters.medication} onChange={medication => onChange({ ...filters, medication })} />
          <ChipGroup label="Ordem" options={orders} value={filters.order} onChange={order => onChange({ ...filters, order })} />
        </View>
      )}
      {active > 0 && <Button title="Limpar filtros" icon="close" variant="ghost" onPress={onClear} style={styles.clear} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  toggle: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.md },
  text: { flex: 1 },
  pressed: { opacity: 0.75 },
  panel: { gap: spacing.xl, paddingVertical: spacing.md },
  clear: { alignSelf: "flex-start", marginLeft: -spacing.md },
});
