import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AlarmCheck } from "@/components/settings/alarm-check";
import { formatTime } from "@/components/settings/format";
import { readTime, two, type TimeErrors, type TimeText } from "@/components/settings/reminder-model";
import { Screen } from "@/components/settings/screen";
import { TimeFields } from "@/components/settings/time-fields";
import { useAlertChanges } from "@/components/settings/use-alert-changes";
import { canNotify } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { isAlarmSupported, type MeasurementAlert } from "@/services/notifications";
import { spacing, useAppColors, useType } from "@/theme";

/** A que horas o app avisa para medir. */
export default function MeasurementTimesScreen() {
  const colors = useAppColors();
  const type = useType();
  const { settings, change, permission, disabled } = useAlertChanges();

  if (!canNotify) return <Screen><AlarmCheck /></Screen>;
  if (!settings) return <Screen>{null}</Screen>;

  const period = (key: "morning" | "evening", label: string) => (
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
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Medir sempre nos mesmos horários ajuda o médico a comparar. Estes avisos valem só neste aparelho.
      </Text>
      {period("morning", "Medir de manhã")}
      {period("evening", "Medir à noite")}
      {isAlarmSupported() && (
        <SwitchRow
          label="Medição com alarme em tela cheia"
          description={settings.measurementAlarm ? "Toca até você responder ou por 1 minuto, e repete." : "Desligado, a medição avisa com uma notificação comum."}
          value={settings.measurementAlarm}
          disabled={disabled}
          onValueChange={measurementAlarm => { void change({ measurementAlarm }); }}
        />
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
