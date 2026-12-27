import React from "react";
import { useRouter } from "expo-router";
import { nameOf } from "@/components/family/person";
import { formatWhen, plural } from "@/components/settings/format";
import { LinkCard } from "@/components/settings/link-card";
import { useServerData } from "@/components/settings/use-server-data";
import { Section } from "@/components/ui/section";
import { dosesToday } from "@/lib/family-day";
import { getFamilySummary, listFamily } from "@/services/family";
import useAppStore from "@/store/useAppStore";
import type { FamilyLink, FamilySummary } from "@/types";

interface Followed { link: FamilyLink; /** null = não deu para ler agora */ summary: FamilySummary | null }

async function loadFollowed(): Promise<Followed[]> {
  const { following } = await listFamily();
  return Promise.all(following.filter(link => link.status === "accepted").map(async link => ({ link, summary: await getFamilySummary(link.id).catch(() => null) })));
}

/** "Sem marcação" é dito assim, e nunca como "não tomou". */
function describe(summary: FamilySummary | null, stale: boolean, now: Date): string {
  if (!summary) return "Não foi possível ver as doses agora.";
  const updated = formatWhen(summary.updatedAt);
  if (!updated) return "Ainda não há doses nem medições no servidor.";
  const doses = dosesToday(summary, now);
  const count = (status: (typeof doses)[number]["status"]) => doses.filter(dose => dose.status === status).length;
  const [taken, skipped, unmarked] = [count("taken"), count("skipped"), count("unmarked")];
  const text = !doses.length ? "Nenhuma dose prevista para hoje" : [
    `Marcou que tomou ${taken} de ${plural(doses.length, "dose", "doses")} de hoje`,
    skipped && `pulou ${skipped}`,
    unmarked && `${unmarked} sem marcação`,
  ].filter(Boolean).join(", ");
  return `${text}. Atualizado ${updated}.${stale ? " Pode ter mudado: não foi possível atualizar agora." : ""}`;
}

/** Quem a pessoa acompanha, com o dia em uma linha. Some sem conta, sem ninguém ou enquanto o servidor não responde. */
export function FamilyToday({ now }: { now: Date }) {
  const signedIn = useAppStore(state => !!state.account);
  return signedIn ? <FollowedToday now={now} /> : null;
}

function FollowedToday({ now }: { now: Date }) {
  const router = useRouter();
  const { data, error } = useServerData(loadFollowed);
  if (!data?.length) return null;
  return (
    <Section title="Quem eu acompanho">
      {data.map(({ link, summary }) => (
        <LinkCard
          key={link.id} icon="heart" title={nameOf(link)} detail={describe(summary, !!error, now)}
          onPress={() => router.push("/(profile)/familia", { withAnchor: true })}
        />
      ))}
    </Section>
  );
}
