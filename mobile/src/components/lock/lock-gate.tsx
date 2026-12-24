import React from "react";
import { BackHandler, Modal, StyleSheet, View } from "react-native";
import { useAppLock } from "@/services/app-lock";
import { useAppColors } from "@/theme";
import { LockScreen } from "./lock-screen";

/**
 * Só mostra `children` com o app desbloqueado. Na abertura, eles nem são montados. Na volta, continuam
 * montados, para não perder uma medição pela metade, mas invisíveis e fora do leitor de tela.
 */
export function LockGate({ children }: { children: React.ReactNode }) {
  const colors = useAppColors();
  const { locked, covered, opened } = useAppLock();
  const hidden = locked || covered;
  if (!opened) return locked ? <LockScreen /> : null;
  return (
    <View style={[styles.fill, { backgroundColor: colors.secondarySystemBackground }]}>
      {/* A opacidade muda no mesmo quadro; a janela por cima pode chegar um quadro depois. */}
      <View
        testID="app-content"
        style={[styles.fill, hidden && styles.hidden]}
        accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"} aria-hidden={hidden}
      >
        {children}
      </View>
      {/* Janela própria: cobre também caixas de diálogo que já estivessem abertas. */}
      {locked && (
        <Modal visible animationType="none" onRequestClose={() => BackHandler.exitApp()}>
          <LockScreen />
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 }, hidden: { opacity: 0, pointerEvents: "none" } });
