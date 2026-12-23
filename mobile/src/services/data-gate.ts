import { UserError } from '../lib/errors';

/**
 * Impede que uma tarefa comece com os dados de uma conta e termine com os de outra.
 * Quem lê ou grava dados passa por `usingData`; a troca de conta, por `exclusively`,
 * que espera todas terminarem e recusa as novas até acabar.
 */
const active = new Set<Promise<unknown>>();
let waiting = false;
let locked = false;
let version = 0;

const BUSY = 'A conta está sendo trocada. Espere um instante e tente de novo.';
const MAX_WAIT_MS = 20_000;

/** Muda a cada troca: quem esperou a pessoa responder a algo confere se os dados ainda são os mesmos. */
export function getDataVersion(): number {
  return version;
}

/**
 * `continuing` é para o que uma tarefa já aceita deixa em andamento, como gravar no app de
 * saúde: ainda entra enquanto a troca espera. As demais são recusadas assim que alguém pede
 * a troca, senão ela poderia esperar para sempre.
 */
export function usingData<T>(task: () => Promise<T>, continuing = false): Promise<T> {
  if (continuing ? locked : waiting) return Promise.reject(new UserError(BUSY));
  const result = task();
  active.add(result);
  const done = () => { active.delete(result); };
  result.then(done, done);
  return result;
}

/** Nunca chame de dentro de `usingData`: uma esperaria a outra. */
export async function exclusively<T>(task: () => Promise<T>, maxWaitMs = MAX_WAIT_MS): Promise<T> {
  if (waiting) throw new UserError(BUSY);
  waiting = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let expired = false;
    const limit = new Promise<void>(resolve => { timer = setTimeout(() => { expired = true; resolve(); }, maxWaitMs); });
    while (active.size) {
      await Promise.race([Promise.allSettled([...active]), limit]);
      if (expired && active.size) throw new UserError('O app ainda está terminando de guardar seus dados. Espere um pouco e tente de novo.');
    }
    locked = true;
    version++;
    return await task();
  } finally {
    clearTimeout(timer);
    locked = false;
    waiting = false;
  }
}
