import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { endDevice, listDevices } from "@/services/devices";
import { spacing, useAppColors, useType } from "@/theme";
import type { DeviceSession } from "@/types";
import { errorMessage, formatWhen } from "./format";
import { useServerData } from "./use-server-data";

const nameOf = (device: DeviceSession) => device.deviceName?.trim() || "Aparelho sem nome";

/** Onde a conta está aberta. */
export function DevicesSection() {
  const colors = useAppColors();
  const type = useType();
  const { data: devices, error, refresh } = useServerData(listDevices);
  const [ending, setEnding] = useState<string | null>(null);

  const end = async (device: DeviceSession) => {
    if (ending) return;
    const sure = await confirm({
      title: `Encerrar em ${nameOf(device)}?`,
      message: "Aquele aparelho deixa de enviar e receber dados desta conta até alguém entrar de novo. O que já está guardado nele não é apagado.",
      confirmLabel: "Encerrar",
      destructive: true,
    });
    if (!sure) return;
    setEnding(device.id);
    try {
      await endDevice(device.id);
      showToast({ message: "Sessão encerrada." });
    } catch (reason) {
      showToast({ type: "error", message: errorMessage(reason, "Não foi possível encerrar a sessão. Tente de novo.") });
    } finally {
      await refresh(); // Mesmo com erro: ela pode já ter sido encerrada em outro lugar.
      setEnding(null);
    }
  };

  return (
    <View style={styles.block}>
      <Text style={[type.callout, { color: colors.secondaryLabel }]}>
        Sua conta está aberta nestes aparelhos. Se não reconhecer algum, ou se perdeu o celular, encerre a sessão dele.
      </Text>
      {error && <ErrorState message={error} onRetry={() => { void refresh(); }} />}
      {!devices && !error && <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando aparelhos" />}
      {devices?.map(device => {
        const used = formatWhen(device.lastUsedAt);
        const entered = formatWhen(device.createdAt);
        return (
          <Card key={device.id} style={styles.card}>
            <View accessible style={styles.text}>
              <Text style={[type.headline, { color: colors.label }]}>{nameOf(device)}</Text>
              {device.current && <Text style={[type.subhead, { color: colors.success.text }]}>✓ Este aparelho</Text>}
              {!device.current && used && <Text style={[type.callout, { color: colors.secondaryLabel }]}>Usado por último {used}.</Text>}
              {entered && <Text style={[type.callout, { color: colors.secondaryLabel }]}>Entrou na conta {entered}.</Text>}
            </View>
            {!device.current && (
              <Button
                title="Encerrar sessão" accessibilityLabel={`Encerrar sessão em ${nameOf(device)}`} variant="danger"
                loading={ending === device.id} disabled={ending !== null && ending !== device.id} onPress={() => { void end(device); }}
              />
            )}
          </Card>
        );
      })}
      {devices && <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Para sair neste aparelho, volte à tela da conta e toque em Sair.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.lg },
  card: { gap: spacing.md },
  text: { gap: 2 },
});
