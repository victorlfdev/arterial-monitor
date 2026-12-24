import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import { shareBackup } from "@/services/backup";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import type { Account } from "@/types";
import { errorMessage } from "./format";

const GONE = [
  "suas medições, lembretes, doses e o resto dos seus dados no servidor, e as cópias de segurança deles que ficam lá;",
  "os dados desta conta neste aparelho, inclusive o que ainda não foi enviado, e os avisos dela;",
  "o acesso de quem acompanha você, e o seu a quem você acompanha.",
];
const LEFT = [
  "seu e-mail em cópias antigas do servidor, até quem cuida dele apagar;",
  "os dados guardados em outros aparelhos onde você usou esta conta, até alguém apagar o app de lá;",
  "relatórios e cópias que você já compartilhou, e o que foi gravado no app de saúde do celular.",
];

const normalize = (email: string) => email.trim().toLowerCase();

export function DeleteAccount({ account }: { account: Account }) {
  const colors = useAppColors();
  const type = useType();
  const expired = useAppStore(state => state.syncStatus === "unauthorized");
  const deleteAccount = useAppStore(state => state.deleteAccount);
  const eraseFromDevice = useAppStore(state => state.eraseFromDevice);
  const [email, setEmail] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null);

  const run = async (what: "export" | "delete", failed: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setFailure(null);
    try {
      await task();
    } catch (error) {
      setFailure({ title: failed, message: errorMessage(error, "Tente de novo.") });
    } finally {
      setBusy(null);
    }
  };

  const erase = () => {
    if (normalize(email) !== normalize(account.email)) {
      setMismatch(true);
      return;
    }
    void run("delete", "A exclusão não terminou", async () => {
      const sure = await confirm({
        title: "Excluir a conta para sempre?",
        message: `A conta ${account.email} e os dados dela serão apagados do servidor e deste aparelho. Não dá para desfazer.`,
        confirmLabel: "Excluir",
        destructive: true,
      });
      if (!sure) return;
      await deleteAccount();
      showToast({ message: "Conta excluída." });
    });
  };

  const eraseHere = () => run("delete", "Os dados não foram apagados", async () => {
    const sure = await confirm({
      title: "Apagar os dados deste aparelho?",
      message: `As medições, os lembretes e as doses de ${account.email} saem deste aparelho, inclusive o que ainda não foi enviado. O que estiver no servidor continua lá. Não dá para desfazer.`,
      confirmLabel: "Apagar",
      destructive: true,
    });
    if (!sure) return;
    await eraseFromDevice();
    showToast({ message: "Dados apagados deste aparelho." });
  });

  const list = (title: string, items: string[]) => (
    <View style={styles.list}>
      <Text accessibilityRole="header" style={[type.subhead, { color: colors.label }]}>{title}</Text>
      {items.map(item => <Text key={item} style={[type.callout, { color: colors.label }]}>• {item}</Text>)}
    </View>
  );

  return (
    <View style={styles.block}>
      {list("O que some, sem volta:", GONE)}
      {list("O que pode restar:", LEFT)}
      <Text style={[type.callout, { color: colors.secondaryLabel }]}>
        Sua conta do Google não muda. Para continuar com seus dados sem conta, exporte uma cópia antes e restaure depois. O arquivo não tem senha.
      </Text>
      {failure && <Banner tone="attention" {...failure} />}
      <Button
        title="Exportar uma cópia antes" icon="share" variant="secondary" loading={busy === "export"} disabled={busy === "delete"}
        onPress={() => { void run("export", "A cópia não foi gerada", shareBackup); }}
      />
      {expired ? (
        <>
          <Text style={[type.callout, { color: colors.label }]}>
            Para excluir do servidor, entre de novo na conta: ele precisa saber que é você. Se a conta já foi excluída, apague só o que ficou neste aparelho.
          </Text>
          <Button title="Apagar só deste aparelho" icon="trash" variant="danger" loading={busy === "delete"} disabled={busy === "export"} onPress={eraseHere} />
        </>
      ) : (
        <>
          <Field
            label="Para confirmar, digite o e-mail da conta"
            value={email}
            onChangeText={text => { setEmail(text); setMismatch(false); }}
            hint={account.email}
            error={mismatch ? `O e-mail não é igual ao da conta: ${account.email}` : undefined}
            inputMode="email"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            editable={busy !== "delete"}
          />
          <Button title="Excluir minha conta" icon="trash" variant="danger" loading={busy === "delete"} disabled={busy === "export"} onPress={erase} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.lg, paddingBottom: spacing.sm },
  list: { gap: spacing.xs },
});
