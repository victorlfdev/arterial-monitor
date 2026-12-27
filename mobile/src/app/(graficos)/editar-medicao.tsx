import React from "react";
import { ReadingFormScreen } from "@/components/home/reading-form";

/** Editar uma medição aberta no Histórico. Fica nesta aba para "voltar" levar à medição, e não a Hoje. */
export default function EditHistoryReadingScreen() {
  return <ReadingFormScreen inHistory />;
}
