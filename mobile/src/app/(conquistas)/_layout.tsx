import { Stack } from "expo-router/stack";
import { useStackOptions } from "@/components/use-stack-options";

export default function ConquistasLayout() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="conquistas" options={{ title: "Conquistas" }} />
    </Stack>
  );
}
