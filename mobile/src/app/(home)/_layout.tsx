import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

// Só Início tem index: com outro, duas abas disputariam a rota "/".
export const unstable_settings = { initialRouteName: "index" };

export default function HomeLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ title: "Início", headerShown: false }} />
      <Stack.Screen
        name="new-reading"
        options={({ route }) => {
          const params = route.params as { id?: string; editingId?: string } | undefined;
          return { title: params?.id || params?.editingId ? "Editar medição" : "Nova medição" };
        }}
      />
      <Stack.Screen name="result" options={{ title: "Resultado" }} />
      <Stack.Screen name="week" options={{ title: "Semana de medição" }} />
    </Stack>
  );
}
