import React, { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { AlarmCheck } from "@/components/settings/alarm-check";
import { errorMessage, formatTime } from "@/components/settings/format";
import { readTime, two, type TimeErrors, type TimeText } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { TimeFields } from "@/components/settings/time-fields";
import { useAlertSettings } from "@/components/settings/use-alert-settings";
import { canNotify, useReminderState } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { isAlarmSupported, requirePermission, SNOOZE_OPTIONS, type AlertSettings, type MeasurementAlert } from "@/services/notifications";
import { spacing, useAppColors, useType } from "@/theme";

export default function AlertsScreen() {
  const colors = useAppColors();
  const type = useType();
  const { settings, save } = useAlertSettings();
  const { state, refresh } = useReminderState();
  const [busy, setBusy] = useState(false);
  const alarm = isAlarmSupported();

  if (!canNotify) return <Screen><AlarmCheck /></Screen>;

  /** Devolve se gravou. */
  const change = async (value: Partial<AlertSettings>, turnsOn = false): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      // Ligado, mas bloqueado pelo sistema, aparece desligado: tocar nele precisa pedir a permissão.
      if (turnsOn) await requirePermission();
      await save(value);
      return true;
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível mudar os avisos.") });
      return false;
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const permission = state?.permission ?? false;
  const disabled = !settings || !state || busy;
  const period = (key: "morning" | "evening", label: string) => settings && (
    <MeasurementRow
      label={label}
      alert={settings[key]}
      // Ligado, mas bloqueado pelo sistema, não toca: para a pessoa, está desligado.
      on={permission && settings[key].enabled}
      disabled={disabled}
      onChange={value => change({ [key]: { ...settings[key], ...value } }, value.enabled)}
    />
  );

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
          <Section title="Medir a pressão">
            <Text style={[type.callout, { color: colors.secondaryLabel }]}>Estes horários valem só neste aparelho.</Text>
            {period("morning", "Medir de manhã")}
            {period("evening", "Medir à noite")}
            {alarm && (
              <SwitchRow
                label="Medição com alarme em tela cheia"
                description={settings.measurementAlarm ? "Toca até você responder ou por 1 minuto, e repete." : "Desligado, a medição avisa com uma notificação comum."}
                value={settings.measurementAlarm}
                disabled={disabled}
                onValueChange={measurementAlarm => { void change({ measurementAlarm }); }}
              />
            )}
          </Section>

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

          <Section title="Privacidade">
            <SwitchRow
              label="Esconder o nome do remédio"
              description={alarm ? "Nas notificações e com a tela bloqueada, aparece só “Remédio”." : "A notificação não mostra o nome nem a dose."}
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

interface MeasurementRowProps {
  label: string;
  alert: MeasurementAlert;
  on: boolean;
  disabled: boolean;
  onChange: (change: Partial<MeasurementAlert>) => Promise<boolean>;
}

function MeasurementRow({ label, alert, on, disabled, onChange }: MeasurementRowProps) {
  const [draft, setDraft] = useState<TimeText | null>(null);
  const [errors, setErrors] = useState<TimeErrors>({});

  const save = async () => {
    if (!draft) return;
    const { time, errors: found } = readTime(draft);
    setErrors(found);
    if (!time || !await onChange(time)) return;
    setDraft(null);
    showToast({ message: `Horário salvo: ${formatTime(time)}.${on ? "" : " O aviso continua desligado."}` });
  };

  return (
    <View style={styles.period}>
      <SwitchRow
        label={label} description={`Todos os dias, às ${formatTime(alert)}`} value={on} disabled={disabled}
        onValueChange={enabled => { void onChange({ enabled }); }}
      />
      {draft ? (
        <>
          <TimeFields value={draft} errors={errors} which={label.toLowerCase()} onChange={value => { setDraft(value); setErrors({}); }} />
          <View style={styles.chips}>
            <Button title="Salvar horário" variant="secondary" disabled={disabled} onPress={() => { void save(); }} />
            <Button title="Cancelar" variant="ghost" onPress={() => { setDraft(null); setErrors({}); }} />
          </View>
        </>
      ) : (
        <Button
          title="Mudar horário" icon="clock" variant="ghost" style={styles.link} accessibilityLabel={`Mudar horário: ${label}`}
          onPress={() => setDraft({ hour: two(alert.hour), minute: two(alert.minute) })}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  period: { gap: spacing.sm },
  link: { alignSelf: "flex-start", paddingHorizontal: 0 },
});
