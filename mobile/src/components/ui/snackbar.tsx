import React, { useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ViewStyle,
  ColorValue,
} from "react-native";
import { Icon } from "./Icon";
import { useAppColors, spacing, radius } from "@/theme";
import { useFontScale, scaleFont } from "@/theme/fontScale";

type ToastType = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  message: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void;
}

const queue: ToastEntry[] = [];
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
  setTimeout(() => {
    const idx = queue.findIndex((t) => t.id === id);
    if (idx !== -1) queue.splice(idx, 1);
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
  const [entries, setEntries] = React.useState<ToastEntry[]>([]);

  useEffect(() => {
    const poll = setInterval(() => {
      setEntries([...queue]);
    }, 400);
    return () => clearInterval(poll);
  }, []);

  if (entries.length === 0) return null;

  const fs = (base: number) => scaleFont(base, fontScale);
  const styles = useMemo(
    () =>
      StyleSheet.create({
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
      }),
    [colors, fontScale]
  );

  const typeConfig: Record<
    ToastType,
    { color: string; icon: string }
  > = {
    success: {
      color: (colors.systemGreen as string) || "#34C759",
      icon: "checkmark-circle",
    },
    error: {
      color: (colors.systemRed as string) || "#FF3B30",
      icon: "close-circle",
    },
    info: {
      color: (colors.systemBlue as string) || "#0A84FF",
      icon: "information-circle",
    },
  };

  return (
    <View style={[styles.container, containerStyle]}>
      {entries.map((entry) => {
        const cfg = typeConfig[entry.type];
        return (
          <View
            key={entry.id}
            style={[styles.inner, { backgroundColor: cfg.color + "18" }]}
          >
            <View style={styles.iconWrap}>
              <Icon name={cfg.icon} size={20} color={cfg.color} />
            </View>
            <Text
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
