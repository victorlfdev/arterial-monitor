import React, { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, type TextProps } from "react-native";

/** Um resultado que muda enquanto a pessoa escolhe: o leitor de tela diz cada novo texto. */
export function LiveText({ children, ...rest }: Omit<TextProps, "children"> & { children: string }) {
  // O iOS não tem região viva.
  useEffect(() => {
    if (Platform.OS === "ios" && children) AccessibilityInfo.announceForAccessibility(children);
  }, [children]);
  return <Text accessibilityLiveRegion="polite" {...rest}>{children}</Text>;
}
