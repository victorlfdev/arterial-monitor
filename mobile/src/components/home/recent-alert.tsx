import React from "react";
import { Banner } from "@/components/ui/banner";
import { ageOn } from "@/lib/age";
import { guidanceFor } from "@/lib/bpClassification";
import { parseInstant } from "@/lib/dates";
import useAppStore from "@/store/useAppStore";
import type { Reading } from "@/types";
import { Call192Button, SevereSymptomNotice } from "./emergency";
import { needsEmergencyNotice } from "./reading-form-model";
import { longMoment } from "./texts";

/** Por quanto tempo o aviso de uma medição continua em Hoje. Uma medição mais nova o substitui antes. */
const RECENT_MS = 12 * 60 * 60_000;

/** O mesmo aviso do resultado, enquanto a última medição for recente: quem volta ao app não precisa abri-la para saber o que fazer. */
export function RecentAlert({ reading, now }: { reading: Reading; now: Date }) {
  const { birthDate, pregnant } = useAppStore(state => state.about);
  const { systolic, diastolic, symptoms } = reading;
  if (!(now.getTime() - parseInstant(reading.created_at) < RECENT_MS)) return null;
  const context = { pregnant, age: ageOn(birthDate, now) };
  const guidance = guidanceFor(systolic, diastolic, context);
  const severe = needsEmergencyNotice(systolic, diastolic, symptoms, context);
  const moment = longMoment(reading.created_at, now);
  return (
    <>
      {severe && <SevereSymptomNotice symptoms={symptoms} />}
      {guidance.level === "urgent" && (
        <Banner
          tone="urgent" title={guidance.title}
          message={`Sua última medição foi ${systolic}/${diastolic}, ${moment[0].toLowerCase()}${moment.slice(1)}. ${guidance.message}`}
        >
          {guidance.actions.includes("call192") && !severe && <Call192Button />}
        </Banner>
      )}
    </>
  );
}
