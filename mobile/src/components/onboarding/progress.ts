import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "@pressaoviva_onboarding_passo";

/** `welcome` não conta como passo na tela. */
export const STEPS = ["welcome", "about", "purpose", "measure", "medication", "alerts", "howto"] as const;
export type Step = (typeof STEPS)[number];

/** Onde a pessoa parou. As respostas não ficam aqui: cada passo já as grava no lugar certo. */
export interface Progress {
  step: Step;
  /** Passos já respondidos em outro aparelho da mesma conta. */
  skip: Step[];
}

const isStep = (value: unknown): value is Step => (STEPS as readonly unknown[]).includes(value);

/** null = não há primeira abertura pela metade. */
export async function readProgress(): Promise<Progress | null> {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(KEY) ?? "null") as Partial<Progress> | null;
    if (!saved || !isStep(saved.step)) return null;
    return { step: saved.step, skip: Array.isArray(saved.skip) ? saved.skip.filter(isStep) : [] };
  } catch {
    return null;
  }
}

/** Se não gravar, a pessoa só perde o lugar em que estava. */
export const saveProgress = (progress: Progress) => AsyncStorage.setItem(KEY, JSON.stringify(progress)).catch(() => {});
export const clearProgress = () => AsyncStorage.removeItem(KEY).catch(() => {});
