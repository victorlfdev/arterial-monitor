import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { DisplayText } from "@/components/home/display-text";
import { DoseCorrection } from "@/components/medications/dose-correction";
import { SkipReason } from "@/components/medications/skip-reason";
import { DoseRow } from "@/components/settings/dose-row";
import { errorMessage, formatTime } from "@/components/settings/format";
import { useAlertSettings } from "@/components/settings/use-alert-settings";
import { useReminderState } from "@/components/settings/use-reminder-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { showToast } from "@/components/ui/snackbar";
import { dayKey } from "@/lib/dates";
import { isAlarmSupported, remindAgain } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { DoseMark, DoseToday } from "@/types";

/** Depois disto, "Agora, às 8:00" vira "Era às 8:00". */
const NOW_MINUTES = 60;

/** O que tomar agora, com a resposta em um toque. Todas as doses são do mesmo horário. */
export function NowCard({ doses, at, now }: { doses: DoseToday[]; at: Date; now: Date }) {
  const colors = useAppColors();
  const type = useType();
  const { settings } = useAlertSettings();
  const { state } = useReminderState();
  const [open, setOpen] = useState<"skip" | "each" | "time" | null>(null);
  const [busy, setBusy] = useState<"taken" | "skipped" | "later" | null>(null);
  const [until, setUntil] = useState<Date | null>(null);
  const many = doses.length > 1;
  const time = formatTime(doses[0]);
  const late = now.getTime() - at.getTime() >= NOW_MINUTES * 60_000;
  const reminded = doses.filter(dose => dose.enabled);
  const canRemind = isAlarmSupported() && !!state?.permission && !!settings && reminded.length > 0;
  const waiting = until && until > now ? until : null;

  const run = async (what: NonNullable<typeof busy>, fallback: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    try {
      await task();
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, fallback) });
    } finally {
      setBusy(null);
    }
  };
  const mark = (status: DoseMark["status"], reason: string | null = null, when?: { day: string; at: Date }) => run(status, "Não foi possível marcar a dose.", async () => {
    const { dataOwner, markDose } = useAppStore.getState();
    for (const dose of doses) {
      // Trocou de conta no meio: o id pode ser de um remédio de outra pessoa.
      if (useAppStore.getState().dataOwner !== dataOwner) return;
      if (when) await markDose(dose.id, status, reason, when);
      else await markDose(dose.id, status, reason);
    }
  });
  const which = many ? `${doses.map(dose => dose.name).join(", ")}, das ${time}` : `${doses[0].name} das ${time}`;
  const later = () => run("later", "Não foi possível lembrar de novo.", async () => setUntil(await remindAgain(reminded)));

  return (
    <Card style={[styles.card, { borderColor: colors.accent }]}>
      <View accessible accessibilityLiveRegion="polite" style={styles.what}>
        <Text style={[type.headline, { color: colors.accent }]}>{late ? `Era às ${time}` : `Agora, às ${time}`}</Text>
        {/* Em "Só alguns", cada remédio já aparece com os próprios botões. */}
        {open !== "each" && doses.map(dose => (
          <View key={dose.key}>
            {/* Com vários, letra menor: "Tomei" precisa caber na tela. */}
            {many ? <Text style={[type.title, { color: colors.label }]}>{dose.name}</Text> : <DisplayText name="largeTitle">{dose.name}</DisplayText>}
            {dose.plan.dose && <Text style={[type.body, { color: colors.secondaryLabel }]}>{dose.plan.dose}</Text>}
          </View>
        ))}
      </View>

      {open === "each" && many ? (
        <>
          {doses.map(dose => <View key={dose.key} style={[styles.each, { borderTopColor: colors.separator }]}><DoseRow dose={dose} /></View>)}
          <Button title="Voltar" variant="ghost" onPress={() => setOpen(null)} />
        </>
      ) : open === "skip" ? (
        <SkipReason which={which} busy={busy === "skipped"} onSkip={reason => { void mark("skipped", reason); }} onCancel={() => setOpen(null)} />
      ) : open === "time" ? (
        <DoseCorrection
          which={which} anchor={{ day: dayKey(at), hour: doses[0].hour, minute: doses[0].minute }} takenAt={null} busy={busy === "taken"}
          onSave={taken => { void mark("taken", null, { day: dayKey(at), at: taken }); }} onCancel={() => setOpen(null)}
        />
      ) : (
        <>
          <Button
            title={many ? `Tomei os ${doses.length}` : "Tomei"} icon="check" style={styles.main} loading={busy === "taken"} disabled={!!busy && busy !== "taken"}
            accessibilityLabel={many ? `Tomei os ${doses.length}: ${doses.map(dose => dose.name).join(", ")}` : `Tomei: ${doses[0].name} das ${time}`}
            onPress={() => { void mark("taken"); }}
          />
          <View style={styles.row}>
            {canRemind && (
              <Button
                title={waiting ? `Vai lembrar às ${formatTime({ hour: waiting.getHours(), minute: waiting.getMinutes() })}` : `Lembrar em ${settings.snoozeMinutes} min`}
                variant="secondary" style={styles.later} loading={busy === "later"} disabled={!!waiting || (!!busy && busy !== "later")} onPress={() => { void later(); }}
              />
            )}
            <Button
              title={!many ? "Não tomei" : doses.length === 2 ? "Só um deles" : "Só alguns"} variant="ghost" disabled={!!busy}
              style={[styles.other, { borderColor: colors.controlBorder }]} onPress={() => setOpen(many ? "each" : "skip")}
              accessibilityLabel={many ? undefined : `Não tomei: ${doses[0].name} das ${time}`}
            />
          </View>
          <Button title="Tomei em outra hora" variant="ghost" disabled={!!busy} accessibilityLabel={`Tomei em outra hora: ${which}`} onPress={() => setOpen("time")} />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 2, gap: spacing.md, padding: spacing.lg + 2 },
  what: { gap: spacing.xs },
  each: { borderTopWidth: 1, paddingTop: spacing.md },
  main: { minHeight: 72 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  later: { flexGrow: 3, flexBasis: 160, minHeight: 56, paddingHorizontal: spacing.sm },
  other: { flexGrow: 2, flexBasis: 110, minHeight: 56, borderWidth: 1.5, paddingHorizontal: spacing.sm },
});
