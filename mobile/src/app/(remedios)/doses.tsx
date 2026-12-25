import React from "react";
import { PastDoses } from "@/components/medications/past-doses";
import { Screen } from "@/components/settings/screen";
import { ErrorState } from "@/components/ui/error-state";
import useAppStore from "@/store/useAppStore";

/** Marcar ou corrigir uma dose que passou. */
export default function PastDosesScreen() {
  const loadError = useAppStore(state => state.loadError);
  return (
    <Screen>
      {loadError ? <ErrorState message={loadError} onRetry={() => { void useAppStore.getState().fetchReadings(); }} /> : <PastDoses />}
    </Screen>
  );
}
