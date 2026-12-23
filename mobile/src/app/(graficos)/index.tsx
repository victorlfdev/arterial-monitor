import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  StyleSheet,
  View,
  ScrollView,
  Text,
  Alert,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import useAppStore from "@/store/useAppStore";
import { isHighReading } from "@/lib/bpClassification";
import { summarizeReadings } from "@/lib/readingStats";
import { ReadingCard } from "@/components/ui/reading-card";
import { StatsPanel } from "@/components/ui/stats-panel";
import { Chip } from "@/components/ui/chip";
import { useAppColors, spacing, radius } from "@/theme";
import { useFontScale, scaleFont } from "@/theme/fontScale";
import { showToast } from "@/components/ui/snackbar";

export default function HistoryScreen() {
  const colors = useAppColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const fontScale = useFontScale();
  const { readings, deleteReading, fetchReadings } = useAppStore();

  const styles = useMemo(() => createStyles(colors, fontScale), [colors, fontScale]);

  const [filter, setFilter] = useState("all");
  const [medicationFilter, setMedicationFilter] = useState("all");
  const [armFilter, setArmFilter] = useState("all");
  const [sortBy, setSortBy] = useState("date_desc");
  const stats = useMemo(() => readings.length ? summarizeReadings(readings) : null, [readings]);
  const [showStats, setShowStats] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const uniqueMeds: string[] = [
    ...new Set((readings as { medication_name: string | null }[]).map((r) => r.medication_name).filter((v) => v) as unknown as string[]),
  ];
  const uniqueArms: string[] = [
    ...new Set((readings as { arm: string | null }[]).map((r) => r.arm).filter((v) => v) as unknown as string[]),
  ];

  useEffect(() => {
    fetchReadings();
  }, [fetchReadings]);

  const filtered = (readings as { medication_used: number; systolic: number; diastolic: number; medication_name: string | null; arm: string | null; created_at: string; id: number }[])
    .filter((r) => {
      if (filter === "medicated") return r.medication_used === 1;
      if (filter === "high") return isHighReading(r.systolic, r.diastolic);
      if (filter === "normal") return r.systolic < 120 && r.diastolic < 80;
      return true;
    })
    .filter((r) => medicationFilter === "all" || r.medication_name === medicationFilter)
    .filter((r) => armFilter === "all" || r.arm === armFilter)
    .sort((a, b) => {
      if (sortBy === "date_desc")
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (sortBy === "date_asc")
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      if (sortBy === "sys_desc") return b.systolic - a.systolic;
      if (sortBy === "sys_asc") return a.systolic - b.systolic;
      if (sortBy === "dia_desc") return b.diastolic - a.diastolic;
      if (sortBy === "dia_asc") return a.diastolic - b.diastolic;
      return 0;
    });

  const formatDateShort = (d: string) => {
    try {
      return formatDistanceToNow(new Date(d), { locale: ptBR, addSuffix: true });
    } catch {
      return "";
    }
  };

  const handleDelete = useCallback(
    (id: number) => {
      Alert.alert(
        "Excluir Medição",
        "Tem certeza que deseja excluir esta medição? Esta ação não pode ser desfeita.",
        [
          { text: "Cancelar" },
          {
            text: "Excluir",
            style: "destructive",
            onPress: async () => {
              try {
                await deleteReading(id);
                showToast({ message: "Medição excluída com sucesso" });
                void fetchReadings();
              } catch (err) {
                console.error("Error deleting reading:", err);
                showToast({ message: "Erro ao excluir medição", type: "error" });
              }
            },
          },
        ]
      );
    },
    [deleteReading, fetchReadings]
  );

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}
        contentInsetAdjustmentBehavior="automatic"
      >
        {/* Stats */}
        {stats && (
          <StatsPanel stats={stats} collapsed={!showStats} onToggle={() => setShowStats(!showStats)} />
        )}

        {/* Filter Sheet */}
        <View style={styles.filterSection}>
          <TouchableOpacity
            style={[styles.filterHeader, { backgroundColor: colors.tertiarySystemBackground }]}
            onPress={() => setShowFilters(!showFilters)}
            accessibilityRole="button"
            accessibilityLabel={showFilters ? "Fechar filtros" : "Abrir filtros"}
          >
            <Text style={[styles.filterHeaderTitle, { color: colors.secondaryLabel }]}>
              Filtros e ordenação
            </Text>
            <Text style={[styles.filterChevron, { transform: [{ rotate: showFilters ? "180deg" : "0deg" }] }]}>
              ▾
            </Text>
          </TouchableOpacity>

          {showFilters && (
            <View style={[styles.filterPanel, { backgroundColor: colors.tertiarySystemBackground }]}>
              <View style={styles.filterPanelSection}>
                <Text style={[styles.filterPanelLabel, { color: colors.tertiaryLabel }]}>Classificação</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                  {[
                    { key: "all", label: "Todas" },
                    { key: "medicated", label: "Medicada" },
                    { key: "high", label: "Alta" },
                    { key: "normal", label: "Normal" },
                  ].map((f) => (
                    <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
                  ))}
                </ScrollView>
              </View>

              {uniqueMeds.length > 0 && (
                <View style={styles.filterPanelSection}>
                  <Text style={[styles.filterPanelLabel, { color: colors.tertiaryLabel }]}>Medicamento</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                    <Chip label="Todos remédios" active={medicationFilter === "all"} onPress={() => setMedicationFilter("all")} />
                    {uniqueMeds.map((m) => (
                      <Chip key={m} label={m} active={medicationFilter === m} onPress={() => setMedicationFilter(m)} />
                    ))}
                  </ScrollView>
                </View>
              )}

              {uniqueArms.length > 0 && (
                <View style={styles.filterPanelSection}>
                  <Text style={[styles.filterPanelLabel, { color: colors.tertiaryLabel }]}>Braço</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                    <Chip label="Todos braços" active={armFilter === "all"} onPress={() => setArmFilter("all")} />
                    {uniqueArms.map((a) => (
                      <Chip
                        key={a}
                        label={a === "left" ? "Esquerdo" : a === "right" ? "Direito" : String(a)}
                        active={armFilter === a}
                        onPress={() => setArmFilter(a as string)}
                      />
                    ))}
                  </ScrollView>
                </View>
              )}

              <View style={[styles.filterPanelSection, { paddingBottom: 0 }]}>
                <Text style={[styles.filterPanelLabel, { color: colors.tertiaryLabel }]}>Ordenação</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                  {[
                    { key: "date_desc", label: "Mais recentes" },
                    { key: "date_asc", label: "Mais antigas" },
                    { key: "sys_desc", label: "Maior sistólica" },
                    { key: "sys_asc", label: "Menor sistólica" },
                    { key: "dia_desc", label: "Maior diastólica" },
                    { key: "dia_asc", label: "Menor diastólica" },
                  ].map((o) => (
                    <Chip key={o.key} label={o.label} active={sortBy === o.key} onPress={() => setSortBy(o.key)} />
                  ))}
                </ScrollView>
              </View>
            </View>
          )}
        </View>

        {/* History List */}
        <View style={styles.historySection}>
          <Text style={styles.sectionHeader}>{filtered.length} medições</Text>
          {filtered.length > 0 ? (
            (filtered as { id: number; systolic: number; diastolic: number; heart_rate: number | null; created_at: string; medication_name: string | null; symptoms: string | null; arm: string | null; server_id: number | null; medication_used: number }[]).map((r) => (
              <ReadingCard
                key={r.id}
                systolic={r.systolic}
                diastolic={r.diastolic}
                heartRate={r.heart_rate || undefined}
                timestamp={formatDateShort(r.created_at)}
                medicationName={r.medication_name || undefined}
                symptoms={r.symptoms || undefined}
                arm={r.arm || undefined}
                onPress={() =>
                  router.push({
                    pathname: "/(home)/new-reading",
                    params: { editingId: r.id, ...r },
                  })
                }
                showActions
                onEdit={() =>
                  router.push({
                    pathname: "/(home)/new-reading",
                    params: { editingId: r.id, ...r },
                  })
                }
                onDelete={() => handleDelete(r.id)}
              />
            ))
          ) : (
            <Text style={styles.emptyText}>Nenhuma medição encontrada</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (c: ReturnType<typeof useAppColors>, fontScale: number) => {
  const fs = (base: number) => scaleFont(base, fontScale);
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.secondarySystemBackground,
    },
    scrollView: {
      flex: 1,
    },
    content: {},
    filterSection: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    filterHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      minHeight: 44,
    },
    filterHeaderTitle: {
      fontSize: fs(15),
      fontWeight: "600" as const,
      color: c.secondaryLabel,
    },
    filterChevron: {
      fontSize: fs(14),
      color: c.secondaryLabel,
    },
    filterPanel: {
      marginTop: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
    },
    filterPanelSection: {
      marginBottom: spacing.md,
    },
    filterPanelLabel: {
      fontSize: fs(13),
      fontWeight: "600" as const,
      color: c.tertiaryLabel,
      marginBottom: spacing.sm,
    },
    filterScroll: {
      paddingRight: spacing.lg,
      gap: spacing.sm,
    },
    historySection: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
    },
    sectionHeader: {
      fontSize: fs(17),
      fontWeight: "600" as const,
      color: c.label,
      marginBottom: spacing.md,
    },
    emptyText: {
      fontSize: fs(15),
      color: c.tertiaryLabel,
      textAlign: "center",
      paddingVertical: spacing.xxl,
    },
  });
};
