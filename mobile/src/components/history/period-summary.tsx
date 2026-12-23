import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { assessHomeAverage, HOME_AVERAGE_THRESHOLD } from "@/lib/bpClassification";
import type { summarizeReport } from "@/lib/report";
import { spacing, useAppColors, useType } from "@/theme";
import { Icon, type IconName } from "@/components/ui/Icon";
import { measures } from "./history-data";

type Summary = ReturnType<typeof summarizeReport>;

/** As mesmas médias do gráfico, em palavras. */
export function PeriodSummary({ title, summary }: { title: string; summary: Summary }) {
  const colors = useAppColors();
  const type = useType();
  const { overall, morning, evening } = summary;
  if (!overall) return null;
  const { above } = assessHomeAverage(overall.systolic, overall.diastolic);

  const line = (icon: IconName, name: string, average: Summary["morning"]) => (
    <View accessible style={styles.line}>
      <Icon name={icon} size={24} color={colors.tertiaryLabel} />
      <Text style={[type.body, styles.text, { color: colors.label }]}>
        {name}: {average
          ? <><Text style={styles.strong}>{average.systolic}/{average.diastolic}</Text>, em {measures(average.count)}</>
          : "sem medições"}
      </Text>
    </View>
  );

  return (
    <View style={styles.summary}>
      <Text style={[type.headline, { color: colors.label }]}>
        {title}: {overall.systolic}/{overall.diastolic}, em {measures(overall.count)}
      </Text>
      {line("sun", "Manhã", morning)}
      {line("moon", "Noite", evening)}
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        A referência para a média das medidas feitas em casa é {HOME_AVERAGE_THRESHOLD.systolic}/{HOME_AVERAGE_THRESHOLD.diastolic}.
        {above ? " A sua está nesse valor ou acima dele. Mostre ao seu médico na próxima consulta." : " A sua está abaixo dela."}
        {overall.count < 3 ? " Com mais medições, a média fica mais confiável." : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: spacing.sm },
  line: { flexDirection: "row", gap: spacing.sm },
  text: { flex: 1 },
  strong: { fontWeight: "700" },
});
