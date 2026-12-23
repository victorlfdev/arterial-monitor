import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Quem chega direto ao relatório ainda encontra o Histórico ao voltar.
export const unstable_settings = { initialRouteName: "index" };

export default function HistoricoLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ title: "Histórico" }} />
      <Stack.Screen name="report" options={{ title: "Relatório" }} />
    </Stack>
  );
}
