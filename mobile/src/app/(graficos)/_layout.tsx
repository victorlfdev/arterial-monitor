import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Quem chega direto a uma tela interna ainda encontra o Histórico ao voltar.
export const unstable_settings = { initialRouteName: "historico" };

export default function HistoricoLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="historico" options={{ title: "Histórico", headerShown: false }} />
      <Stack.Screen name="medicao" options={{ title: "Medição" }} />
      <Stack.Screen name="editar-medicao" options={{ title: "Editar medição" }} />
      <Stack.Screen name="report" options={{ title: "Relatório" }} />
      <Stack.Screen name="conquistas" options={{ title: "Conquistas" }} />
    </Stack>
  );
}
