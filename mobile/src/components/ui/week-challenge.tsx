import { View, Text, StyleSheet } from "react-native";
import { useAppColors, spacing, radius } from "@/theme";
import { useFontScale, scaleFont } from "@/theme/fontScale";

export function WeekChallenge({ completedCount, totalCount, streakDays }: { completedCount: number; totalCount: number; streakDays: number }) {
  const colors = useAppColors();
  const fontScale = useFontScale();

  const progress = completedCount / totalCount;
  const progressWidth = 96 * progress;
  const subtitleSize = scaleFont(14, fontScale);
  const countSize = scaleFont(14, fontScale);

  function fs(base: number) {
    return scaleFont(base, fontScale);
  }

  const styles = StyleSheet.create({
    container: {
      backgroundColor: colors.isDark ? colors.tertiarySystemBackground : colors.systemBackground,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginTop: spacing.sm,
    },
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: spacing.sm,
    },
    title: {
      fontSize: fs(17),
      fontWeight: "700",
      color: colors.label,
    },
    count: {
      fontSize: countSize,
      fontWeight: "600",
      color: colors.teal,
    },
    subtitle: {
      fontSize: subtitleSize,
      color: colors.secondaryLabel,
      marginBottom: spacing.md,
    },
    badge: {
      backgroundColor: colors.amarelo + "20",
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      marginBottom: spacing.sm,
      alignSelf: "flex-end",
    },
    badgeText: {
      fontSize: countSize,
      fontWeight: "600",
      color: colors.amarelo,
    },
    progressContainer: {
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.separator,
      overflow: "hidden",
    },
    progressBar: {
      width: progressWidth,
      height: "100%",
      borderRadius: 4,
    },
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Desafio da semana</Text>
        <Text style={styles.count}>
          {completedCount}/{totalCount} concluídos
        </Text>
      </View>
      <Text style={styles.subtitle}>Meça sua pressão 7 dias seguidos</Text>
      {streakDays && streakDays >= 7 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{streakDays} dias seguidos! 🔥</Text>
        </View>
      ) : null}
      <View style={styles.progressContainer}>
        <View style={styles.progressBar} />
      </View>
    </View>
  );
}
