import React, { useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ViewStyle,
} from "react-native";
import { Icon } from "./Icon";
import { useAppColors, spacing, radius } from "@/theme";
import { useFontScale, scaleFont } from "@/theme/fontScale";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type ToastType = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  message: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void;
}

const queue: ToastEntry[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
let nextId = 0;

export function showToast({
  message,
  type = "success",
  actionLabel,
  onAction,
}: {
  message: string;
  type?: ToastType;
  actionLabel?: string;
  onAction?: () => void;
}): number {
  const id = ++nextId;
  queue.push({ id, message, type, actionLabel, onAction });
  notify();
  setTimeout(() => {
    const idx = queue.findIndex((t) => t.id === id);
    if (idx !== -1) queue.splice(idx, 1);
    notify();
  }, 3500);
  return id;
}

interface SnackbarProviderProps {
  containerStyle?: ViewStyle;
}

export function SnackbarProvider({
  containerStyle,
}: SnackbarProviderProps) {
  const colors = useAppColors();
  const fontScale = useFontScale();
  const insets = useSafeAreaInsets();
  const [entries, setEntries] = React.useState<ToastEntry[]>(() => [...queue]);

  useEffect(() => {
    const update = () => setEntries([...queue]);
    listeners.add(update);
    update();
    return () => { listeners.delete(update); };
  }, []);

  const styles = useMemo(
    () => {
      const fs = (base: number) => scaleFont(base, fontScale);
      return StyleSheet.create({
        container: {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 9999,
        },
        inner: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderRadius: radius.md,
          padding: spacing.md,
          marginHorizontal: spacing.md,
          marginTop: spacing.xs,
          gap: spacing.sm,
        },
        iconWrap: {
          width: 24,
          height: 24,
          justifyContent: "center",
          alignItems: "center",
        },
        text: {
          flex: 1,
          fontSize: fs(14),
          fontWeight: "500" as const,
          lineHeight: fs(20),
        },
        actionBtn: {
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
        },
        actionText: {
          fontSize: fs(14),
          fontWeight: "600" as const,
        },
      });
    },
    [fontScale]
  );

  if (entries.length === 0) return null;

  const typeConfig: Record<
    ToastType,
    { color: typeof colors.systemGreen; icon: string }
  > = {
    success: {
      color: colors.systemGreen,
      icon: "checkmarkCircle",
    },
    error: {
      color: colors.systemRed,
      icon: "alert-circle-outline",
    },
    info: {
      color: colors.systemBlue,
      icon: "notifications",
    },
  };

  return (
    <View pointerEvents="box-none" style={[styles.container, { top: insets.top }, containerStyle]}>
      {entries.map((entry) => {
        const cfg = typeConfig[entry.type];
        return (
          <View
            key={entry.id}
            style={[styles.inner, { backgroundColor: colors.secondarySystemBackground }]}
          >
            <View style={styles.iconWrap}>
              <Icon name={cfg.icon} size={20} color={cfg.color} />
            </View>
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.text, { color: cfg.color }]}
              numberOfLines={2}
            >
              {entry.message}
            </Text>
            {entry.actionLabel && entry.onAction && (
              <TouchableOpacity
                onPress={entry.onAction}
                style={styles.actionBtn}
                accessibilityRole="button"
                accessibilityLabel={entry.actionLabel}
              >
                <Text style={[styles.actionText, { color: cfg.color }]}>
                  {entry.actionLabel}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </View>
  );
}
