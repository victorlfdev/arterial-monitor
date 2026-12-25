import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { DoseCorrection } from "@/components/medications/dose-correction";
import { SkipReason } from "@/components/medications/skip-reason";
import { dayInline } from "@/components/medications/taken-time";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { dayKey, doseDay } from "@/lib/dates";
import { slotOf, startsLater } from "@/lib/due-doses";
import useAppStore from "@/store/useAppStore";
import { radius, spacing, useAppColors, useFontScale, useType } from "@/theme";
import type { DoseMark, DoseToday } from "@/types";
import { errorMessage, formatTime, formatWhen } from "./format";

/** Marcar uma dose cala o alarme dela: faltando mais que isto, pergunta se é essa mesmo. */
const EARLY_MS = 60 * 60_000;

interface DoseRowProps {
  dose: DoseToday;
  /** Ainda não chegou a hora, e só dá para adiantar o "Tomei". */
  later?: boolean;
  /** yyyy-MM-dd, na lista dos últimos dias. Sem ele, é a dose que vale agora. */
  day?: string;
}

/** Uma dose: marcar que tomou, a que horas, que não tomou (com motivo opcional) ou desfazer. */
export function DoseRow({ dose, later = false, day }: DoseRowProps) {
  const colors = useAppColors();
  const type = useType();
  const fontScale = useFontScale();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"skip" | "time" | null>(null);
  const time = formatTime(dose);
  const now = new Date();
  const current = doseDay(dose.hour, now);
  const slotDay = day ?? current;
  // Em um dia que passou, "agora" não serve: a hora precisa aparecer antes de ser gravada.
  const past = slotDay !== current;
  const dayName = day && dayInline(day, dayKey(now));
  const which = `${dose.name} das ${time}${dayName ? `, ${dayName}` : ""}`;
  const marked = !!dose.takenAt || !!dose.skippedAt;

  const mark = async (status: DoseMark["status"] | null, { why = null, at }: { why?: string | null; at?: Date } = {}) => {
    if (busy) return;
    setBusy(true);
    try {
      const { markDose } = useAppStore.getState();
      // Com a hora ou na lista de dias, diz o dia: ele pode virar com a tela aberta.
      if (day || at) await markDose(dose.id, status, why, { day: slotDay, at });
      else await markDose(dose.id, status, why);
      setOpen(null);
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível marcar a dose.") });
    } finally {
      setBusy(false);
    }
  };

  const take = async () => {
    if (past) return setOpen("time");
    const { dataOwner } = useAppStore.getState();
    if (slotOf(dose, new Date()).getTime() - Date.now() > EARLY_MS) {
      const sure = await confirm({ title: `Já tomou a dose das ${time}?`, message: `${dose.name}. Ainda não chegou a hora. Se marcar, não vamos avisar às ${time}.`, confirmLabel: "Já tomei" });
      if (!sure || useAppStore.getState().dataOwner !== dataOwner) return;
    }
    await mark("taken");
  };

  const status = dose.takenAt ? `Tomado ${formatWhen(dose.takenAt)}`
    : dose.skippedAt ? `Marcado como não tomado${dose.skipReason ? `. Motivo: ${dose.skipReason}` : ""}`
    : later && startsLater(dose, now) && slotOf(dose, now) <= now ? `O horário das ${time} já tinha passado. Vale a partir da próxima dose.`
    : later ? `Hoje, às ${time}` : `Era às ${time}. Sem marcação.`;

  // Marcada enquanto o motivo estava aberto, por exemplo em outro aparelho: não há mais o que perguntar.
  const skipping = open === "skip" && !marked;

  return (
    <View style={styles.item}>
      <View style={styles.row}>
        <View
          style={[styles.main, { flexBasis: 190 * Math.max(1, fontScale) }]} accessible accessibilityLiveRegion="polite"
          accessibilityLabel={dayName ? [which, dose.plan.dose, status].filter(Boolean).join(". ") : undefined}
        >
          <View style={[styles.disc, { backgroundColor: dose.takenAt ? colors.success.soft : colors.tertiarySystemBackground }]}>
            <Icon
              name={dose.takenAt ? "check" : dose.skippedAt ? "close" : "clock"} size={24}
              color={dose.takenAt ? colors.success.text : colors.secondaryLabel}
            />
          </View>
          <View style={styles.text}>
            <Text style={[type.headline, { color: colors.label }]}>{dose.name}</Text>
            {dose.plan.dose && <Text style={[type.callout, { color: colors.secondaryLabel }]}>{dose.plan.dose}</Text>}
            <Text style={[type.callout, { color: dose.takenAt ? colors.success.text : colors.secondaryLabel }]}>{status}</Text>
          </View>
        </View>
        {!skipping && open !== "time" && (
          <View style={styles.actions}>
            {!dose.takenAt && (
              <Button
                title="Tomei" variant="secondary" style={styles.action} disabled={busy} accessibilityLabel={`Tomei: ${which}`}
                accessibilityHint={past ? "Mostra a hora antes de gravar" : undefined} onPress={() => { void take(); }}
              />
            )}
            {marked && <Button title="Desfazer" variant={dose.takenAt ? "secondary" : "ghost"} style={styles.action} disabled={busy} accessibilityLabel={`Desfazer: ${which}`} onPress={() => mark(null)} />}
            {dose.takenAt && <Button title="Mudar a hora" variant="ghost" style={styles.action} disabled={busy} accessibilityLabel={`Mudar a hora: ${which}`} onPress={() => setOpen("time")} />}
            {!marked && !later && <Button title="Não tomei" variant="ghost" style={styles.action} disabled={busy} accessibilityLabel={`Não tomei: ${which}`} onPress={() => setOpen("skip")} />}
            {!marked && !later && !past && (
              <Button title="Tomei em outra hora" variant="ghost" style={styles.action} disabled={busy} accessibilityLabel={`Tomei em outra hora: ${which}`} onPress={() => setOpen("time")} />
            )}
          </View>
        )}
      </View>
      {skipping && <SkipReason which={which} busy={busy} onSkip={reason => { void mark("skipped", { why: reason }); }} onCancel={() => setOpen(null)} />}
      {open === "time" && (
        <DoseCorrection
          which={which} anchor={{ day: slotDay, hour: dose.hour, minute: dose.minute }} takenAt={dose.takenAt} busy={busy}
          onSave={at => { void mark("taken", { at }); }} onCancel={() => setOpen(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.md },
  row: { minHeight: 48, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.sm, rowGap: spacing.sm },
  main: { flexGrow: 1, flexShrink: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  disc: { width: 40, height: 40, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, flexShrink: 1 },
  action: { minHeight: 48, paddingHorizontal: spacing.lg },
});
