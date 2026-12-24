import { useCallback, useState } from "react";
import { showToast } from "@/components/ui/snackbar";
import { choose } from "@/lib/confirm";
import { isGoogleSignInSupported } from "@/services/google";
import useAppStore, { type OwnershipAnswer, type OwnershipQuestion, type SignInResult } from "@/store/useAppStore";
import { errorMessage, plural } from "./format";

export interface SignInNotice {
  tone: "info" | "attention";
  title: string;
  message: string;
}

/** Só a pessoa sabe se os dados feitos sem conta são dela: a pergunta diz para quem elas vão. */
function askOwnership({ account, readings }: OwnershipQuestion): Promise<OwnershipAnswer | null> {
  const what = readings ? plural(readings, "medição feita", "medições feitas") : "lembretes e outros dados feitos";
  const one = readings === 1;
  return choose<OwnershipAnswer>({
    title: one ? "Esta medição é sua?" : readings ? "Estas medições são suas?" : "Estes dados são seus?",
    message: `Este aparelho tem ${what} sem conta.\n\nSe responder sim, ${one ? "ela vai" : "tudo vai"} para a conta ${account.email}${readings ? ", junto com lembretes, doses e nome" : ""}.\n\n` +
      `Se for de outra pessoa, responda não: ${one ? "ela continua" : "tudo continua"} neste aparelho, fora da sua conta.`,
    options: [{ label: "Não", value: "other" }, { label: "Sim", value: "mine" }],
  });
}

function guestNotice(left: number): SignInNotice {
  const one = left === 1;
  return {
    tone: "info",
    title: one ? "Há 1 medição fora da conta" : `Há ${left} medições fora da conta`,
    message: `${one ? "Ela foi feita" : "Elas foram feitas"} neste aparelho sem conta e ${one ? "continua guardada" : "continuam guardadas"} aqui. Para ver, saia da conta.`,
  };
}

/** Entrar com Google, com a pergunta sobre os dados feitos sem conta. `enter` nunca rejeita: a falha fica em `notice`. */
export function useSignIn(): {
  /** null se a pessoa cancelar ou se falhar */
  enter: () => Promise<SignInResult | null>;
  busy: boolean;
  notice: SignInNotice | null;
  clearNotice: () => void;
  /** false onde o login com Google não existe */
  supported: boolean;
} {
  const signIn = useAppStore(state => state.signIn);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SignInNotice | null>(null);

  const enter = async () => {
    if (busy) return null;
    setBusy(true);
    setNotice(null);
    try {
      const result = await signIn(askOwnership);
      if (!result) return null;
      showToast({ message: `Você entrou como ${result.account.email}.` });
      if (result.guestReadings) setNotice(guestNotice(result.guestReadings));
      return result;
    } catch (error) {
      setNotice({ tone: "attention", title: "Você não entrou na conta", message: errorMessage(error, "Tente de novo.") });
      return null;
    } finally {
      setBusy(false);
    }
  };
  const clearNotice = useCallback(() => setNotice(null), []);

  return { enter, busy, notice, clearNotice, supported: isGoogleSignInSupported() };
}
