import React, { useEffect, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DisplayText } from "@/components/home/display-text";
import { useRail } from "@/components/use-layout";
import { spacing, useAppColors } from "@/theme";

const HEADER_HEIGHT = 56;

interface ScreenProps {
  children: React.ReactNode;
  /** Só na tela inicial de uma aba, que não tem cabeçalho: o título rola junto e fica alinhado ao conteúdo. */
  title?: string;
  /** Sem cabeçalho nem título, como o painel ao lado de uma lista. */
  bare?: boolean;
  /** Fica sempre à vista, embaixo e acima do teclado. */
  footer?: React.ReactNode;
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return open;
}

/** Rolagem com largura de leitura e campos sempre acima do teclado. */
export function Screen({ children, title, bare = false, footer }: ScreenProps) {
  const headerless = bare || !!title;
  const colors = useAppColors();
  const insets = useSafeAreaInsets();
  // Com o menu ao lado, nada separa o rodapé da barra do sistema. E, com o tablet deitado, o teclado
  // deixa pouca altura: o rodapé rola junto para não cobrir o campo.
  const rail = useRail();
  const typing = useKeyboardOpen();
  const inline = rail && typing;
  return (
    <KeyboardAvoidingView
      style={[styles.fill, { backgroundColor: bare ? undefined : colors.secondarySystemBackground }]}
      // No iOS, a própria rolagem se ajusta ao teclado.
      behavior={Platform.OS === "android" ? "padding" : undefined}
      keyboardVerticalOffset={headerless ? 0 : insets.top + HEADER_HEIGHT}
    >
      <ScrollView
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, headerless && { paddingTop: insets.top + spacing.lg }]}
      >
        <View style={styles.column}>
          {title && <DisplayText name="largeTitle" accessibilityRole="header">{title}</DisplayText>}
          {children}
          {inline && footer}
        </View>
      </ScrollView>
      {footer && !inline && <View style={[styles.footer, rail && { paddingBottom: insets.bottom + spacing.md }]}><View style={styles.column}>{footer}</View></View>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl * 2 },
  footer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  column: { width: "100%", maxWidth: 640, alignSelf: "center", gap: spacing.xxl },
});
