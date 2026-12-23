import React from "react";
import { useAppColors } from "@/theme";
import { Banner } from "./banner";
import { Button } from "./button";

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const colors = useAppColors();
  return (
    <Banner tone="attention" title="Não deu certo" message={message}>
      <Button title="Tentar de novo" icon="sync" variant="secondary" onPress={onRetry} style={{ backgroundColor: colors.systemBackground }} />
    </Banner>
  );
}
