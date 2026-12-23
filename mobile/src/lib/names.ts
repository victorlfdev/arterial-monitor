/** Forma de comparar nomes: sem diferença de maiúsculas, acentos ou espaços extras. */
export function comparableName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
}
