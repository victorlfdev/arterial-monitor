import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/Icon";
import { showToast } from "@/components/ui/snackbar";
import { confirm } from "@/lib/confirm";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage } from "./format";
import { LinkRow } from "./link-row";
import { useSignIn, type SignInNotice } from "./use-sign-in";

export function AccountBlock() {
  const colors = useAppColors();
  const type = useType();
  const router = useRouter();
  const account = useAppStore(state => state.account);
  const expired = useAppStore(state => state.syncStatus === "unauthorized");
  const signOut = useAppStore(state => state.signOut);
  const countUnsent = useAppStore(state => state.countUnsent);
  const { enter, busy: entering, notice: enterNotice, clearNotice, supported } = useSignIn();
  const [leaving, setLeaving] = useState(false);
  const [leaveNotice, setLeaveNotice] = useState<SignInNotice | null>(null);
  const notice = leaveNotice ?? enterNotice;

  const leave = async () => {
    if (leaving || entering) return;
    setLeaving(true);
    setLeaveNotice(null);
    clearNotice();
    try {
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
    } catch (error) {
      setLeaveNotice({ tone: "attention", title: "Você não saiu da conta", message: errorMessage(error, "Tente de novo.") });
    } finally {
      setLeaving(false);
    }
  };

  const text = (message: string) => <Text style={[type.callout, { color: colors.secondaryLabel }]}>{message}</Text>;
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
      ) : text("Entrar é opcional. Com uma conta Google autorizada, suas medições, lembretes de remédio e doses também ficam guardados no servidor da família e aparecem em outros aparelhos seus. Você também pode deixar alguém de confiança acompanhar suas doses.")}
      {account && expired && text("Entre de novo para continuar enviando. Seus dados continuam aqui.")}
      {notice && <Banner {...notice} />}
      {canEnter && (supported
        ? <Button title={account ? "Entrar de novo com Google" : "Entrar com Google"} icon="user" variant="secondary" loading={entering} disabled={leaving} onPress={() => { setLeaveNotice(null); void enter(); }} />
        : text("O login com Google funciona só no aplicativo para Android preparado para o servidor da família."))}
      {account && (
        <LinkRow icon="lock" title="Aparelhos conectados" detail="Veja onde sua conta está aberta e encerre o que não usa mais." onPress={() => router.push("/(profile)/aparelhos")} />
      )}
      {account && <Button title="Sair" accessibilityLabel="Sair da conta" variant="ghost" loading={leaving} disabled={entering} onPress={() => { void leave(); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
  account: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  grow: { flex: 1, gap: 2 },
});
