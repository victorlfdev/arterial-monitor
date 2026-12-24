import React from "react";
import { StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { LinkCard } from "@/components/settings/link-card";
import { Screen } from "@/components/settings/screen";
import { useAccountProblem } from "@/components/settings/use-account-problem";
import { canNotify } from "@/components/settings/use-reminder-state";
import type { IconName } from "@/components/ui/Icon";
import useAppStore from "@/store/useAppStore";
import { spacing } from "@/theme";

export default function MoreOptionsScreen() {
  const router = useRouter();
  const account = useAppStore(state => state.account);
  const problem = useAccountProblem();
  const items: { icon: IconName; title: string; detail: string; href: Href; attention?: boolean }[] = [
    {
      icon: problem ? "alert" : "user", title: "Conta e sincronização", attention: !!problem,
      detail: problem ?? (account ? account.email : "Você usa o app sem conta"), href: "/(profile)/conta",
    },
    ...(canNotify ? [{ icon: "bell" as const, title: "Alarmes e avisos", detail: "Conferir, testar e tempo para adiar", href: "/(profile)/alertas" as const }] : []),
    { icon: "download", title: "Cópia dos dados", detail: "Guardar em um arquivo ou restaurar", href: "/(profile)/copia" },
    { icon: "lock", title: "Privacidade", detail: "Pedir a digital ou a senha para abrir", href: "/(profile)/privacidade" },
    { icon: "heart", title: "App de saúde", detail: "Ligar ao app de saúde do aparelho", href: "/(profile)/saude" },
    { icon: "info", title: "Sobre o PressãoViva", detail: "Referência usada, seus dados e versão", href: "/(profile)/sobre" },
  ];
  return (
    <Screen>
      <View style={styles.list}>
        {items.map(({ href, ...item }) => <LinkCard key={item.title} {...item} onPress={() => router.push(href)} />)}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.md } });
