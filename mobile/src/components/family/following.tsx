import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { showToast } from "@/components/ui/snackbar";
import { errorMessage } from "@/components/settings/format";
import { confirm } from "@/lib/confirm";
import { acceptInvite, removeFamilyLink } from "@/services/family";
import { spacing, useAppColors, useType } from "@/theme";
import type { FamilyLink } from "@/types";
import { nameOf } from "./person";
import { SummaryCard } from "./summary-card";
import { WatchSwitch } from "./watch-switch";

function Invite({ link, onChanged }: { link: FamilyLink; onChanged: () => Promise<void> }) {
  const colors = useAppColors();
  const type = useType();
  const [busy, setBusy] = useState<"accept" | "refuse" | null>(null);
  const name = nameOf(link);

  const answer = async (what: "accept" | "refuse") => {
    if (busy) return;
    setBusy(what);
    try {
      if (what === "accept") {
        await acceptInvite(link.id);
      } else {
        const sure = await confirm({ title: "Recusar o convite?", message: `Para acompanhar depois, ${name} precisa convidar você de novo.`, confirmLabel: "Recusar" });
        if (!sure) return;
        await removeFamilyLink(link.id);
      }
      showToast({ message: what === "accept" ? `Agora você acompanha ${name}.` : "Convite recusado." });
    } catch (reason) {
      showToast({ type: "error", message: errorMessage(reason, "Não foi possível responder. Tente de novo.") });
    } finally {
      await onChanged(); // Mesmo com erro: o convite pode ter sido cancelado.
      setBusy(null);
    }
  };

  return (
    <Card style={styles.card}>
      <View accessible style={styles.text}>
        <Text style={[type.headline, { color: colors.label }]}>Convite de {name}</Text>
        {link.name ? <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{link.email}</Text> : null}
        <Text style={[type.callout, { color: colors.label }]}>
          Se aceitar, você vê as doses que essa pessoa marcou e quando ela mediu a pressão{link.shareReadings ? ", com os valores" : ""}. Remédios tomados só se necessário não são compartilhados. Ela vê seu nome e e-mail, e nada das suas medições.
        </Text>
      </View>
      <Button title="Aceitar" accessibilityLabel={`Aceitar o convite de ${name}`} loading={busy === "accept"} disabled={busy === "refuse"} onPress={() => { void answer("accept"); }} />
      <Button title="Recusar" accessibilityLabel={`Recusar o convite de ${name}`} variant="secondary" loading={busy === "refuse"} disabled={busy === "accept"} onPress={() => { void answer("refuse"); }} />
    </Card>
  );
}

/** As pessoas que quem usa este aparelho acompanha, e os convites que recebeu. */
export function Following({ links, onChanged }: { links: FamilyLink[]; onChanged: () => Promise<void> }) {
  const colors = useAppColors();
  const type = useType();
  const accepted = links.filter(link => link.status === "accepted");

  const stop = async (link: FamilyLink) => {
    const sure = await confirm({
      title: `Parar de acompanhar ${nameOf(link)}?`, message: "Para voltar, essa pessoa precisa convidar você de novo.", confirmLabel: "Parar", destructive: true,
    });
    if (!sure) return;
    try {
      await removeFamilyLink(link.id);
      showToast({ message: `Você não acompanha mais ${nameOf(link)}.` });
    } catch (reason) {
      showToast({ type: "error", message: errorMessage(reason, "Não foi possível parar de acompanhar. Tente de novo.") });
    }
    await onChanged();
  };

  return (
    <Section title="Quem eu acompanho">
      <View style={styles.list}>
        {links.length === 0 && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            Ninguém por enquanto. Para acompanhar alguém, essa pessoa precisa convidar você, no app dela, com o e-mail da sua conta.
          </Text>
        )}
        {links.filter(link => link.status === "pending").map(link => <Invite key={link.id} link={link} onChanged={onChanged} />)}
        {accepted.map(link => <SummaryCard key={link.id} link={link} onStop={() => stop(link)} />)}
        <WatchSwitch needed={accepted.length > 0} />
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.lg },
  card: { gap: spacing.md },
  text: { gap: spacing.xs },
});
