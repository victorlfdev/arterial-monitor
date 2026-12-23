import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import {
  connectHealth, disconnectHealth, healthAvailability, importReadings, isHealthConnected, type HealthAvailability,
} from "@/services/health";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage, plural } from "./format";

const APP = Platform.OS === "ios" ? "Apple Saúde" : "Health Connect";
const STORE_URL = "market://details?id=com.google.android.apps.healthdata";

export function HealthSection() {
  const colors = useAppColors();
  const type = useType();
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const [status, setStatus] = useState<{ availability: HealthAvailability; connected: boolean } | null>(null);
  const [busy, setBusy] = useState<"connect" | "import" | "disconnect" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const call = ++latest.current;
    const [availability, connected] = await Promise.all([healthAvailability(), isHealthConnected()]);
    if (call === latest.current) setStatus({ availability, connected });
  }, []);
  // A permissão pode mudar fora do app.
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", next => { if (next === "active") void refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  const run = async (what: NonNullable<typeof busy>, task: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(what);
    setNotice(null);
    try {
      setNotice(await task());
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, `Não foi possível usar o ${APP}.`) });
    } finally {
      await refresh();
      setBusy(null);
    }
  };

  const connect = () => run("connect", async () => (await connectHealth())
    ? null
    : `O acesso não foi permitido. Toque em Conectar de novo ou libere a pressão arterial para o PressãoViva dentro do ${APP}.`);

  const bring = () => run("import", async () => {
    const count = await importReadings();
    if (!count) return "Nenhuma medição nova para importar. Se esperava alguma, confira se a leitura da pressão arterial está permitida.";
    // Relê a lista e envia as novas ao servidor.
    void fetchReadings();
    return `${plural(count, "medição importada", "medições importadas")}.`;
  });

  const disconnect = () => run("disconnect", async () => {
    const sure = await confirm({
      title: `Desconectar do ${APP}?`,
      message: "As próximas medições não serão mais gravadas lá. O que já foi gravado ou importado continua onde está.",
      confirmLabel: "Desconectar",
    });
    if (sure) await disconnectHealth();
    return null;
  });

  const text = (message: string) => <Text style={[type.callout, { color: colors.secondaryLabel }]}>{message}</Text>;

  let content: React.ReactNode;
  if (!status) {
    content = text("Verificando…");
  } else if (status.availability === "unavailable") {
    content = text(Platform.OS === "web"
      ? "A ligação com o Apple Saúde ou o Health Connect funciona no aplicativo instalado no celular."
      : `O ${APP} não está disponível neste aparelho. Suas medições continuam funcionando normalmente aqui.`);
  } else if (status.availability === "needs-update") {
    content = (
      <>
        {text(`O ${APP} precisa ser instalado ou atualizado antes de conectar.`)}
        <Button
          title={`Atualizar o ${APP}`}
          icon="download"
          variant="secondary"
          onPress={() => Linking.openURL(STORE_URL).catch(() => showToast({
            type: "error", message: `Não foi possível abrir a loja. Procure por ${APP} na Play Store.`,
          }))}
        />
      </>
    );
  } else if (!status.connected) {
    content = (
      <>
        {text(`Ao conectar, as medições que você salvar também são gravadas no ${APP}, e você pode trazer as que já estão lá.`)}
        <Button title={`Conectar ao ${APP}`} icon="heart" variant="secondary" loading={busy === "connect"} onPress={connect} />
      </>
    );
  } else {
    content = (
      <>
        <View style={styles.connected}>
          <Icon name="check-circle" size={24} color={colors.success.text} />
          <Text style={[type.body, styles.grow, { color: colors.label }]}>Conectado ao {APP}</Text>
        </View>
        {text("As medições que você salvar também são gravadas lá.")}
        <Button title="Importar medições" icon="download" variant="secondary" loading={busy === "import"} onPress={bring} />
        <Button title="Desconectar" variant="ghost" loading={busy === "disconnect"} onPress={disconnect} />
      </>
    );
  }

  return (
    <Section title="App de saúde">
      {content}
      <View accessibilityLiveRegion="polite">
        {notice && <Text style={[type.callout, { color: colors.label }]}>{notice}</Text>}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  connected: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grow: { flex: 1 },
});
