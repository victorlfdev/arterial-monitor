import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Quem chega direto a um remédio ainda encontra a lista ao voltar.
export const unstable_settings = { initialRouteName: "remedios" };

export default function RemediosLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="remedios" options={{ title: "Remédios", headerShown: false }} />
      <Stack.Screen
        name="remedio"
        options={({ route }) => ({ title: (route.params as { id?: string } | undefined)?.id ? "Editar remédio" : "Novo remédio" })}
      />
      <Stack.Screen name="doses" options={{ title: "Doses dos últimos dias" }} />
      <Stack.Screen
        name="se-necessario"
        options={({ route }) => ({ title: (route.params as { id?: string } | undefined)?.id ? "Editar remédio" : "Novo remédio se necessário" })}
      />
    </Stack>
  );
}
