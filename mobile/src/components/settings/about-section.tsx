import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { Section } from "@/components/ui/section";
import { spacing, useAppColors, useType } from "@/theme";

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
    text: "Tudo o que você registra fica neste aparelho. Se você entrar com uma conta Google, as medições, os lembretes de remédio, as doses marcadas, as semanas de medição, as pausas e o seu nome também são copiados para o servidor da família e aparecem nos seus outros aparelhos. Os lembretes de medir ficam só neste aparelho. Sair da conta não apaga nada: os dados dela continuam guardados aqui. O backup do próprio celular, se estiver ligado, pode incluir esses dados.",
  },
  {
    title: "Quem pode ver",
    text: "O app não tem senha própria: quem usar este aparelho desbloqueado vê suas medições e seus remédios. Sair da conta esconde os dados dela, mas não os protege com senha. Quem cuida do servidor também pode ver o que foi copiado para ele.",
  },
];

export function AboutSection() {
  const colors = useAppColors();
  const type = useType();
  const version = Constants.expoConfig?.version;
  return (
    <Section title="Sobre">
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
