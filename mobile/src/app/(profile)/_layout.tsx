import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Quem chega direto a uma tela interna ainda encontra Ajustes ao voltar.
export const unstable_settings = { initialRouteName: "ajustes" };

export default function AjustesLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="ajustes" options={{ title: "Ajustes" }} />
      <Stack.Screen name="medications" options={{ title: "Remédios" }} />
      <Stack.Screen
        name="reminder"
        options={({ route }) => ({ title: (route.params as { id?: string } | undefined)?.id ? "Editar lembrete" : "Novo lembrete" })}
      />
    </Stack>
  );
}
