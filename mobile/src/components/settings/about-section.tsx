import React, { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { HowToSteps } from "@/components/home/how-to";
import { Section } from "@/components/ui/section";
import { spacing, useAppColors, useType } from "@/theme";
import { LinkRow } from "./link-row";

const topics = [
  {
    title: "Não é um dispositivo médico",
    text: "O PressãoViva guarda e organiza as medições que você faz. Ele não mede a pressão, não faz diagnóstico e não substitui a consulta. Não mude seus remédios por causa do que vê aqui: converse com seu médico.",
  },
  {
    title: "Referência usada",
    text: "Diretriz Brasileira de Hipertensão 2025, da Sociedade Brasileira de Cardiologia. As faixas de cada medição são as de consultório. A média das medidas em casa é comparada com 130/80.",
  },
  {
    title: "Onde ficam seus dados",
    text: "Tudo o que você registra fica neste aparelho. Se você entrar com uma conta Google, uma cópia também vai para o servidor da família e aparece nos seus outros aparelhos: medições, remédios com seus horários, dias e estoque, doses marcadas ou puladas, semanas de medição, pausas, seu nome e o que você contou em Sobre você. Os lembretes de medir, os ajustes dos avisos e o bloqueio do app valem só neste aparelho. Sair da conta não apaga nada: os dados dela continuam guardados aqui.",
  },
  {
    title: "Se trocar ou perder o celular",
    text: Platform.OS === "android"
      ? "O backup do próprio celular não inclui suas medições. Para não perdê-las, entre em uma conta ou use Exportar cópia, em Cópia dos dados, e guarde o arquivo fora deste aparelho."
      : "Não conte só com o backup do próprio aparelho. Para não perder suas medições, entre em uma conta ou use Exportar cópia, em Cópia dos dados, e guarde o arquivo fora deste aparelho.",
  },
  {
    title: "Quem pode ver",
    text: "Quem usar este aparelho desbloqueado vê suas medições e seus remédios, a não ser que você ligue o bloqueio do app em Privacidade. O bloqueio esconde a tela, mas não criptografa os dados, e antes do Android 13 a lista de aplicativos recentes pode mostrar a última tela aberta. Quem cuida do servidor pode ver o que foi copiado para ele. Quem você convidar em Família vê os horários e as doses marcadas ou puladas dos últimos dias e quando foi sua última medição. Os nomes dos remédios e os valores da última medição só aparecem se você permitir.",
  },
];

export function AboutSection() {
  const colors = useAppColors();
  const type = useType();
  const [open, setOpen] = useState(false);
  const version = Constants.expoConfig?.version;
  return (
    <Section title="Sobre">
      <LinkRow title="Rever como medir" icon="help" expanded={open} onPress={() => setOpen(value => !value)} />
      {open && <HowToSteps />}
      <View style={styles.list}>
        {topics.map(topic => (
          <View key={topic.title} style={styles.topic}>
            <Text style={[type.subhead, { color: colors.label }]}>{topic.title}</Text>
            <Text style={[type.callout, { color: colors.secondaryLabel }]}>{topic.text}</Text>
          </View>
        ))}
        {version && <Text style={[type.footnote, { color: colors.secondaryLabel }]}>PressãoViva, versão {version}</Text>}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.lg }, topic: { gap: spacing.xs } });
