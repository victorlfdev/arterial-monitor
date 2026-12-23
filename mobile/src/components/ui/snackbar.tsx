import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { motion, radius, shadows, spacing, useAppColors, useReduceMotion, useType } from "@/theme";
import { Icon, type IconName } from "./Icon";

type ToastType = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  message: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void;
}

const DURATION = 5000;
const queue: ToastEntry[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
let nextId = 0;

function dismiss(id: number) {
  const index = queue.findIndex(entry => entry.id === id);
  if (index === -1) return;
  queue.splice(index, 1);
  notify();
}

export function showToast({
  message, type = "success", actionLabel, onAction,
}: Omit<ToastEntry, "id" | "type"> & { type?: ToastType }): number {
  const id = ++nextId;
  queue.push({ id, message, type, actionLabel, onAction });
  notify();
  // No iOS não existe região viva: o aviso precisa ser falado explicitamente.
  if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  setTimeout(() => dismiss(id), DURATION);
  return id;
}

function Toast({ entry }: { entry: ToastEntry }) {
  const colors = useAppColors();
  const type = useType();
  const reduceMotion = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const played = useRef(false);

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
    } else if (!played.current) {
      Animated.timing(progress, { toValue: 1, duration: motion.base, useNativeDriver: Platform.OS !== "web" }).start();
    }
    played.current = true;
  }, [progress, reduceMotion]);

  const look: { color: string; icon: IconName } = {
    success: { color: colors.success.text, icon: "check-circle" as const },
    error: { color: colors.danger.text, icon: "alert" as const },
    info: { color: colors.accent, icon: "info" as const },
  }[entry.type];

  return (
    <Animated.View
      style={[
        styles.toast,
        shadows.overlay,
        { backgroundColor: colors.isDark ? colors.tertiarySystemBackground : colors.systemBackground },
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
        },
      ]}
    >
      <Icon name={look.icon} size={26} color={look.color} />
      <Text numberOfLines={4} style={[type.callout, styles.text, { color: colors.label }]}>{entry.message}</Text>
      {entry.actionLabel && entry.onAction && (
        <Pressable
          onPress={() => { dismiss(entry.id); entry.onAction?.(); }}
          accessibilityRole="button"
          accessibilityLabel={entry.actionLabel}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={[type.subhead, { color: colors.accent }]}>{entry.actionLabel}</Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

export function SnackbarProvider({ containerStyle }: { containerStyle?: ViewStyle }) {
  const insets = useSafeAreaInsets();
  const [entries, setEntries] = useState<ToastEntry[]>(() => [...queue]);

  useEffect(() => {
    const update = () => setEntries([...queue]);
    listeners.add(update);
    update();
    return () => { listeners.delete(update); };
  }, []);

  // A região viva fica sempre montada: leitores só anunciam o que muda dentro dela.
  return (
    <View
      testID="snackbar-region"
      accessibilityLiveRegion="polite"
      style={[styles.container, { top: insets.top + spacing.sm }, containerStyle]}
    >
      {entries.map(entry => <Toast key={entry.id} entry={entry} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: "absolute", left: spacing.md, right: spacing.md, zIndex: 9999, gap: spacing.sm, pointerEvents: "box-none" },
  toast: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  text: { flex: 1 },
  action: { minHeight: 48, minWidth: 48, justifyContent: "center", alignItems: "flex-end" },
  pressed: { opacity: 0.6 },
});
