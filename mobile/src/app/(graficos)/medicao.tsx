import React from "react";
import { ReadingResult } from "@/components/home/reading-result";

/** A medição tocada no Histórico. Fica nesta aba para "voltar" levar à lista, e não a Hoje. */
export default function HistoryReadingScreen() {
  return <ReadingResult inHistory />;
}
