import React, { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { GoalRing } from "@/components/history/goal-ring";
import { nextGoals, streakMessage, weekMessage } from "@/components/history/goals";
import { plural } from "@/components/history/history-data";
import { Medal, MedalShelf } from "@/components/history/medal";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { WeekStrip } from "@/components/ui/week-strip";
import { achievements } from "@/lib/achievements";
import { periodOf, readingStreaks, weeklyGoal } from "@/lib/readingStats";
import useAppStore from "@/store/useAppStore";
import { maxScale, radius, scaleFont, spacing, type as baseType, useAppColors, useFontScale, useType } from "@/theme";

export default function AchievementsScreen() {
  const colors = useAppColors();
  const type = useType();
  // Com letra grande, o texto desce para baixo do desenho em vez de se espremer ao lado.
  const fontScale = useFontScale();
  const wide = Math.min(fontScale, 1.5);
  // Na web não existe maxFontSizeMultiplier: o teto entra na conta do tamanho.
  const display = Math.min(fontScale, maxScale.display);
  const streakFont = { fontSize: scaleFont(baseType.largeTitle.fontSize, display), lineHeight: scaleFont(baseType.largeTitle.lineHeight, display) };
  const readings = useAppStore(state => state.readings);
  const pauses = useAppStore(state => state.streakPauses);
  const weeksCompleted = useAppStore(state => state.weeksCompleted);
  const dosesTaken = useAppStore(state => state.dosesTaken);
  const today = useAppStore(state => state.today);
  const loading = useAppStore(state => state.loading);
  const loadError = useAppStore(state => state.loadError);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  const togglePauseToday = useAppStore(state => state.togglePauseToday);
  const [pausing, setPausing] = useState(false);

  const { week, streak, measuredToday, pausedToday, next, earned } = useMemo(() => {
    const now = new Date();
    const goal = weeklyGoal(readings, now);
    const streaks = readingStreaks(readings, now, pauses);
    const all = achievements({ readings, pauses, weeksCompleted, dosesTaken, today: now });
    return {
      week: goal,
      streak: streaks,
      measuredToday: goal.days.some(day => day.isToday && day.any),
      pausedToday: pauses.includes(periodOf(now).day),
      next: nextGoals(all, streaks.current),
      earned: all.filter(item => item.unlocked),
    };
    // `today` refaz as contas quando o dia vira.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readings, pauses, weeksCompleted, dosesTaken, today]);

  if (loadError) {
    return <View style={styles.content}><ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} /></View>;
  }
  if (loading && !readings.length) {
    return <View style={styles.content}><ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando conquistas" /></View>;
  }

  const togglePause = async () => {
    setPausing(true);
    try {
      await togglePauseToday();
    } catch (error) {
      showToast({ message: (error as Error).message, type: "error" });
    } finally {
      setPausing(false);
    }
  };
  // Sem sequência não há o que pausar; medir hoje já a protege.
  const canPause = pausedToday ? !measuredToday : streak.current > 0 && !measuredToday;
  const ink = { color: colors.onGradient };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic">
      <View style={styles.content}>
        <View style={[styles.week, { backgroundColor: colors.coral }]}>
          <View accessible style={styles.weekTop}>
            <GoalRing current={week.measuredDays} target={week.goal} size={128} color={colors.onGradient} track={colors.onGradient}>
              <Text maxFontSizeMultiplier={1} style={[baseType.pressureLarge, ink]}>{week.measuredDays}</Text>
            </GoalRing>
            <View style={[styles.weekText, { flexBasis: 150 * wide }]}>
              <Text accessibilityRole="header" style={[type.title, ink]}>Meta da semana</Text>
              <Text style={[type.headline, ink]}>
                {week.reached ? `${week.measuredDays} dias com medição` : `${week.measuredDays} de ${week.goal} dias com medição`}
              </Text>
              <Text style={[type.body, ink]}>{weekMessage(week)}</Text>
            </View>
          </View>
          <View style={[styles.strip, { backgroundColor: colors.systemBackground }]}>
            <WeekStrip days={week.days} />
          </View>
        </View>

        <View style={[styles.streak, { backgroundColor: colors.teal }]}>
          <View accessible style={styles.streakTop}>
            <Icon name="flame" size={52} color={colors.onGradient} />
            <View style={[styles.streakText, { flexBasis: 180 * wide }]}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={maxScale.display} style={[type.largeTitle, streakFont, ink]}>
                {streak.current ? plural(streak.current, "dia seguido", "dias seguidos") : "Dias seguidos"}
              </Text>
              <Text style={[type.body, ink]}>
                {streakMessage({ ...streak, measuredToday, pausedToday })}
              </Text>
            </View>
          </View>
          {canPause ? (
            <View style={styles.pause}>
              {!pausedToday ? (
                <Text style={[type.body, ink]}>
                  Não vai medir hoje? Pausar não quebra a sequência: o dia só não entra na conta.
                </Text>
              ) : null}
              <Button
                title={pausedToday ? "Retirar a pausa" : "Pausar hoje"}
                icon={pausedToday ? "play" : "pause"}
                variant="secondary"
                loading={pausing}
                onPress={togglePause}
                style={{ backgroundColor: colors.systemBackground }}
              />
            </View>
          ) : null}
        </View>

        <Section title="Próximas metas">
          {next.length ? next.map((goal, index) => {
            const tone = index % 2 ? "teal" : "coral";
            return (
              <View key={goal.id} accessible style={styles.goal}>
                <GoalRing current={goal.current} target={goal.target} size={76} color={colors[`${tone}Strong`]} track={colors.controlBorder}>
                  <View style={[styles.goalDisc, { backgroundColor: colors[`${tone}Soft`] }]}>
                    <Icon name={goal.icon} size={26} color={colors.label} />
                  </View>
                </GoalRing>
                <View style={styles.goalText}>
                  <Text style={[type.headline, { color: colors.label }]}>{goal.title}</Text>
                  <Text style={[type.callout, { color: colors.secondaryLabel }]}>{goal.description}</Text>
                  <Text style={[type.subhead, { color: colors.label }]}>
                    {goal.current > 0 ? `${goal.current} de ${goal.target}. ` : ""}{goal.remaining}
                  </Text>
                </View>
              </View>
            );
          }) : (
            <Text style={[type.body, { color: colors.secondaryLabel }]}>
              Você chegou a todas as metas. A meta da semana recomeça toda segunda-feira.
            </Text>
          )}
        </Section>

        {earned.length > 0 ? (
          <Section title="Já conquistadas">
            <Text style={[type.body, { color: colors.secondaryLabel }]}>
              {earned.length === 1 ? "Uma conquista sua, pelo cuidado de medir." : `${earned.length} conquistas suas, pelo cuidado de medir.`}
            </Text>
            <MedalShelf>
              {earned.map((item, index) => (
                <Medal key={item.id} title={item.title} description={item.description} icon={item.icon} tone={index % 2 ? "teal" : "coral"} />
              ))}
            </MedalShelf>
          </Section>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 672, alignSelf: "center", padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.xxl },
  week: { borderRadius: radius.xl, padding: spacing.sm, gap: spacing.sm },
  weekTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.lg, padding: spacing.md },
  weekText: { flexGrow: 1, flexShrink: 1, gap: spacing.xs },
  strip: { borderRadius: radius.lg, padding: spacing.md },
  streak: { borderRadius: radius.xl, padding: spacing.xl, gap: spacing.lg },
  streakTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md },
  streakText: { flexGrow: 1, flexShrink: 1, gap: spacing.xs },
  pause: { gap: spacing.md },
  goal: { flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingVertical: spacing.sm },
  goalDisc: { width: 50, height: 50, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  goalText: { flex: 1, gap: 2 },
});
