import React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing, useAppColors } from "@/theme";

const HEADER_HEIGHT = 56;

/** Rolagem com largura de leitura e campos sempre acima do teclado. */
export function Screen({ children }: { children: React.ReactNode }) {
  const colors = useAppColors();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={[styles.fill, { backgroundColor: colors.secondarySystemBackground }]}
      // No iOS, a própria rolagem se ajusta ao teclado.
      behavior={Platform.OS === "android" ? "padding" : undefined}
      keyboardVerticalOffset={insets.top + HEADER_HEIGHT}
    >
      <ScrollView
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.column}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl * 2 },
  column: { width: "100%", maxWidth: 640, alignSelf: "center", gap: spacing.xxl },
});
