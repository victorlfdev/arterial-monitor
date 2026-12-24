import React, { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import {
  askPermission, isAlarmSupported, openExactAlarmSettings, openFullScreenSettings, requestBatteryExemption, testAlarm,
} from "@/services/notifications";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage } from "./format";
import { canNotify, useReminderState } from "./use-reminder-state";

interface Step {
  id: string;
  title: string;
  message: string;
  button: string;
  /** Recomendação: os avisos tocam sem isto. */
  optional?: boolean;
  resolve: () => Promise<void>;
}

/** Confere o que falta liberar no aparelho para os avisos tocarem e deixa testar. `brief`: sem o que é só recomendado. */
export function AlarmCheck({ brief = false }: { brief?: boolean }) {
  const colors = useAppColors();
  const type = useType();
  const { state, refresh } = useReminderState();
  const [busy, setBusy] = useState<string | null>(null);
  const alarm = isAlarmSupported();

  if (!canNotify) {
    return (
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        No navegador não há avisos. Eles funcionam no aplicativo instalado no celular.
      </Text>
    );
  }

  const steps: Step[] = [];
  if (state && !state.permission) {
    steps.push({
      id: "permission", title: "Permitir notificações", button: "Permitir notificações",
      message: "Sem isso, nenhum aviso aparece neste aparelho.",
      // Depois de recusado, o sistema não pergunta mais: só os ajustes do aparelho resolvem.
      resolve: async () => { if (await askPermission() === "blocked") await Linking.openSettings(); },
    });
  }
  if (alarm && state && !state.fullScreen) {
    steps.push({
      id: "fullScreen", title: "Mostrar o alarme em tela cheia", button: "Permitir tela cheia",
      message: "Sem isso, o alarme aparece só como notificação quando a tela está bloqueada.",
      resolve: openFullScreenSettings,
    });
  }
  if (alarm && state && !state.exact) {
    steps.push({
      id: "exact", title: "Tocar na hora certa", button: "Permitir alarmes",
      message: "Permita alarmes e lembretes. Sem isso, os avisos podem atrasar.",
      resolve: openExactAlarmSettings,
    });
  }
  const ready = !!state && steps.length === 0;
  if (!brief && alarm && state && !state.batteryFree) {
    steps.push({
      id: "battery", title: "Recomendado: bateria sem restrição", button: "Liberar bateria", optional: true,
      message: "Alguns celulares fecham os aplicativos para economizar bateria, e isso pode atrasar um aviso.",
      resolve: requestBatteryExemption,
    });
  }

  const run = async (id: string, task: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(id);
    try {
      await task();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, fallback) });
    } finally {
      await refresh();
      setBusy(null);
    }
  };

  return (
    <View style={brief ? styles.brief : styles.list}>
      {ready && (
        <View style={styles.line} accessible accessibilityLiveRegion="polite">
          <Icon name="check-circle" size={24} color={colors.success.text} />
          <Text style={[type.body, styles.text, { color: colors.label }]}>
            {alarm ? "Os alarmes estão funcionando" : "Os avisos estão funcionando"}
          </Text>
        </View>
      )}
      {steps.map(step => (
        <View key={step.id} style={styles.step}>
          <View style={styles.line} accessible>
            <Icon name={step.optional ? "info" : "alert"} size={24} color={step.optional ? colors.accent : colors.warning.text} />
            <View style={styles.text}>
              <Text style={[type.headline, { color: colors.label }]}>{step.title}</Text>
              <Text style={[type.callout, { color: colors.secondaryLabel }]}>{step.message}</Text>
            </View>
          </View>
          <Button
            title={step.button} variant="secondary" loading={busy === step.id} disabled={!!busy && busy !== step.id}
            onPress={() => run(step.id, step.resolve, "Não foi possível abrir os ajustes. Procure por PressãoViva nos ajustes do aparelho.")}
          />
        </View>
      ))}
      <View style={styles.step}>
        <Button
          title={"Ouvir um teste"} icon="bell" variant="secondary"
          loading={busy === "test"} disabled={!!busy && busy !== "test"}
          onPress={() => run("test", async () => {
            await testAlarm();
            showToast({ message: alarm ? "O alarme vai tocar em 5 segundos." : "Notificação de teste enviada." });
          }, alarm ? "Não foi possível testar o alarme." : "Não foi possível enviar a notificação de teste.")}
        />
        {alarm && (
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            Toca em 5 segundos. Se quiser, bloqueie a tela para ver como o alarme aparece.
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.xl },
  brief: { gap: spacing.md },
  step: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  text: { flex: 1, gap: 2 },
});
