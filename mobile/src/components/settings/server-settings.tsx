import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { showToast } from "@/components/ui/snackbar";
import {
  defaultServerUrl, getServerToken, getServerUrl, normalizeServerUrl, resetServerUrl, setServerToken, setServerUrl,
} from "@/constants/server";
import { confirm } from "@/lib/confirm";
import useAppStore from "@/store/useAppStore";
import { spacing, useAppColors, useType } from "@/theme";
import { errorMessage, plural } from "./format";
import { isInsecureUrl, testConnection } from "./server-connection";

interface Server { url: string; token: string }

async function readActive(): Promise<Server> {
  const [url, token] = await Promise.all([getServerUrl().catch(() => ""), getServerToken().catch(() => null)]);
  return { url, token: token ?? "" };
}

/** Trocar de servidor manda as medições para outro lugar: só com um sim explícito. */
function confirmMove(url: string, extra = ""): Promise<boolean> {
  const count = useAppStore.getState().readings.length;
  const what = count === 0 ? "As próximas medições deste aparelho serão enviadas"
    : count === 1 ? "A medição deste aparelho será enviada"
      : `As ${plural(count, "medição", "medições")} deste aparelho serão enviadas`;
  return confirm({
    title: "Trocar de servidor?",
    message: `${what} para ${url}, e as que estiverem lá virão para cá. Continue só se confiar neste servidor.${extra}`,
    confirmLabel: "Trocar servidor",
  });
}

export function ServerSettings() {
  const colors = useAppColors();
  const type = useType();
  const [active, setActive] = useState<Server | null>(null);
  /** null = só mostrando o que está em uso. */
  const [draft, setDraft] = useState<Server | null>(null);
  const [errors, setErrors] = useState<{ url?: string; token?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Muda ao cancelar ou sair da tela: um teste demorado não pode salvar depois disso. */
  const attempt = useRef(0);
  const invalidate = useCallback(() => { attempt.current++; }, []);

  useEffect(() => {
    void readActive().then(setActive);
    return invalidate;
  }, [invalidate]);

  const close = useCallback(() => {
    invalidate();
    setDraft(null);
    setErrors({});
    setFailure(null);
    setVisible(false);
    setBusy(false);
  }, [invalidate]);

  const change = (part: Partial<Server>) => {
    setDraft(current => current && { ...current, ...part });
    setErrors({});
    setFailure(null);
  };

  const finish = async (message: string) => {
    setActive(await readActive());
    close();
    showToast({ message });
    void useAppStore.getState().fetchReadings();
  };

  const save = async (skipTest: boolean) => {
    if (!draft || !active || busy) return;
    const token = draft.token.trim();
    let url: string;
    try {
      url = normalizeServerUrl(draft.url);
    } catch {
      setErrors({ url: "Endereço inválido. Exemplo: http://192.168.0.10:3001" });
      return;
    }
    if (token && !/^[\x21-\x7e]+$/.test(token)) {
      setErrors({ token: "O código não pode ter espaços nem acentos." });
      return;
    }
    const moved = url !== active.url;

    const current = ++attempt.current;
    setBusy(true);
    setFailure(null);
    try {
      const problem = skipTest ? null : await testConnection({ url, token: token || null });
      if (current !== attempt.current) return;
      if (problem) {
        setFailure(problem);
        return;
      }
      if (moved && !await confirmMove(url)) return;
      if (current !== attempt.current) return;
      // Um sync no meio da troca não pode levar o código de um servidor ao outro.
      if (moved) await setServerToken(null);
      await setServerUrl(url);
      await setServerToken(token || null);
      await finish(skipTest ? "Servidor salvo, sem testar a conexão." : "Conexão testada e servidor salvo.");
    } catch (error) {
      setActive(await readActive());
      setFailure(errorMessage(error, "Não foi possível salvar o servidor."));
    } finally {
      if (current === attempt.current) setBusy(false);
    }
  };

  const restore = async () => {
    if (busy) return;
    if (!await confirmMove(defaultServerUrl(), active?.token ? " O código de acesso salvo será apagado." : "")) return;
    try {
      // O código é do servidor atual; não deve ser apresentado a outro.
      await setServerToken(null);
      await resetServerUrl();
      await finish("Endereço padrão restaurado.");
    } catch (error) {
      setActive(await readActive());
      showToast({ type: "error", message: errorMessage(error, "Não foi possível restaurar o endereço padrão.") });
    }
  };

  if (!active) return null;
  const shownUrl = draft ? normalizedOr(draft.url) : active.url;
  const warning = isInsecureUrl(shownUrl) && (
    <Banner
      tone="attention"
      title="Conexão sem criptografia"
      message="Este endereço começa com http:// e parece estar na internet. Outras pessoas poderiam ler suas medições no caminho. Prefira https:// ou o Tailscale."
    />
  );

  if (!draft) {
    return (
      <View style={styles.block}>
        <View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Endereço</Text>
          <Text selectable style={[type.callout, { color: colors.label }]}>{active.url || "O endereço salvo não é válido"}</Text>
        </View>
        <View>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Código de acesso</Text>
          <Text style={[type.callout, { color: colors.label }]}>{active.token ? "Salvo neste aparelho" : "Nenhum"}</Text>
        </View>
        {warning}
        <Button title="Alterar servidor" icon="edit" variant="secondary" onPress={() => setDraft(active)} />
        {active.url !== defaultServerUrl() && <Button title="Restaurar endereço padrão" variant="ghost" onPress={restore} />}
      </View>
    );
  }

  const reusedToken = !!active.token && draft.token === active.token && shownUrl !== active.url;
  return (
    <View style={styles.block}>
      <Field
        label="Endereço do servidor"
        value={draft.url}
        onChangeText={url => change({ url })}
        error={errors.url}
        hint="Peça a quem instalou o servidor."
        placeholder="http://192.168.0.10:3001"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode="url"
        editable={!busy}
      />
      <Field
        label="Código de acesso"
        value={draft.token}
        onChangeText={token => change({ token })}
        error={errors.token}
        hint={reusedToken ? "Este é o código do servidor atual. Troque se o novo usar outro." : "Deixe vazio se o servidor não pede código."}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        editable={!busy}
      />
      <Button
        title={visible ? "Esconder código" : "Mostrar código"}
        variant="ghost"
        style={styles.start}
        onPress={() => setVisible(value => !value)}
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

const styles = StyleSheet.create({
  block: { gap: spacing.lg, paddingBottom: spacing.sm },
  start: { alignSelf: "flex-start", marginTop: -spacing.sm },
});
