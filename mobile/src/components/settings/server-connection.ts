import { ApiError, pullPage, type Connection } from "@/services/api";

/**
 * Endereços em que http:// não sai da rede da pessoa: este aparelho, a rede
 * local e o Tailscale (100.64.0.0/10, fd7a:… e *.ts.net).
 */
function isPrivateHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (name.includes(":")) return name === "::1" || /^f[cd][0-9a-f]{2}:/.test(name) || /^fe[89ab][0-9a-f]:/.test(name);
  const parts = name.split(".").map(Number);
  if (parts.length === 4 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)) {
    const [a, b] = parts;
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return !name.includes(".") || /\.(local|lan|home\.arpa|internal|ts\.net)$/.test(name);
}

/** true se as medições viajariam pela internet sem criptografia. */
export function isInsecureUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "http:" && !isPrivateHost(hostname);
  } catch {
    return false;
  }
}

/** Testa endereço e código sem gravar nada. Devolve null se deu certo ou a explicação do problema. */
export async function testConnection(connection: Connection): Promise<string | null> {
  try {
    await pullPage(connection, 0, 1);
    return null;
  } catch (error) {
    if (!(error instanceof ApiError)) return "Não foi possível testar a conexão.";
    if (error.kind === "offline") {
      return "Não encontramos o servidor neste endereço. Confira se ele está ligado e se este aparelho está na mesma rede ou com o Tailscale ativo.";
    }
    if (error.kind === "unauthorized") {
      return connection.token
        ? "O servidor respondeu, mas não aceitou o código de acesso. Confira letras maiúsculas e minúsculas."
        : "O servidor respondeu, mas pede um código de acesso.";
    }
    if (error.status === 404) return "Há um servidor neste endereço, mas ele é de uma versão antiga ou não é do PressãoViva.";
    if (error.status === 429) return "O servidor está ocupado. Espere alguns minutos e tente de novo.";
    if (error.kind === "protocol") return "O endereço respondeu, mas não parece ser um servidor do PressãoViva.";
    return `O servidor respondeu com um erro (${error.status}).`;
  }
}
