import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StatusBar, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { NavigationBar } from "expo-navigation-bar";
import * as SplashScreen from "expo-splash-screen";
import { AccountOverlay } from "@/components/account-overlay";
import { AppTabs } from "@/components/app-tabs";
import { LockGate } from "@/components/lock/lock-gate";
import { Onboarding } from "@/components/onboarding/onboarding";
import { clearProgress, readProgress, type Progress } from "@/components/onboarding/progress";
import { SnackbarProvider } from "@/components/ui/snackbar";
import { loadAppLock, useAppLock, watchAppLock } from "@/services/app-lock";
import { configureNotifications } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { useAppColors } from "@/theme";

// Sem isto, "/" abre a primeira aba em ordem alfabética (Conquistas).
export const unstable_settings = { initialRouteName: "(home)" };

/** Se algo demorar a abrir, a pessoa vê um sinal de espera em vez da abertura parada. */
const SPLASH_LIMIT_MS = 3000;

/** Nada aqui pode impedir o app de abrir: falhas viram registro, e a tela segue. */
async function start(name: string, task: () => unknown) {
  try {
    await task();
  } catch (error) {
    console.warn(`Falha ao iniciar ${name}:`, error);
  }
}

// Até saber se há bloqueio ou primeira abertura, nem o Início pode piscar.
void start("a abertura", () => SplashScreen.preventAutoHideAsync());
const hideSplash = () => { void start("a abertura", () => SplashScreen.hideAsync()); };

export default function RootLayout() {
  const colors = useAppColors();
  const lockKnown = useAppLock(state => state.enabled !== null);
  const locked = useAppLock(state => state.locked);

  useEffect(() => {
    start("os dados", () => useAppStore.getState().init());
    // Só prepara os canais. A permissão é pedida quando a pessoa ativa um lembrete.
    start("as notificações", () => configureNotifications());
    start("o bloqueio", loadAppLock);
    const timer = setTimeout(hideSplash, SPLASH_LIMIT_MS);
    const unwatch = watchAppLock();
    return () => { clearTimeout(timer); unwatch(); };
  }, []);

  useEffect(() => { if (locked) hideSplash(); }, [locked]);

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
      {lockKnown ? (
        <LockGate>
          <Main />
          <SnackbarProvider />
          <AccountOverlay />
        </LockGate>
      ) : <Waiting />}
    </ThemeProvider>
  );
}

/**
 * A primeira abertura ou o app. As abas só são montadas depois dela: nada fica por trás, e um link que
 * abriu o app espera a vez.
 */
function Main() {
  const router = useRouter();
  const onboarded = useAppStore(state => state.onboarded);
  const failed = useAppStore(state => state.loadError !== null);
  /** undefined = ainda não lido; null = não há primeira abertura pela metade */
  const [progress, setProgress] = useState<Progress | null | undefined>(undefined);
  /** Para onde ir depois da primeira abertura, quando as abas existirem. */
  const next = useRef<{ href: Href | null } | null>(null);

  useEffect(() => { void readProgress().then(setProgress); }, []);

  // Se o banco não abriu, o app mostra o erro com "Tentar de novo".
  const ready = progress !== undefined && (onboarded !== null || failed);
  // Quem parou no meio já tem nome ou conta, e o store o dá como veterano: o passo guardado diz que não acabou.
  const onboarding = ready && onboarded !== null && (!onboarded || !!progress);
  const showApp = ready && !onboarding;

  useEffect(() => { if (ready) hideSplash(); }, [ready]);
  useEffect(() => {
    if (!showApp || !next.current) return;
    const { href } = next.current;
    next.current = null;
    if (href) router.navigate(href);
    // Um link antigo não vale mais do que o botão em que a pessoa tocou.
    else router.dismissTo("/");
  }, [router, showApp]);

  if (!ready) return <Waiting />;
  if (!onboarding) return <AppTabs />;
  return (
    <Onboarding
      initial={progress ?? null}
      onFinish={href => {
        next.current = { href };
        void clearProgress();
        setProgress(null);
        void useAppStore.getState().finishOnboarding();
      }}
    />
  );
}

function Waiting() {
  const colors = useAppColors();
  return (
    <View style={[styles.waiting, { backgroundColor: colors.secondarySystemBackground }]}>
      <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Abrindo o PressãoViva" />
    </View>
  );
}

const styles = StyleSheet.create({ waiting: { flex: 1, alignItems: "center", justifyContent: "center" } });
