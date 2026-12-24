import React from "react";
import { AccountGate } from "@/components/settings/account-gate";
import { DevicesSection } from "@/components/settings/devices-section";
import { Screen } from "@/components/settings/screen";

export default function DevicesScreen() {
  return (
    <Screen>
      <AccountGate why="Aqui você vê em quais aparelhos sua conta está aberta e encerra os que não usa mais.">
        <DevicesSection />
      </AccountGate>
    </Screen>
  );
}
