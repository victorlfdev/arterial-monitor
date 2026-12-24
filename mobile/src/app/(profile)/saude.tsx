import React from "react";
import { HealthSection } from "@/components/settings/health-section";
import { Screen } from "@/components/settings/screen";
import useAppStore from "@/store/useAppStore";

export default function HealthScreen() {
  // Rascunhos e estados desta tela são da pessoa que a abriu.
  const owner = useAppStore(state => state.dataOwner);
  return <Screen><HealthSection key={owner} /></Screen>;
}
