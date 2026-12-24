import React, { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Section } from "@/components/ui/section";
import { listFamily } from "@/services/family";
import useAppStore from "@/store/useAppStore";
import { plural } from "./format";
import { LinkRow } from "./link-row";

/** Só para quem tem conta: sem ela, não há como a família acompanhar. */
export function FamilySection() {
  const account = useAppStore(state => state.account);
  const owner = useAppStore(state => state.dataOwner);
  return account ? <FamilyLinkRow key={owner} /> : null;
}

function FamilyLinkRow() {
  const router = useRouter();
  const [invites, setInvites] = useState(0);

  // O servidor não manda e-mail: é aqui que quem foi convidado descobre. Sem rede, a linha fica igual.
  useFocusEffect(useCallback(() => {
    let current = true;
    listFamily()
      .then(({ following }) => { if (current) setInvites(following.filter(link => link.status === "pending").length); })
      .catch(() => {});
    return () => { current = false; };
  }, []));

  return (
    <Section title="Família">
      <LinkRow
        icon="heart"
        title="Acompanhar e ser acompanhado"
        detail={invites ? `Você tem ${plural(invites, "convite", "convites")} para responder.` : "Alguém de confiança pode ver as doses que você marcou, e você as de outra pessoa."}
        onPress={() => router.push("/(profile)/familia")}
      />
    </Section>
  );
}
