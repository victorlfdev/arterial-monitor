import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { AlarmCheck } from "@/components/settings/alarm-check";
import { Screen } from "@/components/settings/screen";
import { useAlertChanges } from "@/components/settings/use-alert-changes";
import { VoiceSection } from "@/components/settings/voice-section";
import { canNotify } from "@/components/settings/use-reminder-state";
import { Chip } from "@/components/ui/chip";
import { Section } from "@/components/ui/section";
import { SwitchRow } from "@/components/ui/switch-row";
import { isAlarmSupported, SNOOZE_OPTIONS } from "@/services/notifications";
import { spacing, useAppColors, useType } from "@/theme";

export default function AlertsScreen() {
  const colors = useAppColors();
  const type = useType();
  const { settings, change, disabled } = useAlertChanges();
  const alarm = isAlarmSupported();

  if (!canNotify) return <Screen><AlarmCheck /></Screen>;

  return (
    <Screen>
      <Section title="Neste aparelho">
        {!alarm && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            {Platform.OS === "ios" ? "No iPhone, o PressãoViva não tem alarme em tela cheia." : "Nesta instalação não há alarme em tela cheia."}
            {" "}Os avisos são notificações comuns: tocam uma vez, não dá para adiar e podem ficar mudas no modo silencioso.
          </Text>
        )}
        <AlarmCheck />
      </Section>

      {settings && (
        <>
          {alarm && (
            <Section title="Adiar por quanto tempo?">
              <View accessibilityRole="radiogroup" accessibilityLabel="Adiar por quanto tempo?" style={styles.chips}>
                {SNOOZE_OPTIONS.map(minutes => (
                  <Chip key={minutes} label={`${minutes} min`} selected={settings.snoozeMinutes === minutes} onPress={() => { void change({ snoozeMinutes: minutes }); }} />
                ))}
              </View>
              <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                Também é o intervalo entre as repetições de um alarme sem resposta.
              </Text>
            </Section>
          )}

          {alarm && <VoiceSection value={settings.voice} disabled={disabled} onChange={voice => { void change({ voice }); }} />}

          <Section title="Privacidade">
            <SwitchRow
              label="Esconder o nome do remédio"
              description={alarm ? "Nas notificações e com a tela bloqueada, aparece só “Remédio”, e a voz não diz o nome." : "A notificação não mostra o nome nem a dose."}
              value={settings.hideNames}
              disabled={disabled}
              onValueChange={hideNames => { void change({ hideNames }); }}
            />
            <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Os avisos nunca mostram valores de pressão.</Text>
          </Section>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm } });
