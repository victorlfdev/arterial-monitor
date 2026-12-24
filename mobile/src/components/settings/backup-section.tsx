import React, { useState } from "react";
import { Text } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { confirm } from "@/lib/confirm";
import { pickBackup, shareBackup } from "@/services/backup";
import useAppStore from "@/store/useAppStore";
import { useAppColors, useType } from "@/theme";
import { errorMessage, plural } from "./format";

interface Notice { tone: "info" | "attention"; title: string; message: string }

function restored({ readings, items }: { readings: number; items: number }): Notice {
  if (!readings && !items) {
    return { tone: "info", title: "Nada novo para acrescentar", message: "O que está na cópia já estava aqui. Nada foi apagado." };
  }
  const verb = (readings || items) === 1 ? "Entrou" : "Entraram";
  const parts = [
    readings ? plural(readings, "medição", "medições") : null,
    items ? `${plural(items, "outro registro", "outros registros")}, como lembretes e doses` : null,
  ].filter(Boolean);
  return { tone: "info", title: "Cópia restaurada", message: `${verb} ${parts.join(" e ")}. Nada foi apagado.` };
}

/** Guardar tudo em um arquivo e juntar de volta, com ou sem conta. */
export function BackupSection() {
  const colors = useAppColors();
  const type = useType();
  const restoreFromBackup = useAppStore(state => state.restoreFromBackup);
  const [busy, setBusy] = useState<"export" | "restore" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const run = async (what: "export" | "restore", failed: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setNotice(null);
    try {
      await task();
    } catch (error) {
      setNotice({ tone: "attention", title: failed, message: errorMessage(error, "Tente de novo.") });
    } finally {
      setBusy(null);
    }
  };

  const restore = () => run("restore", "A cópia não foi restaurada", async () => {
    const { dataOwner, account } = useAppStore.getState();
    const content = await pickBackup();
    if (content === null) return;
    const sure = await confirm({
      title: "Restaurar esta cópia?",
      message: `O que falta aqui será acrescentado${account ? ` à conta ${account.email}` : ""}. Nada é apagado e nada fica repetido.\n\nUse só uma cópia dos seus próprios dados.`,
      confirmLabel: "Restaurar",
    });
    if (!sure) return;
    if (useAppStore.getState().dataOwner !== dataOwner) throw new Error("A conta mudou no meio do caminho. Tente de novo.");
    setNotice(restored(await restoreFromBackup(content)));
  });

  return (
    <Section title="Cópia dos dados">
      <Text style={[type.callout, { color: colors.secondaryLabel }]}>
        Guarde em um arquivo suas medições, lembretes e doses, para passar a outro aparelho ou ter de reserva.
      </Text>
      <Text style={[type.callout, { color: colors.label }]}>
        O arquivo não tem senha e contém dados da sua saúde: quem abrir consegue ler. Guarde em um lugar só seu.
      </Text>
      {notice && <Banner {...notice} />}
      <Button
        title="Exportar cópia" icon="share" variant="secondary" loading={busy === "export"} disabled={busy === "restore"}
        onPress={() => { void run("export", "A cópia não foi gerada", shareBackup); }}
      />
      <Button title="Restaurar de um arquivo" variant="ghost" loading={busy === "restore"} disabled={busy === "export"} onPress={() => { void restore(); }} />
    </Section>
  );
}
