import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Quem chega direto a uma tela interna ainda encontra Ajustes ao voltar.
export const unstable_settings = { initialRouteName: "ajustes" };

export default function AjustesLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="ajustes" options={{ title: "Ajustes", headerShown: false }} />
      <Stack.Screen name="voce" options={{ title: "Meus dados" }} />
      <Stack.Screen name="horarios" options={{ title: "Horários de medir" }} />
      <Stack.Screen name="familia" options={{ title: "Família" }} />
      <Stack.Screen name="como-medir" options={{ title: "Como medir direito" }} />
      <Stack.Screen name="mais-opcoes" options={{ title: "Mais opções" }} />
      <Stack.Screen name="alertas" options={{ title: "Alarmes e avisos" }} />
      <Stack.Screen name="conta" options={{ title: "Mais opções" }} />
      <Stack.Screen name="copia" options={{ title: "Mais opções" }} />
      <Stack.Screen name="privacidade" options={{ title: "Mais opções" }} />
      <Stack.Screen name="saude" options={{ title: "Mais opções" }} />
      <Stack.Screen name="sobre" options={{ title: "Mais opções" }} />
      <Stack.Screen name="aparelhos" options={{ title: "Aparelhos conectados" }} />
    </Stack>
  );
}
