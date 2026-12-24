import React, { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { listFamily } from "@/services/family";
import useAppStore from "@/store/useAppStore";
import { plural } from "./format";
import { LinkCard } from "./link-card";

/** A linha de Família em Ajustes. Com conta, conta os convites que esperam resposta. */
export function FamilyRow() {
  const router = useRouter();
  const signedIn = useAppStore(state => !!state.account);
  const [invites, setInvites] = useState(0);

  // O servidor não manda e-mail: é aqui que quem foi convidado descobre. Sem rede, a linha fica igual.
  useFocusEffect(useCallback(() => {
    if (!signedIn) return;
    let current = true;
    listFamily()
      .then(({ following }) => { if (current) setInvites(following.filter(link => link.status === "pending").length); })
      .catch(() => {});
    return () => { current = false; };
  }, [signedIn]));

  return (
    <LinkCard
      icon="heart" title="Família" attention={invites > 0}
      detail={invites ? `Você tem ${plural(invites, "convite", "convites")} para responder` : "Quem acompanha você, e quem você acompanha"}
      onPress={() => router.push("/(profile)/familia")}
    />
  );
}
