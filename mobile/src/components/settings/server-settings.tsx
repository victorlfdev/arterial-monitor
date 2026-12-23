import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { showToast } from "@/components/ui/snackbar";
import { defaultServerUrl, getServerUrl, isInsecureUrl, normalizeServerUrl, resetServerUrl, setServerUrl } from "@/constants/server";
import { readSession } from "@/services/session";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage } from "./format";
import { testServer } from "./server-connection";

/** Com uma conta, vale o endereço em que ela entrou, mesmo que o padrão do app tenha mudado depois. */
async function readActive(): Promise<string> {
  const session = await readSession().catch(() => null);
  return session?.url ?? getServerUrl().catch(() => "");
}

export function ServerSettings() {
  const colors = useAppColors();
  const type = useType();
  const signedIn = useAppStore(state => state.account !== null);
  const [active, setActive] = useState<string | null>(null);
  /** null = só mostrando o que está em uso. */
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Muda ao cancelar, sair da tela ou trocar de conta: um teste demorado não pode salvar depois disso. */
  const attempt = useRef(0);
  const invalidate = useCallback(() => { attempt.current++; }, []);

  const close = useCallback(() => {
    invalidate();
    setDraft(null);
    setInvalid(false);
    setFailure(null);
    setBusy(false);
  }, [invalidate]);

  useEffect(() => {
    void readActive().then(setActive);
    return invalidate;
  }, [signedIn, invalidate]);

  const finish = async (message: string) => {
    setActive(await readActive());
    close();
    showToast({ message });
  };

  const save = async (skipTest: boolean) => {
    if (draft === null || busy) return;
    let url: string;
    try {
      url = normalizeServerUrl(draft);
    } catch {
      setInvalid(true);
      return;
    }
    const current = ++attempt.current;
    setBusy(true);
    setFailure(null);
    try {
      const problem = skipTest ? null : await testServer(url);
      if (current !== attempt.current) return;
      if (problem) {
        setFailure(problem);
        return;
      }
      await setServerUrl(url);
      await finish(skipTest ? "Servidor salvo, sem testar a conexão." : "Conexão testada e servidor salvo.");
    } catch (error) {
      setFailure(errorMessage(error, "Não foi possível salvar o servidor."));
    } finally {
      if (current === attempt.current) setBusy(false);
    }
  };

  const restore = async () => {
    try {
      await resetServerUrl();
      await finish("Endereço padrão restaurado.");
    } catch (error) {
      showToast({ type: "error", message: errorMessage(error, "Não foi possível restaurar o endereço padrão.") });
    }
  };

  if (active === null) return null;
  const warning = isInsecureUrl(draft === null ? active : normalizedOr(draft)) && (
    <Banner
      tone="attention"
      title="Conexão sem criptografia"
      message="Este endereço começa com http:// e parece estar na internet. Outras pessoas poderiam ler suas medições no caminho, então não dá para entrar na conta por ele. Use https:// ou o Tailscale."
    />
  );

  if (signedIn || draft === null) {
    return (
      <View style={styles.block}>
        <View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Endereço</Text>
          <Text selectable style={[type.callout, { color: colors.label }]}>{active || "O endereço salvo não é válido"}</Text>
        </View>
        {warning}
        {signedIn ? (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>Para trocar de servidor, saia da conta antes.</Text>
        ) : (
          <>
            <Button title="Alterar servidor" icon="edit" variant="secondary" onPress={() => setDraft(active)} />
            {active !== defaultServerUrl() && <Button title="Restaurar endereço padrão" variant="ghost" onPress={() => { void restore(); }} />}
          </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.block}>
      <Field
        label="Endereço do servidor"
        value={draft}
        onChangeText={url => { setDraft(url); setInvalid(false); setFailure(null); }}
        error={invalid ? "Endereço inválido. Exemplo: https://pressao.example.com" : undefined}
        hint="Peça a quem instalou o servidor."
        placeholder="https://pressao.example.com"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode="url"
        editable={!busy}
      />
      {warning}
      {failure && (
        <Banner tone="attention" title="Nada foi salvo" message={failure}>
          <Button title="Salvar mesmo assim" variant="ghost" onPress={() => { void save(true); }} />
        </Banner>
      )}
      <Button title="Testar e salvar" loading={busy} onPress={() => { void save(false); }} />
      <Button title="Cancelar" variant="secondary" onPress={close} />
    </View>
  );
}

function normalizedOr(value: string): string {
  try {
    return normalizeServerUrl(value);
  } catch {
    return value;
  }
}

const styles = StyleSheet.create({ block: { gap: spacing.lg, paddingBottom: spacing.sm } });
