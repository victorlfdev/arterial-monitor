const ENTITIES: Record<string, string> = {
  '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&amp;': '&',
};

/**
 * Desfaz o escape que versões antigas do servidor aplicavam aos textos. Cada
 * reenvio escapava de novo ("&amp;lt;"), por isso repete até o texto estabilizar.
 */
export function decodeEntities(text: string | null): string | null {
  let current = text;
  while (current && /&(lt|gt|quot|#x27|#39|amp);/.test(current)) {
    current = current.replace(/&(?:lt|gt|quot|#x27|#39|amp);/g, entity => ENTITIES[entity]);
  }
  return current;
}
