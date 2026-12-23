import React from "react";
import { ErrorState } from "@/components/ui/error-state";
import { AboutSection } from "@/components/settings/about-section";
import { HealthSection } from "@/components/settings/health-section";
import { NameSection } from "@/components/settings/name-section";
import { RemindersSection } from "@/components/settings/reminders-section";
import { Screen } from "@/components/settings/screen";
import { SyncSection } from "@/components/settings/sync-section";
import useAppStore from "@/store/useAppStore";

export default function SettingsScreen() {
  const loadError = useAppStore(state => state.loadError);
  const fetchReadings = useAppStore(state => state.fetchReadings);
  // Rascunhos e estados destas seções são da pessoa que estava na tela.
  const owner = useAppStore(state => state.dataOwner);
  return (
    <Screen>
      {loadError && <ErrorState message={loadError} onRetry={() => { void fetchReadings(); }} />}
      <NameSection key={`name-${owner}`} />
      <RemindersSection key={`reminders-${owner}`} />
      <HealthSection key={`health-${owner}`} />
      <SyncSection />
      <AboutSection />
    </Screen>
  );
}
