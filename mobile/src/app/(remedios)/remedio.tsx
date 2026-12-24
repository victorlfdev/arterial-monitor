import React, { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ReminderForm } from "@/components/medications/reminder-form";
import { Screen } from "@/components/settings/screen";
import { EmptyState } from "@/components/ui/empty-state";
import { useOwnerChanged } from "@/components/use-owner-changed";
import useAppStore from "@/store/useAppStore";

/** Sem `id`, cadastra; com ele, edita. */
export default function ReminderScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const reminders = useAppStore(state => state.reminders);
  const loading = useAppStore(state => state.loading);
  const router = useRouter();
  const owner = useAppStore(state => state.dataOwner);
  const changed = useOwnerChanged(params.id);
  const reminder = params.id && !changed ? reminders.find(item => String(item.id) === params.id) : undefined;
  /** Excluir some com o remédio antes de a tela fechar. */
  const [leaving, setLeaving] = useState(false);
  const back = () => router.dismissTo("/(remedios)/remedios");

  if (params.id && !reminder) {
    if (loading || leaving) return <Screen>{null}</Screen>;
    return (
      <Screen>
        <EmptyState icon="pill" title="Remédio não encontrado" message="Ele pode ter sido excluído." action={{ label: "Ver remédios", onPress: back }} />
      </Screen>
    );
  }
  return <ReminderForm key={`${owner}-${params.id ?? "new"}`} reminder={reminder} onDone={back} onRemoving={() => setLeaving(true)} />;
}
