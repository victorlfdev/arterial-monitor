import React, { useMemo, useState } from "react";
import { AccessibilityActionEvent, GestureResponderEvent, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Rect } from "react-native-svg";
import { HOME_AVERAGE_THRESHOLD } from "@/lib/bpClassification";
import { maxScale, radius, scaleFont, spacing, useAppColors, useFontScale, useType } from "@/theme";
import type { Reading } from "@/types";
import { buildPoints, dateTicks, inWindow, placeLabel, timeDomain, valueDomain, type Box, type ChartPoint } from "./chart-geometry";
import { Icon } from "./ui/Icon";

interface PressureTrendChartProps {
  readings: Reading[];
  days: number;
}

const HEIGHT = 280;
const TOP = 30;
const BOTTOM = 34;
const RIGHT = 4;
const INSET = 8;
const FONT = 14;

const series = [
  { key: "systolic", name: "Sistólica", color: "coralStrong" },
  { key: "diastolic", name: "Diastólica", color: "tealStrong" },
] as const;
type SeriesKey = (typeof series)[number]["key"];

const pressure = (point: Pick<ChartPoint, "systolic" | "diastolic">) => `${Math.round(point.systolic)}/${Math.round(point.diastolic)}`;
const measures = (count: number) => (count === 1 ? "1 medição" : `${count} medições`);

function Marker({ kind, x, y, size, color, ring }: { kind: SeriesKey; x: number; y: number; size: number; color: string; ring: string }) {
  return kind === "systolic"
    ? <Circle cx={x} cy={y} r={size} fill={color} stroke={ring} strokeWidth={1.5} />
    : <Rect x={x - size} y={y - size} width={size * 2} height={size * 2} fill={color} stroke={ring} strokeWidth={1.5} />;
}

