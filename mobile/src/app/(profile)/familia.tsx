import React from "react";
import { FamilyContent } from "@/components/family/family-content";
import { AccountGate } from "@/components/settings/account-gate";
import { Screen } from "@/components/settings/screen";

export default function FamilyScreen() {
  return (
    <Screen>
      <AccountGate why="Alguém de confiança pode ver, no próprio celular, as doses que você marcou. E você pode acompanhar quem convidar você.">
        <FamilyContent />
      </AccountGate>
    </Screen>
  );
}
