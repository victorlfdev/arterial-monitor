import React from "react";
import { ActivityIndicator, ScrollView, ScrollViewProps, StyleSheet, Text, View } from "react-native";
import { ErrorState } from "@/components/ui/error-state";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { useDataReady } from "./use-clock";

/** Rolagem com o conteúdo numa coluna confortável, inclusive no tablet. */
export function Page({ children, contentContainerStyle, wide = false, ...rest }: ScrollViewProps & { /** Para duas colunas */ wide?: boolean }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.scroll, contentContainerStyle]}
      {...rest}
    >
      <View style={[styles.column, wide && styles.wide]}>{children}</View>
    </ScrollView>
  );
}

/** Enquanto o banco deste aparelho não abre: espera ou erro. Depois, o conteúdo. */
export function WhenReady({ children }: { children: () => React.ReactNode }) {
  const ready = useDataReady();
  const loadError = useAppStore(state => state.loadError);
  // Trocar de conta refaz o conteúdo: um rascunho não passa de uma pessoa para outra.
  const owner = useAppStore(state => state.dataOwner);
  const colors = useAppColors();
  const type = useType();
  if (ready) return <React.Fragment key={owner}>{children()}</React.Fragment>;
  if (loadError) return <Page><LoadError message={loadError} /></Page>;
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={[type.body, { color: colors.secondaryLabel }]}>Abrindo suas medições…</Text>
    </View>
  );
}

export function LoadError({ message }: { message: string }) {
  return <ErrorState message={message} onRetry={() => { void useAppStore.getState().fetchReadings(); }} />;
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  column: { width: "100%", maxWidth: 640, gap: spacing.xxl },
  wide: { maxWidth: 1200 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.lg },
});
