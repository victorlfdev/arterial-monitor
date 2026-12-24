import React from "react";
import { useRouter } from "expo-router";
import { PURPOSES } from "@/components/onboarding/about-model";
import { Section } from "@/components/ui/section";
import useAppStore from "@/store/useAppStore";
import { LinkRow } from "./link-row";

/** Resumo em Ajustes. Gravidez e idade não aparecem aqui: a tela pode estar à vista de outra pessoa. */
export function AboutYouSection() {
  const router = useRouter();
  const name = useAppStore(state => state.profile.name);
  const purpose = useAppStore(state => state.about.purpose);
  const goal = PURPOSES.find(item => item.value === purpose)?.title;
  return (
    <Section title="Sobre você">
      <LinkRow
        title={name || "Seu nome e seus dados"}
        icon="user"
        detail={goal ?? "Nome, nascimento, gravidez e para que usa o app"}
        onPress={() => router.push("/(profile)/voce")}
      />
    </Section>
  );
}
