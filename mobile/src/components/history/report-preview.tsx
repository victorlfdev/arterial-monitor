import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { format } from "date-fns";
import { joinList } from "@/components/settings/reminder-model";
import { Card } from "@/components/ui/card";
import { assessHomeAverage } from "@/lib/bpClassification";
import type { Adherence, AdherenceRow } from "@/lib/adherence";
import { ageOn } from "@/lib/age";
import { dayToDate } from "@/lib/dates";
import { ageText, groupReminders, limitsNote, reportDays, skipReasons, takenText, type AsNeededRow, type ReportRange, type summarizeReport } from "@/lib/report";
import { maxScale, spacing, useAppColors, useType } from "@/theme";
import type { About, MedicationReminder } from "@/types";
import { measures } from "./history-data";

type Summary = ReturnType<typeof summarizeReport>;

interface ReportPreviewProps {
  name: string;
  range: ReportRange;
  now: Date;
  summary: Summary;
  reminders: readonly MedicationReminder[];
  about: About;
  /** null quando a pessoa escolheu não incluir */
  doses: Adherence | null;
  /** null quando a pessoa escolheu não incluir */
  asNeeded: AsNeededRow[] | null;
}

const date = (value: Date) => format(value, "dd/MM/yyyy");

const time = ({ hour, minute }: { hour: number; minute: number }) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

const moment = (value: Date) => format(value, "dd/MM 'às' HH:mm");

/** "Dipirona, 1 comprimido: marcou 2 vezes (20/12 às 14:20 e 21/12 às 09:00)" */
function asNeededLine({ name, dose, times }: AsNeededRow): string {
  const count = times.length === 1 ? "marcou 1 vez" : `marcou ${times.length} vezes`;
  return `${[name, dose].filter(Boolean).join(", ")}: ${times.length ? `${count} (${joinList(times.map(moment))})` : "nenhuma vez marcada"}`;
}

function doseLine(row: AdherenceRow): string {
  const parts = [`marcou ${takenText(row)}`];
  if (row.skipped) parts.push(`pulou ${row.skipped} (${skipReasons(row.skips)})`);
  if (row.unmarked) parts.push(`${row.unmarked} sem marcação`);
  return `${row.name}, ${row.time ? time(row.time) : "lembrete excluído"}${row.before ? `, antes de ${date(dayToDate(row.before))}` : ""}: ${parts.join(", ")}`;
}

export function ReportPreview({ name, range, now, summary, reminders, about, doses, asNeeded }: ReportPreviewProps) {
  const colors = useAppColors();
  const type = useType();
  const { count, overall, morning, evening, outside } = summary;
  const { first, last } = reportDays(range, now);
  const age = ageOn(about.birthDate, now);
  const limits = limitsNote(about, now);
  const text = [type.body, { color: colors.label }];
  const quiet = [type.footnote, { color: colors.secondaryLabel }];

  const part = (title: string, average: Summary["overall"]) => (
    <View accessible style={styles.part}>
      <Text style={quiet}>{title}</Text>
      <Text style={[type.title, { color: colors.label }]}>{average ? `${average.systolic}/${average.diastolic}` : "–"}</Text>
      <Text style={quiet}>{average ? measures(average.count) : "Sem medições"}</Text>
    </View>
  );

  return (
    <Card style={styles.page}>
      <View style={[styles.heading, { borderBottomColor: colors.label }]}>
        <Text style={[type.headline, { color: colors.label }]}>Relatório de pressão arterial</Text>
        {name.trim() ? <Text style={text}>{name.trim()}</Text> : null}
        {age !== null ? <Text style={quiet}>{ageText(age)}</Text> : null}
        <Text style={quiet}>{range.guidedWeek ? "Semana guiada, de" : "De"} {date(first)} a {date(last)}</Text>
      </View>
      {overall ? (
        <View accessible style={styles.block}>
          <Text style={quiet}>{range.guidedWeek ? "Média de manhã e noite" : "Média geral"}</Text>
          <View style={styles.value}>
            <Text maxFontSizeMultiplier={maxScale.display} style={[type.pressureMedium, { color: colors.label }]}>{overall.systolic}/{overall.diastolic}</Text>
            <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg, em {measures(overall.count)}</Text>
          </View>
          <Text style={quiet}>{assessHomeAverage(overall.systolic, overall.diastolic).label}</Text>
        </View>
      ) : null}
      <View style={styles.parts}>
        {part("Manhã", morning)}
        {part("Noite", evening)}
      </View>
      {range.guidedWeek && outside > 0 ? (
        <Text style={quiet}>
          {outside === 1 ? "1 medição da tarde vai na lista, mas não entra na média." : `${outside} medições da tarde vão na lista, mas não entram na média.`}
        </Text>
      ) : null}
      {limits ? <Text style={text}>{limits}</Text> : null}
      <View style={styles.block}>
        <Text style={quiet}>Remédios cadastrados</Text>
        {reminders.length
          ? groupReminders(reminders).map(item => (
            <Text key={`${item.name}|${item.dose}|${item.days}`} style={text}>
              {[item.name, item.dose, `às ${joinList(item.times)}`].filter(Boolean).join(", ")}. {item.days}.
            </Text>
          ))
          : <Text style={text}>Nenhum com horário. Os que você anotou nas medições aparecem na lista.</Text>}
      </View>
      {doses?.rows.length ? (
        <View style={styles.block}>
          <Text style={quiet}>Doses marcadas no aplicativo</Text>
          {doses.rows.map(row => <Text key={row.id} style={text}>{doseLine(row)}.</Text>)}
          <Text style={quiet}>Sem marcação não quer dizer que você não tomou. O relatório explica isso ao médico.</Text>
        </View>
      ) : null}
      {asNeeded?.length ? (
        <View style={styles.block}>
          <Text style={quiet}>Remédios tomados se necessário</Text>
          {asNeeded.map(row => <Text key={row.id} style={text}>{asNeededLine(row)}.</Text>)}
        </View>
      ) : null}
      <View style={styles.block}>
        <Text style={quiet}>Também vai no arquivo</Text>
        <Text style={text}>
          {count > 1 ? "O gráfico e a lista" : "A lista"} com {count === 1 ? "a medição" : `as ${count} medições`}: data, pulso, braço, remédio, sintomas e observações.
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  heading: { gap: 2, borderBottomWidth: 2, paddingBottom: spacing.md },
  block: { gap: 2 },
  value: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 6 },
  parts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  part: { flexGrow: 1, flexBasis: 110, gap: 2 },
});
