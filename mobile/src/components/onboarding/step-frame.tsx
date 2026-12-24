import React, { useEffect } from "react";
import { AccessibilityInfo, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { spacing, useAppColors, useType } from "@/theme";

interface StepFrameProps {
  title: string;
  intro?: string;
  /** null nas boas-vindas, que não têm número nem volta. */
  position: { number: number; total: number } | null;
  onBack: () => void;
  /** Botões, no fim da rolagem: com a letra ampliada, um rodapé fixo tomaria a tela. */
  actions: React.ReactNode;
  children: React.ReactNode;
}

export function StepFrame({ title, intro, position, onBack, actions, children }: StepFrameProps) {
  const colors = useAppColors();
  const type = useType();
  const insets = useSafeAreaInsets();
  const label = position && `Passo ${position.number} de ${position.total}`;

  // Trocar de passo não troca de tela para o sistema: o leitor precisa ser avisado.
  useEffect(() => {
    if (label) AccessibilityInfo.announceForAccessibility(`${label}. ${title}`);
  }, [label, title]);

  return (
    <KeyboardAvoidingView
      style={[styles.fill, { backgroundColor: colors.secondarySystemBackground }]}
      behavior={Platform.OS === "android" ? "padding" : undefined}
    >
      <ScrollView
        style={styles.fill}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xxl }]}
      >
        <View style={styles.column}>
          {position && label && (
            <View style={styles.top}>
              <Pressable
                onPress={onBack} accessibilityRole="button" accessibilityLabel="Voltar ao passo anterior"
                style={({ pressed }) => [styles.back, pressed && styles.pressed]}
              >
                <Icon name="back" size={26} color={colors.accent} />
                <Text style={[type.headline, { color: colors.accent }]}>Voltar</Text>
              </Pressable>
              <ProgressBar progress={position.number / position.total} label={label} />
            </View>
          )}
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>{title}</Text>
            {intro && <Text style={[type.body, { color: colors.secondaryLabel }]}>{intro}</Text>}
          </View>
          {children}
          <View style={styles.actions}>{actions}</View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, alignItems: "center", paddingHorizontal: spacing.lg },
  column: { flexGrow: 1, width: "100%", maxWidth: 640, gap: spacing.xxl },
  top: { gap: spacing.sm },
  back: { minHeight: 48, minWidth: 48, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingRight: spacing.md },
  pressed: { opacity: 0.6 },
  heading: { gap: spacing.sm },
  actions: { marginTop: "auto", gap: spacing.md },
});
