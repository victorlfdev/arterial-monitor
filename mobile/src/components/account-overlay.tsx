import React from "react";
import { ActivityIndicator, Modal, StyleSheet, Text, View } from "react-native";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";

/** Cobre o app durante a troca de conta: o que fosse digitado agora poderia se perder. */
export function AccountOverlay() {
  const work = useAppStore(state => state.accountWork);
  const colors = useAppColors();
  const type = useType();
  if (!work) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={() => {}}>
      <View accessibilityLiveRegion="polite" style={[styles.screen, { backgroundColor: colors.secondarySystemBackground }]}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={[type.body, styles.text, { color: colors.label }]}>{{ entering: "Entrando na sua conta…", leaving: "Saindo da conta…", deleting: "Excluindo a conta…" }[work]}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.lg },
  text: { textAlign: "center" },
});
