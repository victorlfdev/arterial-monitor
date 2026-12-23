import React from "react";
import { Text, View } from "react-native";
import { Tabs } from "expo-router/js-tabs";
import { radius, useAppColors } from "@/theme";
import { tabs } from "./tabs";
import { Icon } from "./ui/Icon";

/** Na web, NativeTabs vira uma pílula flutuante sem ícones que cobre o cabeçalho. */
export function AppTabs() {
  const colors = useAppColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { height: 68, backgroundColor: colors.systemBackground, borderTopColor: colors.separator },
        tabBarItemStyle: { paddingVertical: 4 },
        tabBarLabelPosition: "below-icon",
      }}
    >
      {tabs.map(tab => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.label,
            tabBarIcon: ({ focused }) => (
              <View style={{ width: 56, height: 30, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: focused ? colors.coralSoft : "transparent" }}>
                <Icon name={tab.icon} size={24} color={focused ? colors.coralStrong : colors.secondaryLabel} />
              </View>
            ),
            tabBarLabel: ({ focused }) => (
              <Text style={{ fontSize: 14, marginTop: 4, fontWeight: focused ? "700" : "500", color: focused ? colors.label : colors.secondaryLabel }}>{tab.label}</Text>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
