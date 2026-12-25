import React, { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AsNeededForm } from "@/components/medications/as-needed-form";
import { Screen } from "@/components/settings/screen";
import { EmptyState } from "@/components/ui/empty-state";
import { useOwnerChanged } from "@/components/use-owner-changed";
import useAppStore from "@/store/useAppStore";

/** Sem `id`, cadastra; com ele, que é a key do remédio, edita. */
export default function AsNeededScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const owner = useAppStore(state => state.dataOwner);
  const loading = useAppStore(state => state.loading);
  const medications = useAppStore(state => state.asNeeded);
  const changed = useOwnerChanged(id);
  const medication = id && !changed ? medications.find(item => item.key === id) : undefined;
  /** Excluir some com o remédio antes de a tela fechar. */
  const [leaving, setLeaving] = useState<typeof medication>(undefined);
  const back = () => router.dismissTo("/(remedios)/remedios");
  const shown = medication ?? (changed ? undefined : leaving);

  if (id && !shown) {
    if (loading) return <Screen>{null}</Screen>;
    return (
      <Screen>
        <EmptyState icon="pill" title="Remédio não encontrado" message="Ele pode ter sido excluído." action={{ label: "Ver remédios", onPress: back }} />
      </Screen>
    );
  }
  return <AsNeededForm key={`${owner}-${id ?? "new"}`} medication={shown} onDone={back} onRemoving={removing => setLeaving(removing ? medication : undefined)} />;
}
