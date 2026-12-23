import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import { choose, confirm } from "@/lib/confirm";
import { isGoogleSignInSupported } from "@/services/google";
import useAppStore, { type OwnershipAnswer, type OwnershipQuestion } from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage, plural } from "./format";

/** Só a pessoa sabe se os dados feitos sem conta são dela: a pergunta diz para quem elas vão. */
function askOwnership({ account, readings }: OwnershipQuestion): Promise<OwnershipAnswer | null> {
  const what = readings ? plural(readings, "medição feita", "medições feitas") : "lembretes e outros dados feitos";
  const one = readings === 1;
  return choose<OwnershipAnswer>({
    title: one ? "Esta medição é sua?" : readings ? "Estas medições são suas?" : "Estes dados são seus?",
    message: `Este aparelho tem ${what} sem conta.\n\nSe responder sim, ${one ? "ela vai" : "tudo vai"} para a conta ${account.email}${readings ? ", junto com lembretes, doses e nome" : ""}.\n\n` +
      `Se for de outra pessoa, responda não: ${one ? "ela continua" : "tudo continua"} neste aparelho, fora da sua conta.`,
    options: [{ label: "Não", value: "other" }, { label: "Sim", value: "mine" }],
  });
}

export function AccountBlock() {
  const colors = useAppColors();
  const type = useType();
  const account = useAppStore(state => state.account);
  const expired = useAppStore(state => state.syncStatus === "unauthorized");
  const signIn = useAppStore(state => state.signIn);
  const signOut = useAppStore(state => state.signOut);
  const countUnsent = useAppStore(state => state.countUnsent);
  const [busy, setBusy] = useState<"in" | "out" | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "attention"; title: string; message: string } | null>(null);

  const run = async (what: "in" | "out", failed: string, task: () => Promise<void>) => {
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

  const enter = () => run("in", "Você não entrou na conta", async () => {
    const result = await signIn(askOwnership);
    if (!result) return;
    showToast({ message: `Você entrou como ${result.account.email}.` });
    const left = result.guestReadings;
    if (left) {
      setNotice({
        tone: "info",
        title: left === 1 ? "Há 1 medição fora da conta" : `Há ${left} medições fora da conta`,
        message: `${left === 1 ? "Ela foi feita" : "Elas foram feitas"} neste aparelho sem conta e ${left === 1 ? "continua guardada" : "continuam guardadas"} aqui. Para ver, saia da conta.`,
      });
    }
  });

  const leave = () => run("out", "Você não saiu da conta", async () => {
    const unsent = await countUnsent();
    const waiting = unsent === 0 ? "" : unsent === 1
      ? "1 alteração ainda não foi enviada ao servidor. Ela será enviada quando você entrar de novo neste aparelho.\n\n"
      : `${unsent} alterações ainda não foram enviadas ao servidor. Elas serão enviadas quando você entrar de novo neste aparelho.\n\n`;
    const sure = await confirm({
      title: "Sair da conta?",
      message: `${waiting}Suas medições e lembretes não são apagados: ficam guardados neste aparelho e reaparecem quando você entrar de novo com ${account?.email}. Até lá, os lembretes de remédio desta conta não tocam aqui.`,
      confirmLabel: "Sair",
    });
    if (!sure) return;
    await signOut();
    showToast({ message: "Você saiu da conta." });
  });

  const text = (message: string) => <Text style={[type.callout, { color: colors.secondaryLabel }]}>{message}</Text>;
  const supported = isGoogleSignInSupported();
  const canEnter = !account || expired;

  return (
    <View style={styles.block}>
      {account ? (
        <View accessible style={styles.account}>
          <Icon name="user" size={24} color={colors.secondaryLabel} />
          <View style={styles.grow}>
            <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Conta</Text>
            <Text style={[type.body, { color: colors.label }]}>{account.email}</Text>
          </View>
        </View>
      ) : text("Entrar é opcional. Com uma conta Google autorizada, suas medições, lembretes de remédio e doses também ficam guardados no servidor da família e aparecem em outros aparelhos seus.")}
      {account && expired && text("Entre de novo para continuar enviando. Seus dados continuam aqui.")}
      {notice && <Banner {...notice} />}
      {canEnter && (supported
        ? <Button title={account ? "Entrar de novo com Google" : "Entrar com Google"} icon="user" variant="secondary" loading={busy === "in"} disabled={busy === "out"} onPress={() => { void enter(); }} />
        : text("O login com Google funciona só no aplicativo para Android preparado para o servidor da família."))}
      {account && <Button title="Sair" accessibilityLabel="Sair da conta" variant="ghost" loading={busy === "out"} disabled={busy === "in"} onPress={() => { void leave(); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
  account: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  grow: { flex: 1, gap: 2 },
});
