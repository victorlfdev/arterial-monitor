import React from "react";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useAppColors } from "@/theme";
import { tabs } from "./tabs";

export function AppTabs() {
  const colors = useAppColors();
  return (
    <NativeTabs
      backgroundColor={colors.systemBackground}
      indicatorColor={colors.coralSoft}
      labelVisibilityMode="labeled"
      iconColor={{ default: colors.secondaryLabel, selected: colors.coralStrong }}
      labelStyle={{
        default: { color: colors.secondaryLabel },
        selected: { color: colors.label, fontWeight: "700" },
      }}
    >
      {tabs.map(tab => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
          <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
