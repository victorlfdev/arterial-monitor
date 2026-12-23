import React, { useState } from "react";
import { View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import type { MonitorReading } from "@/lib/ocr";
import { readMonitor } from "@/services/ocr";
import { spacing } from "@/theme";

/** Preenche os campos a partir de uma foto do visor. Quem confere e salva é a pessoa. */
export function MonitorCamera({ onRead }: { onRead: (reading: MonitorReading) => void }) {
  const [busy, setBusy] = useState<"camera" | "library" | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "attention"; title: string; message: string } | null>(null);

  const read = async (source: "camera" | "library") => {
    if (busy) return;
    setBusy(source);
    try {
      const reading = await readMonitor(source);
      if (!reading) return;
      const found = [reading.systolic, reading.diastolic, reading.heartRate].filter(value => value !== null).length;
      // Sem nenhum número lido, o que a pessoa já digitou continua no lugar.
      if (found) onRead(reading);
      setNotice(!found
        ? { tone: "attention", title: "Não foi possível ler o visor", message: "Digite os números ou tente outra foto, de perto e sem reflexo." }
        : {
          tone: "attention", title: "Confira os números antes de salvar",
          message: found === 3 ? "Compare com o visor do aparelho." : "Alguns números não foram lidos. Digite os que faltam.",
        });
    } catch (error) {
      setNotice({ tone: "attention", title: "Não foi possível ler o visor", message: (error as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Button title="Ler visor com a câmera" icon="camera" variant="secondary" loading={busy === "camera"} disabled={busy === "library"} onPress={() => read("camera")} />
      <Button title="Usar uma foto" icon="photo" variant="ghost" loading={busy === "library"} disabled={busy === "camera"} onPress={() => read("library")} />
      {notice && <Banner {...notice} />}
    </View>
  );
}
