import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { maxScale, radius, spacing, useAppColors, useType } from "@/theme";
import { tabs } from "./tabs";
import { Icon } from "./ui/Icon";
import { RAIL_WIDTH, useRail } from "./use-layout";

/**
 * Abas em JavaScript, para tablet e navegador: ao lado em tela larga, embaixo nas outras. Girar o
 * aparelho só muda a barra de lugar; as telas e o que foi digitado nelas continuam.
 */
export function AdaptiveTabs() {
  const rail = useRail();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarPosition: rail ? "left" : "bottom" }} tabBar={props => <Bar {...props} rail={rail} />}>
      {tabs.map(tab => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />)}
    </Tabs>
  );
}

function Bar({ state, navigation, insets, rail }: BottomTabBarProps & { rail: boolean }) {
  const colors = useAppColors();
  const type = useType();
  return (
    <View
      accessibilityRole="tablist"
      style={[
        rail ? styles.rail : styles.bar,
        { backgroundColor: colors.systemBackground, borderColor: colors.separator },
        rail
          ? { width: RAIL_WIDTH + insets.left, paddingLeft: insets.left, paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }
          : { paddingBottom: insets.bottom + spacing.xs },
      ]}
    >
      {tabs.map(tab => {
        const index = state.routes.findIndex(route => route.name === tab.name);
        if (index < 0) return null;
        const route = state.routes[index];
        const focused = state.index === index;
        const press = () => {
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable
            key={tab.name} onPress={press} accessibilityRole="tab" accessibilityLabel={tab.label} aria-selected={focused}
            style={({ pressed }) => [rail ? styles.railItem : styles.barItem, pressed && styles.pressed]}
          >
            {/* Sem a key, no Android, o fundo que aparece depois sai com os cantos retos. */}
            <View key={String(focused)} style={[styles.pill, focused && { backgroundColor: colors.coralSoft }]}>
              <Icon name={tab.icon} size={26} color={focused ? colors.coralStrong : colors.secondaryLabel} />
            </View>
            <Text
              numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={maxScale.fixed}
              style={[type.caption, focused && styles.bold, { color: focused ? colors.label : colors.secondaryLabel }]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { justifyContent: "center", gap: spacing.xl, borderRightWidth: StyleSheet.hairlineWidth },
  railItem: { minHeight: 72, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  bar: { flexDirection: "row", paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  barItem: { flex: 1, minHeight: 56, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  pill: { width: 64, height: 34, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.7 },
});
