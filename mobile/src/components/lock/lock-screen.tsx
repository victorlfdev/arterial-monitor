import React, { useCallback, useEffect, useState } from "react";
import { AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Call192Button } from "@/components/home/emergency";
import { GradientButton } from "@/components/ui/gradient-button";
import { Icon } from "@/components/ui/Icon";
import { releaseAppLock, unlockApp, type UnlockResult } from "@/services/app-lock";
import { radius, spacing, useAppColors, useType } from "@/theme";

export function LockScreen() {
  const colors = useAppColors();
  const type = useType();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UnlockResult | null>(null);

  const unlock = useCallback(async () => {
    setBusy(true);
    setResult(await unlockApp());
    setBusy(false);
  }, []);

  // Pede uma vez, sem toque. Se a pessoa cancelar, só o botão pede de novo.
  useEffect(() => {
    let asked = false;
    const askOnce = () => {
      if (asked) return;
      asked = true;
      void unlock();
    };
    if (AppState.currentState !== "background") askOnce();
    const subscription = AppState.addEventListener("change", status => { if (status === "active") askOnce(); });
    return () => subscription.remove();
  }, [unlock]);

  const impossible = result?.status === "impossible";
  const message = result?.status === "refused" ? result.message : null;
  return (
    <ScrollView
      style={{ backgroundColor: colors.secondarySystemBackground }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xxl }]}
    >
      <View style={styles.column}>
        <View style={styles.center}>
          <View style={[styles.disc, { backgroundColor: colors.teal }]}>
            <Icon name="lock" size={34} color={colors.onGradient} />
          </View>
          <Text accessibilityRole="header" style={[type.title, styles.text, { color: colors.label }]}>
            {impossible ? "O bloqueio do app foi desligado" : "PressãoViva bloqueado"}
          </Text>
          <Text style={[type.body, styles.text, { color: colors.secondaryLabel }]}>
            {impossible
              ? "Este aparelho não tem mais bloqueio de tela, e sem ele não há como pedir a digital, o rosto ou a senha. Se você criar um de novo, pode ligar o bloqueio do app em Ajustes, Mais opções, Privacidade."
              : "Use a digital, o rosto ou a senha deste aparelho para ver suas medições."}
          </Text>
          {message && (
            <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, styles.text, { color: colors.danger.text }]}>{message}</Text>
          )}
        </View>
        {impossible
          ? <GradientButton title="Abrir o PressãoViva" onPress={() => { void releaseAppLock(); }} />
          : <GradientButton title="Desbloquear" loading={busy} onPress={() => { void unlock(); }} />}
        <View style={styles.help}>
          <Text style={[type.callout, styles.text, { color: colors.secondaryLabel }]}>Em uma emergência, não é preciso desbloquear:</Text>
          <Call192Button variant="secondary" />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  column: { width: "100%", maxWidth: 480, gap: spacing.xxl },
  center: { alignItems: "center", gap: spacing.md },
  disc: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  text: { textAlign: "center" },
  help: { gap: spacing.sm },
});
