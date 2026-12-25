import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatTime } from "@/components/settings/format";
import { readTime, two, type TimeText } from "@/components/settings/reminder-model";
import { TimeFields } from "@/components/settings/time-fields";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { dayKey } from "@/lib/dates";
import { slotOn } from "@/lib/schedule";
import { spacing, useAppColors, useType } from "@/theme";
import { dayWithDate, resolveTaken, timeOf, type TimeAnchor } from "./taken-time";

interface DoseCorrectionProps {
  /** De qual dose, para o leitor de tela */
  which: string;
  anchor: TimeAnchor;
  /** A hora já gravada, se houver */
  takenAt: string | null;
  /** Remédio sem horário: a hora já marcada não diz se a certa é antes ou depois dela. */
  asNeeded?: boolean;
  busy: boolean;
  onSave: (at: Date) => void;
  onCancel: () => void;
}

/** A que horas tomou. A pessoa digita só a hora; o dia que será gravado aparece antes de confirmar. */
export function DoseCorrection({ which, anchor, takenAt, asNeeded = false, busy, onSave, onCancel }: DoseCorrectionProps) {
  const colors = useAppColors();
  const type = useType();
  const [value, setValue] = useState<TimeText>(() => {
    const slot = slotOn(anchor.day, anchor);
    const start = takenAt ? new Date(takenAt) : slot <= new Date() ? slot : null;
    return start ? { hour: two(start.getHours()), minute: two(start.getMinutes()) } : { hour: "", minute: "" };
  });
  const [chosen, setChosen] = useState(takenAt ? dayKey(new Date(takenAt)) : null);
  const [choosing, setChoosing] = useState(false);
  const [tried, setTried] = useState(false);

  const now = new Date();
  const { time, errors } = readTime(value);
  const taken = time && resolveTaken(anchor, time, now, asNeeded ? 1 : 3, chosen);
  const others = taken ? taken.days.length > 1 : false;
  // Quando o dia não é o da dose, ele é uma dedução nossa: a pessoa confere e troca ali mesmo.
  const showDays = others && (choosing || taken?.day !== anchor.day);

  const save = () => {
    setTried(true);
    if (taken) onSave(taken.at);
  };

  return (
    <View style={styles.panel}>
      <Text style={[type.subhead, { color: colors.label }]}>A que horas você tomou?</Text>
      <TimeFields
        value={value} which={which} errors={tried ? errors : undefined}
        // Outra hora pode ser de outro dia: a escolha anterior não vale mais.
        onChange={next => { setValue(next); setChosen(null); setTried(false); }}
      />
      {time && (
        <Text accessibilityLiveRegion="polite" style={[type.body, { color: taken ? colors.label : colors.danger.text }]}>
          {taken ? `Vai ficar gravado: ${dayWithDate(taken.day, now)}, às ${formatTime(timeOf(taken.at))}.` : "Essa hora ainda não chegou. Digite a hora em que você já tomou."}
        </Text>
      )}
      {showDays && taken && (
        <View accessibilityRole="radiogroup" accessibilityLabel={`Em que dia tomou: ${which}`} style={styles.row}>
          {taken.days.map(day => <Chip key={day} label={dayWithDate(day, now)} selected={day === taken.day} onPress={() => setChosen(day)} />)}
        </View>
      )}
      <View style={styles.row}>
        <Button title="Salvar esta hora" variant="secondary" accessibilityLabel={`Salvar esta hora: ${which}`} loading={busy} onPress={save} />
        <Button title="Cancelar" variant="ghost" disabled={busy} onPress={onCancel} />
        {others && !showDays && <Button title="Foi em outro dia" variant="ghost" disabled={busy} onPress={() => setChoosing(true)} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
