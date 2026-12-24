import React from "react";
import { AboutYouForm } from "@/components/settings/about-you-form";
import { Screen } from "@/components/settings/screen";
import useAppStore from "@/store/useAppStore";

export default function AboutYouScreen() {
  // O rascunho é da pessoa que estava na tela.
  const owner = useAppStore(state => state.dataOwner);
  return <Screen><AboutYouForm key={owner} /></Screen>;
}
