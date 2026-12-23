import { ApiError, checkHealth } from "@/services/api";

/** Confere se há um servidor no endereço, sem gravar nada. Devolve null se deu certo ou a explicação do problema. */
export async function testServer(url: string): Promise<string | null> {
  try {
    await checkHealth(url);
    return null;
  } catch (error) {
    if (!(error instanceof ApiError)) return "Não foi possível testar a conexão.";
    if (error.kind === "offline") {
      return "Não encontramos o servidor neste endereço. Confira se ele está ligado e se este aparelho está com internet, na mesma rede ou com o Tailscale ativo.";
    }
    if (error.kind === "protocol" || error.status === 404) return "O endereço respondeu, mas não parece ser um servidor do PressãoViva.";
    if (error.status === 429) return "O servidor está ocupado. Espere alguns minutos e tente de novo.";
    return `O servidor respondeu com um erro (${error.status}).`;
  }
}