export function PressureTrendChart({ readings, days }: PressureTrendChartProps) {
  const colors = useAppColors();
  const type = useType();
  const fontScale = Math.min(useFontScale(), maxScale.fixed);
  // No celular o próprio <Text> amplia; na web, scaleFont.
  const axisFont = { fontSize: scaleFont(FONT, fontScale), lineHeight: scaleFont(20, fontScale) };
  const [width, setWidth] = useState(0);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);

  const { points, grouping, average, count } = useMemo(() => {
    const visible = inWindow(readings, days);
    const mean = (key: SeriesKey) => visible.reduce((sum, item) => sum + item[key], 0) / (visible.length || 1);
    return { ...buildPoints(visible), count: visible.length, average: { systolic: mean("systolic"), diastolic: mean("diastolic") } };
  }, [readings, days]);

  const home = HOME_AVERAGE_THRESHOLD;
  const plot = useMemo(() => {
    if (!width || points.length === 0) return null;
    const left = Math.round(40 * fontScale);
    const plotWidth = Math.max(1, width - left - RIGHT);
    const plotHeight = HEIGHT - TOP - BOTTOM;
    const time = timeDomain(points);
    const value = valueDomain(points, [home.systolic, home.diastolic]);
    const x = (at: number) => left + INSET + ((at - time[0]) / (time[1] - time[0])) * (plotWidth - 2 * INSET);
    const y = (at: number) => TOP + (1 - (at - value.min) / (value.max - value.min)) * plotHeight;
    const lines = series.map(item => points.map(point => ({ x: x(point.time), y: y(point[item.key]) })));

    // Amostras ao longo das linhas, para os rótulos desviarem delas.
    const traces = lines.map(line => line.flatMap((point, index) => {
      const next = line[index + 1];
      if (!next) return [point];
      const steps = Math.max(1, Math.ceil(Math.hypot(next.x - point.x, next.y - point.y) / 6));
      return Array.from({ length: steps }, (_, step) => ({ x: point.x + ((next.x - point.x) * step) / steps, y: point.y + ((next.y - point.y) * step) / steps }));
    }));
    const obstacles = traces.flat();
    const height = Math.round(20 * fontScale);
    const textWidth = (text: string) => Math.ceil(text.length * FONT * 0.56 * fontScale) + 8;
    const taken: Box[] = [];
    const end = left + plotWidth;
    const clampTop = (top: number) => Math.min(HEIGHT - BOTTOM - height, Math.max(0, top));

    const references = [home.systolic, home.diastolic].map(at => ({ at, y: y(at) }));
    for (const line of references) for (let at = left; at <= end; at += 8) obstacles.push({ x: at, y: line.y });

    // Sistólica fica acima da sua linha e diastólica abaixo da dela, de preferência no fim.
    // Sem espaço embaixo, a diastólica pode ficar logo acima da sua linha.
    const names = series.map((item, index) => {
      const line = lines[index];
      const box = textWidth(item.name);
      const last = line[line.length - 1].x;
      const candidates = [last + 6 - box, left + (plotWidth - box) / 2, left + 2].flatMap(at => {
        const spot = Math.max(left, Math.min(end - box, at));
        const near = traces[index].filter(p => p.x >= spot - 8 && p.x <= spot + box + 8).map(p => p.y);
        const ys = near.length ? near : [line[line.length - 1].y];
        const above = (gap: number) => Math.min(...ys) - height - gap;
        const below = (gap: number) => Math.max(...ys) + gap;
        const tops = index === 0 ? [above(8), above(26)] : [below(8), below(26), above(8)];
        return tops.map(top => ({ left: spot, top: clampTop(top), width: box, height }));
      });
      const placed = placeLabel(candidates, obstacles, taken);
      taken.push(placed);
      return { text: item.name, ...placed };
    });

    const axis = value.ticks.filter(tick => references.every(line => Math.abs(line.y - y(tick)) >= 20 * fontScale));
    const ticks = dateTicks(time, Math.max(1, Math.floor(plotWidth / (58 * fontScale))));
    return { left, end, x, y, value, axis, lines, names, references, ticks };
  }, [width, points, fontScale, home.systolic, home.diastolic]);

  const selected = points.findIndex(point => point.time === selectedTime);
  const current = selected >= 0 ? points[selected] : points.length === 1 ? points[0] : null;
  const period = Number.isFinite(days) && days > 0 ? (days === 1 ? "do último dia" : `dos últimos ${days} dias`) : "de todo o período";

  if (points.length === 0) {
    return (
      <View style={[styles.empty, { borderColor: colors.separator }]}>
        <Icon name="chart" size={32} color={colors.tertiaryLabel} />
        <Text style={[type.body, styles.center, { color: colors.secondaryLabel }]}>
          Nenhuma medição neste período. O gráfico aparece quando houver medições.
        </Text>
      </View>
    );
  }

  const describe = (point: ChartPoint) => `${point.label}${point.count > 1 ? `, média de ${measures(point.count)}` : ""}`;
  const select = (event: GestureResponderEvent) => {
    if (!plot) return;
    const native = event.nativeEvent as unknown as { locationX?: number; offsetX?: number };
    const at = native.offsetX ?? native.locationX ?? 0;
    const nearest = points.reduce((best, point) => (Math.abs(plot.x(point.time) - at) < Math.abs(plot.x(best.time) - at) ? point : best));
    setSelectedTime(nearest.time === selectedTime ? null : nearest.time);
  };
  const step = (event: AccessibilityActionEvent) => {
    const move = event.nativeEvent.actionName === "increment" ? 1 : -1;
    const from = selected >= 0 ? selected + move : points.length - 1;
    setSelectedTime(points[Math.min(points.length - 1, Math.max(0, from))].time);
  };
  const summary = `Gráfico da pressão ${period}. Média ${Math.round(average.systolic)} por ${Math.round(average.diastolic)}, em ${measures(count)}. Referência para medidas em casa: ${home.systolic} por ${home.diastolic}.`;
  const size = points.length > 24 ? 3.5 : 5;

  return (
    <View style={styles.container}>
      <View style={styles.readout} accessibilityLiveRegion="polite">
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          {current ? describe(current) : `Média de ${measures(count)}`}
        </Text>
        <View style={styles.value}>
          <Text maxFontSizeMultiplier={maxScale.display} style={[type.pressureMedium, { color: colors.label }]}>{pressure(current ?? average)}</Text>
          <Text style={[type.unit, { color: colors.tertiaryLabel }]}>mmHg</Text>
        </View>
      </View>

      <Pressable
        testID="pressure-chart"
        onLayout={event => setWidth(event.nativeEvent.layout.width)}
        onPress={select}
        accessibilityRole={Platform.OS === "web" ? "image" : "adjustable"}
        accessibilityLabel={summary}
        accessibilityHint="Toque em um ponto para ver o valor"
        accessibilityValue={current ? { text: `${describe(current)}: ${Math.round(current.systolic)} por ${Math.round(current.diastolic)}` } : undefined}
        accessibilityActions={[{ name: "increment", label: "Próximo ponto" }, { name: "decrement", label: "Ponto anterior" }]}
        onAccessibilityAction={step}
        style={styles.canvas}
      >
        {plot && (
          <View style={[StyleSheet.absoluteFill, styles.inert]}>
            <Svg width={width} height={HEIGHT}>
              {plot.value.ticks.map(tick => (
                <Line key={tick} x1={plot.left} x2={plot.end} y1={plot.y(tick)} y2={plot.y(tick)} stroke={colors.separator} strokeWidth={1} />
              ))}
              {plot.references.map(item => (
                <Line key={item.at} x1={plot.left} x2={plot.end} y1={item.y} y2={item.y} stroke={colors.secondaryLabel} strokeWidth={1.5} strokeDasharray="6 5" />
              ))}
              {current && points.length > 1 && (
                <Line x1={plot.x(current.time)} x2={plot.x(current.time)} y1={TOP} y2={HEIGHT - BOTTOM} stroke={colors.label} strokeWidth={1.5} />
              )}
              {series.map((item, index) => (
                <Polyline key={item.key} points={plot.lines[index].map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke={colors[item.color]} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {series.map((item, index) => plot.lines[index].map((p, at) => (
                <Marker key={`${item.key}-${at}`} kind={item.key} x={p.x} y={p.y} size={at === selected ? 8 : item.key === "systolic" ? size : size * 0.88} color={colors[item.color]} ring={colors.systemBackground} />
              )))}
            </Svg>
            {plot.axis.map(tick => (
              <Text key={tick} maxFontSizeMultiplier={maxScale.fixed} style={[styles.axis, axisFont, styles.yLabel, { width: plot.left - 8, top: plot.y(tick) - 10 * fontScale, color: colors.tertiaryLabel }]}>{tick}</Text>
            ))}
            {plot.ticks.map(tick => {
              const box = 60 * fontScale;
              const center = plot.x(tick.time);
              return (
                <Text key={tick.time} maxFontSizeMultiplier={maxScale.fixed} style={[styles.axis, axisFont, styles.xLabel, { width: box, left: Math.min(width - box, center - box / 2), top: HEIGHT - BOTTOM + 8, color: colors.tertiaryLabel }]}>{tick.label}</Text>
              );
            })}
            {plot.references.map(item => (
              <View key={item.at} style={[styles.reference, { width: plot.left - 4, height: 22 * fontScale, top: item.y - 11 * fontScale, backgroundColor: colors.secondaryLabel }]}>
                <Text maxFontSizeMultiplier={maxScale.fixed} style={[styles.referenceText, axisFont, { color: colors.systemBackground }]}>{item.at}</Text>
              </View>
            ))}
            {plot.names.map(item => (
              <Text key={item.text} numberOfLines={1} maxFontSizeMultiplier={maxScale.fixed} style={[styles.axis, axisFont, styles.floating, styles.name, box(item), { color: colors.label }]}>{item.text}</Text>
            ))}
          </View>
        )}
      </Pressable>

      <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        {series.map(item => (
          <View key={item.key} style={styles.legendItem}>
            <Svg width={28} height={14}>
              <Line x1={1} x2={27} y1={7} y2={7} stroke={colors[item.color]} strokeWidth={2.5} strokeLinecap="round" />
              <Marker kind={item.key} x={14} y={7} size={5} color={colors[item.color]} ring={colors.systemBackground} />
            </Svg>
            <Text style={[type.caption, styles.shrink, { color: colors.secondaryLabel }]}>{item.name}</Text>
          </View>
        ))}
        <View style={styles.legendItem}>
          <Svg width={28} height={14}>
            <Line x1={1} x2={27} y1={7} y2={7} stroke={colors.secondaryLabel} strokeWidth={1.5} strokeDasharray="6 4" />
          </Svg>
          <Text style={[type.caption, styles.shrink, { color: colors.secondaryLabel }]}>Referência em casa ({home.systolic}/{home.diastolic})</Text>
        </View>
      </View>

      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
        {points.length === 1
          ? "Só uma medição neste período. Com a próxima, a linha começa a se formar."
          : grouping === "reading"
            ? "Toque em um ponto para ver o valor."
            : `Cada ponto é a média ${grouping === "day" ? "do dia" : "da semana"}. Toque para ver o valor.`}
      </Text>
    </View>
  );
}

const box = ({ left, top, width, height }: Box) => ({ left, top, width, height });

const styles = StyleSheet.create({
  container: { gap: spacing.md },
  readout: { gap: 2 },
  value: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  canvas: { height: HEIGHT },
  inert: { pointerEvents: "none" },
  axis: { position: "absolute", fontVariant: ["tabular-nums"] },
  yLabel: { left: 0, textAlign: "right" },
  xLabel: { textAlign: "center" },
  reference: { position: "absolute", left: 0, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  referenceText: { fontWeight: "700", fontVariant: ["tabular-nums"] },
  floating: { textAlign: "center" },
  name: { fontWeight: "700" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, rowGap: spacing.xs },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  shrink: { flexShrink: 1 },
  empty: { alignItems: "center", gap: spacing.md, padding: spacing.xxl, borderWidth: 1, borderStyle: "dashed", borderRadius: radius.lg },
  center: { textAlign: "center" },
});
