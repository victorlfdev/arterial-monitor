import React, { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ReminderForm } from "@/components/medications/reminder-form";
import { useTreatment } from "@/components/medications/use-treatment";
import { Screen } from "@/components/settings/screen";
import { EmptyState } from "@/components/ui/empty-state";
import { useOwnerChanged } from "@/components/use-owner-changed";
import useAppStore from "@/store/useAppStore";

/** Sem `id`, cadastra; com o id de um lembrete, edita o remédio inteiro a que ele pertence. */
export default function ReminderScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const loading = useAppStore(state => state.loading);
  const router = useRouter();
  const owner = useAppStore(state => state.dataOwner);
  const changed = useOwnerChanged(params.id);
  const treatment = useTreatment(params.id && !changed ? Number(params.id) : undefined);
  /** Excluir some com o remédio antes de a tela fechar. */
  const [leaving, setLeaving] = useState(false);
  const back = () => router.dismissTo("/(remedios)/remedios");

  if (params.id && !treatment) {
    if (loading || leaving) return <Screen>{null}</Screen>;
    return (
      <Screen>
        <EmptyState icon="pill" title="Remédio não encontrado" message="Ele pode ter sido excluído." action={{ label: "Ver remédios", onPress: back }} />
      </Screen>
    );
  }
  return <ReminderForm key={`${owner}-${params.id ?? "new"}`} treatment={treatment} onDone={back} onRemoving={() => setLeaving(true)} />;
}
