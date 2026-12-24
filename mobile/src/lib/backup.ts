import { UserError } from './errors';

export const BACKUP_FORMAT = 1;

export interface BackupContent {
  /** Linhas ainda não conferidas */
  readings: unknown[];
  items: unknown[];
  medications: unknown[];
}

/** Abre o texto de uma cópia. Só confere o envelope; cada linha é conferida por quem grava. */
export function parseBackup(content: string): BackupContent {
  let file: { app?: unknown; format?: unknown; data?: Partial<BackupContent> } | null = null;
  try {
    // Alguns programas acrescentam uma marca invisível no começo do arquivo.
    file = JSON.parse(content.replace(/^﻿/, ''));
  } catch {
    // Tratado abaixo, com os outros arquivos que não são do app.
  }
  if (!file || typeof file !== 'object' || file.app !== 'pressaoviva' || !Number.isInteger(file.format)) {
    throw new UserError('Este arquivo não é uma cópia do PressãoViva. Escolha o arquivo que o app gerou.');
  }
  if ((file.format as number) > BACKUP_FORMAT) {
    throw new UserError('Esta cópia foi feita por uma versão mais nova do PressãoViva. Atualize o app e tente de novo.');
  }
  const lists = [file.data?.readings, file.data?.items, file.data?.medications ?? []];
  if (file.format !== BACKUP_FORMAT || !lists.every(Array.isArray)) {
    throw new UserError('Esta cópia está danificada e não pode ser lida. Nada foi alterado.');
  }
  const [readings, items, medications] = lists as unknown[][];
  return { readings, items, medications };
}
