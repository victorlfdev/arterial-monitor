import { useEffect, useMemo } from "react";
import { StatusBar } from "react-native";
import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { NavigationBar } from "expo-navigation-bar";
import { AccountOverlay } from "@/components/account-overlay";
import { AppTabs } from "@/components/app-tabs";
import { SnackbarProvider } from "@/components/ui/snackbar";
import { configureNotifications } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { useAppColors } from "@/theme";

// Sem isto, "/" abre a primeira aba em ordem alfabética (Conquistas).
export const unstable_settings = { initialRouteName: "(home)" };

/** Nada aqui pode impedir o app de abrir: falhas viram registro, e a tela segue. */
async function start(name: string, task: () => unknown) {
  try {
    await task();
  } catch (error) {
    console.warn(`Falha ao iniciar ${name}:`, error);
  }
}

export default function RootLayout() {
  const colors = useAppColors();

  useEffect(() => {
    start("os dados", () => useAppStore.getState().init());
    // Só prepara os canais. A permissão é pedida quando a pessoa ativa um lembrete.
    start("as notificações", () => configureNotifications());
  }, []);

  const theme = useMemo(() => {
    const base = colors.isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.secondarySystemBackground,
        card: colors.systemBackground,
        text: colors.label,
        border: colors.separator,
        notification: colors.coralStrong,
      },
    };
  }, [colors]);

  return (
    <ThemeProvider value={theme}>
      <StatusBar barStyle={colors.isDark ? "light-content" : "dark-content"} />
      <NavigationBar style="auto" />
      <AppTabs />
      <SnackbarProvider />
      <AccountOverlay />
    </ThemeProvider>
  );
}
