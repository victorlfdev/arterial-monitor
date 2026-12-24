import React from "react";
import { Text } from "react-native";
import { audienceNote } from "@/lib/bpClassification";
import useAppStore from "@/store/useAppStore";
import { useAppColors, useType } from "@/theme";

/** Junto da classificação, para quem as faixas do app não servem bem: gestantes e menores de 18 anos. */
export function AudienceNote() {
  const colors = useAppColors();
  const type = useType();
  const about = useAppStore(state => state.about);
  const note = audienceNote(about, new Date());
  return note ? <Text style={[type.body, { color: colors.label }]}>{note}</Text> : null;
}
