import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

export default function AjustesLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ title: "Ajustes" }} />
      <Stack.Screen name="medications" options={{ title: "Remédios" }} />
    </Stack>
  );
}
