import React from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useClock } from "@/components/home/use-clock";
import { LinkRow } from "@/components/settings/link-row";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import useAppStore from "@/store/useAppStore";
import { spacing } from "@/theme";
import { AsNeededCard } from "./as-needed-card";

/** Os remédios tomados só se necessário, na aba Remédios. Sem nenhum, é só uma linha para adicionar. */
export function AsNeededSection() {
  const router = useRouter();
  const now = useClock();
  const owner = useAppStore(state => state.dataOwner);
  const medications = useAppStore(state => state.asNeeded);
  const add = () => router.push("/(remedios)/se-necessario");

  if (!medications.length) {
    return <LinkRow icon="add" title="Adicionar remédio se necessário" detail="Sem horário: você marca quando tomar" onPress={add} />;
  }
  return (
    <Section title="Se necessário">
      <View style={styles.list}>
        {medications.map(medication => (
          <AsNeededCard
            key={`${owner}-${medication.key}`} medication={medication} now={now}
            onEdit={() => router.push({ pathname: "/(remedios)/se-necessario", params: { id: medication.key } })}
          />
        ))}
        <Button title="Adicionar remédio se necessário" icon="add" variant="ghost" onPress={add} />
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({ list: { gap: spacing.md } });
