import React, { useState } from "react";
import { SyncStatus } from "@/components/ui/sync-status";
import useAppStore from "@/store/useAppStore";

/** Aparece só quando a sincronização falha, e não pisca a cada nova tentativa. */
export function SyncNotice() {
  const status = useAppStore(state => state.syncStatus);
  const [failing, setFailing] = useState(false);
  const now = status === "syncing" ? failing : status === "offline" || status === "unauthorized" || status === "error";
  if (now !== failing) setFailing(now);
  return now ? <SyncStatus /> : null;
}
