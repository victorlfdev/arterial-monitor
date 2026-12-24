import React from "react";
import { BackupSection } from "@/components/settings/backup-section";
import { Screen } from "@/components/settings/screen";
import useAppStore from "@/store/useAppStore";

export default function BackupScreen() {
  // Rascunhos e estados desta tela são da pessoa que a abriu.
  const owner = useAppStore(state => state.dataOwner);
  return <Screen><BackupSection key={owner} /></Screen>;
}
