import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import type { Href } from "expo-router";
import { canNotify } from "@/components/settings/use-reminder-state";
import { getAlertSettings, type AlertSettings } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { hasAnsweredAbout } from "./about-model";
import { saveProgress, STEPS, type Progress, type Step } from "./progress";
import { AboutStep, AlertsStep, HowToStep, MeasureStep, MedicationStep, PurposeStep, Welcome } from "./steps";

interface OnboardingProps {
  /** Onde a pessoa parou, se fechou o app no meio. */
  initial: Progress | null;
  /** `href`: tela a abrir em seguida; null = Início. */
  onFinish: (href: Href | null) => void;
}

/** O que a conta já respondeu em outro aparelho. */
function answered(): Step[] {
  const { account, profile, about } = useAppStore.getState();
  if (!account) return [];
  const skip: Step[] = [];
  if (hasAnsweredAbout(profile.name, about)) skip.push("about");
  if (about.purpose) skip.push("purpose");
  return skip;
}

/** A primeira abertura. Cada passo grava o que é seu; aqui só se sabe em qual a pessoa está. */
export function Onboarding({ initial, onFinish }: OnboardingProps) {
  const [progress, setProgress] = useState<Progress>(initial ?? { step: "welcome", skip: [] });
  const { step } = progress;
  const measuring = useRef(false);
  const [ready, setReady] = useState(false);

  // Também na primeira tela: quem entra na conta e fecha o app continua de onde parou.
  useEffect(() => { void saveProgress(progress); }, [progress]);

  const rememberMeasuring = useCallback(({ morning, evening }: AlertSettings) => { measuring.current = morning.enabled || evening.enabled; }, []);
  useEffect(() => { getAlertSettings().then(rememberMeasuring, () => {}).finally(() => setReady(true)); }, [rememberMeasuring]);

  /** Anda até o próximo passo que faz sentido para esta pessoa. */
  const move = useCallback((from: Step, direction: 1 | -1, skip?: Step[]) => {
    const applies = (target: Step, skipped: Step[]) => {
      if (skipped.includes(target)) return false;
      if (target === "measure") return canNotify;
      if (target === "alerts") return canNotify && (measuring.current || useAppStore.getState().reminders.some(reminder => reminder.enabled));
      return true;
    };
    setProgress(current => {
      // Uma gravação que termina depois de a pessoa voltar não a empurra para a frente.
      if (current.step !== from) return current;
      const skipped = skip ?? current.skip;
      let index = STEPS.indexOf(from) + direction;
      while (STEPS[index] && !applies(STEPS[index], skipped)) index += direction;
      return STEPS[index] ? { step: STEPS[index], skip: skipped } : current;
    });
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step === "welcome") return false; // Sai do app, como em qualquer primeira tela.
      move(step, -1);
      return true;
    });
    return () => subscription.remove();
  }, [move, step]);

  if (step === "welcome") return <Welcome onStart={() => move("welcome", 1, answered())} />;
  // Até ler os ajustes, não se sabe se a conferência dos avisos é um dos passos.
  if (!ready) return null;

  const props = {
    // Número fixo de cada passo: pular um não muda o total no meio do caminho.
    position: { number: STEPS.indexOf(step), total: STEPS.length - 1 },
    onBack: () => move(step, -1),
    onNext: () => move(step, 1),
  };
  switch (step) {
    case "about": return <AboutStep {...props} />;
    case "purpose": return <PurposeStep {...props} />;
    case "measure": return <MeasureStep {...props} onSaved={rememberMeasuring} />;
    case "medication": return <MedicationStep {...props} />;
    case "alerts": return <AlertsStep {...props} />;
    case "howto": return <HowToStep {...props} onFinish={onFinish} />;
  }
}
