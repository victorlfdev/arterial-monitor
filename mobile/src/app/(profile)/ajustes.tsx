import React from "react";
import { ErrorState } from "@/components/ui/error-state";
import { AboutSection } from "@/components/settings/about-section";
import { AboutYouSection } from "@/components/settings/about-you-section";
import { BackupSection } from "@/components/settings/backup-section";
import { FamilySection } from "@/components/settings/family-section";
import { HealthSection } from "@/components/settings/health-section";
import { PrivacySection } from "@/components/settings/privacy-section";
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
      <AboutYouSection key={`about-${owner}`} />
      <RemindersSection key={`reminders-${owner}`} />
      <FamilySection key={`family-${owner}`} />
      <PrivacySection />
      <HealthSection key={`health-${owner}`} />
      <SyncSection />
      <BackupSection key={`backup-${owner}`} />
      <AboutSection />
    </Screen>
  );
}
