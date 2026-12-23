/** Erro cuja mensagem já está pronta para ser mostrada à pessoa. */
export class UserError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'UserError';
  }
}

/** Mantém mensagens já em português; troca erros técnicos pela mensagem dada. */
export function toUserError(error: unknown, message: string): UserError {
  return error instanceof UserError ? error : new UserError(message, { cause: error });
}
