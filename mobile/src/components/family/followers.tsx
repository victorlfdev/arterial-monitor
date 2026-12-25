import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { SwitchRow } from "@/components/ui/switch-row";
import { errorMessage } from "@/components/settings/format";
import { confirm } from "@/lib/confirm";
import { changeShares, inviteToFollowMe, removeFamilyLink, type FamilyShares } from "@/services/family";
import { spacing, useAppColors, useType } from "@/theme";
import type { FamilyLink } from "@/types";
import { nameOf } from "./person";

const PRIVATE: FamilyShares = { shareNames: false, shareReadings: false };

/** O horário da última medição vai sempre, mesmo sem os valores: a pessoa precisa saber antes de aceitar. */
const ALWAYS = "os horários dos seus remédios, as doses que você marcou como tomadas ou puladas nos últimos dias e quando foi sua última medição";
const NEVER = "Motivos, sintomas, observações e os remédios que você toma só se necessário nunca são mostrados.";

function ShareSwitches({ shares, disabled, onChange }: { shares: FamilyShares; disabled: boolean; onChange: (change: Partial<FamilyShares>) => void }) {
  return (
    <View>
      <SwitchRow
        label="Mostrar o nome dos remédios" description="Desligado, aparece só “Remédio” e o horário."
        value={shares.shareNames} disabled={disabled} onValueChange={shareNames => onChange({ shareNames })}
      />
      <SwitchRow
        label="Mostrar os valores da última medição" description="Desligado, aparece só quando você mediu."
        value={shares.shareReadings} disabled={disabled} onValueChange={shareReadings => onChange({ shareReadings })}
      />
    </View>
  );
}

function InviteForm({ links, onDone, onCancel }: { links: FamilyLink[]; onDone: () => Promise<void>; onCancel: () => void }) {
  const colors = useAppColors();
  const type = useType();
  const [email, setEmail] = useState("");
  const [shares, setShares] = useState(PRIVATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invite = async () => {
    if (busy) return;
    const address = email.trim().toLowerCase();
    if (!address) return setError("Digite o e-mail da pessoa.");
    if (links.some(link => link.email.toLowerCase() === address)) return setError("Você já convidou esta pessoa. Mude o que ela vê na lista acima.");
    setBusy(true);
    setError(null);
    try {
      const extras = [shares.shareNames ? "o nome dos remédios" : null, shares.shareReadings ? "os valores da última medição" : null].filter(Boolean);
      const sure = await confirm({
        title: "Deixar esta pessoa acompanhar você?",
        message: `${address} vai ver seu nome e e-mail, ${ALWAYS}${extras.length ? `. Também vai ver ${extras.join(" e ")}` : ""}.\n\n${NEVER} Você pode parar quando quiser.`,
        confirmLabel: "Concordo e convido",
      });
      if (!sure) return;
      const link = await inviteToFollowMe(address, shares);
      // Já convidada em outro aparelho: o servidor mantém o que valia, e a pessoa acabou de concordar com outra coisa.
      if (link.shareNames !== shares.shareNames || link.shareReadings !== shares.shareReadings) await changeShares(link.id, shares);
      showToast({ message: "Convite criado. Avise a pessoa: ele aparece no app dela, em Ajustes, Família." });
      await onDone();
    } catch (reason) {
      setError(errorMessage(reason, "Não foi possível convidar. Tente de novo."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <Field
        label="E-mail da conta Google da pessoa"
        value={email}
        onChangeText={text => { setEmail(text); setError(null); }}
        hint="Quem cuida do servidor precisa ter autorizado este e-mail."
        error={error}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        editable={!busy}
      />
      <Text style={[type.callout, { color: colors.label }]}>A pessoa vai ver seu nome e e-mail, {ALWAYS}. {NEVER}</Text>
      <ShareSwitches shares={shares} disabled={busy} onChange={change => setShares(current => ({ ...current, ...change }))} />
      <Button title="Convidar" loading={busy} onPress={() => { void invite(); }} />
      <Button title="Cancelar" variant="secondary" disabled={busy} onPress={onCancel} />
    </View>
  );
}

function Follower({ link, onChanged }: { link: FamilyLink; onChanged: () => Promise<void> }) {
  const colors = useAppColors();
  const type = useType();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = nameOf(link);
  const pending = link.status === "pending";

  const run = async (fallback: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(errorMessage(reason, fallback));
    } finally {
      setBusy(false);
    }
  };

  const change = (shares: Partial<FamilyShares>) => run("Não foi possível mudar. Tente de novo.", async () => {
    await changeShares(link.id, shares);
    await onChanged();
  });
  const stop = () => run("Não foi possível parar. Tente de novo.", async () => {
    const sure = await confirm({
      title: pending ? "Cancelar o convite?" : "Parar de compartilhar?",
      message: pending ? `${name} não vai mais poder aceitar.` : `${name} deixa de ver suas doses e medições na hora. Para voltar, será preciso convidar de novo.`,
      confirmLabel: pending ? "Cancelar convite" : "Parar",
      destructive: true,
    });
    if (!sure) return;
    await removeFamilyLink(link.id);
    showToast({ message: pending ? "Convite cancelado." : `${name} não acompanha mais você.` });
    await onChanged();
  });

  return (
    <Card style={styles.card}>
      <View accessible style={styles.text}>
        <Text style={[type.headline, { color: colors.label }]}>{name}</Text>
        {link.name ? <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{link.email}</Text> : null}
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>{pending ? "Convite esperando resposta. A pessoa aceita no app dela, em Ajustes, Família." : "Acompanha você."}</Text>
      </View>
      <ShareSwitches shares={link} disabled={busy} onChange={shares => { void change(shares); }} />
      {error && <Text accessibilityRole="alert" style={[type.callout, { color: colors.danger.text }]}>{error}</Text>}
      <Button
        title={pending ? "Cancelar convite" : "Parar de compartilhar"} accessibilityLabel={`${pending ? "Cancelar o convite para" : "Parar de compartilhar com"} ${name}`}
        variant="danger" disabled={busy} onPress={() => { void stop(); }}
      />
    </Card>
  );
}

/** As pessoas que veem os dados de quem usa este aparelho. */
export function Followers({ links, onChanged }: { links: FamilyLink[]; onChanged: () => Promise<void> }) {
  const colors = useAppColors();
  const type = useType();
  const [inviting, setInviting] = useState(false);
  return (
    <Section title="Quem me acompanha">
      <View style={styles.list}>
        {links.length === 0 && !inviting && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            Ninguém por enquanto. Você pode convidar alguém de confiança para ver, no celular dessa pessoa, as doses que você marcou. Só você decide quem.
          </Text>
        )}
        {links.map(link => <Follower key={link.id} link={link} onChanged={onChanged} />)}
        {inviting
          ? <InviteForm links={links} onCancel={() => setInviting(false)} onDone={async () => { setInviting(false); await onChanged(); }} />
          : <Button title="Convidar alguém" icon="add" variant="secondary" onPress={() => setInviting(true)} />}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.lg },
  form: { gap: spacing.lg },
  card: { gap: spacing.md },
  text: { gap: 2 },
});
