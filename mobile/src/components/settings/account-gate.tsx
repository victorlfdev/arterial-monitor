import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { useSignIn } from "./use-sign-in";

/** Telas que só existem com uma conta aberta. O conteúdo é refeito quando os dados passam a ser de outra pessoa. */
export function AccountGate({ why, children }: { why: string; children: React.ReactNode }) {
  const colors = useAppColors();
  const type = useType();
  const account = useAppStore(state => state.account);
  const expired = useAppStore(state => state.syncStatus === "unauthorized");
  const owner = useAppStore(state => state.dataOwner);
  const { enter, busy, notice, supported } = useSignIn();
  return (
    <>
      {notice && <Banner {...notice} />}
      {account && !expired ? <React.Fragment key={owner}>{children}</React.Fragment> : (
        <View style={styles.block}>
          <Text style={[type.body, { color: colors.label }]}>{why}</Text>
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            {!supported ? "O login com Google funciona só no aplicativo para Android preparado para o servidor da família."
              : account ? `Entre de novo com ${account.email} para continuar.`
              : "É preciso entrar com uma conta Google autorizada no servidor da família. O resto do app funciona sem conta."}
          </Text>
          {supported && <Button title={account ? "Entrar de novo com Google" : "Entrar com Google"} icon="user" loading={busy} onPress={() => { void enter(); }} />}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({ block: { gap: spacing.lg } });
