import React from "react";
import { ActivityIndicator, Text } from "react-native";
import { useServerData } from "@/components/settings/use-server-data";
import { ErrorState } from "@/components/ui/error-state";
import { listFamily } from "@/services/family";
import { useAppColors, useType } from "@/theme";
import { Followers } from "./followers";
import { Following } from "./following";

/** Convites, quem acompanha e quem é acompanhado. Só com conta. */
export function FamilyContent() {
  const colors = useAppColors();
  const type = useType();
  const { data, error, refresh } = useServerData(listFamily);
  return (
    <>
      <Text style={[type.callout, { color: colors.secondaryLabel }]}>
        Uma pessoa só vê os dados de outra se for convidada por ela. Os dois lados podem parar quando quiserem.
      </Text>
      {error && <ErrorState message={error} onRetry={() => { void refresh(); }} />}
      {!data && !error && <ActivityIndicator size="large" color={colors.accent} accessibilityLabel="Carregando a família" />}
      {data && (
        <>
          <Following links={data.following} onChanged={refresh} />
          <Followers links={data.sharing} onChanged={refresh} />
        </>
      )}
    </>
  );
}
