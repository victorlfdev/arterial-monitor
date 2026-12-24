import React, { useState } from "react";
import { Dimensions, PixelRatio } from "react-native";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { maxScale, useAppColors } from "@/theme";
import { AdaptiveTabs } from "./adaptive-tabs";
import { tabs } from "./tabs";

const TABLET_MIN = 600;

/**
 * Celular: barra do sistema. Tablet: a que sabe ir para o lado, o que a do sistema não faz no Android.
 * Com letra muito grande, também: a do sistema cortaria os nomes ("Rem…"). Decidido uma vez: trocar de barra remontaria tudo e perderia o que foi digitado.
 */
export function AppTabs() {
  const [adaptive] = useState(() => {
    const { width, height } = Dimensions.get("screen");
    return Math.min(width, height) >= TABLET_MIN || PixelRatio.getFontScale() > maxScale.fixed;
  });
  return adaptive ? <AdaptiveTabs /> : <PhoneTabs />;
}

function PhoneTabs() {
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
