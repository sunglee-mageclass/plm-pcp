/** Marca (ou desmarca) um conjunto de keys sobre a seleção atual, preservando as demais. Retorna a nova lista de keys marcadas, sem duplicatas. */
export function aplicarMarcacao(selecionadas: string[], keysAlvo: string[], marcar: boolean): string[] {
  if (marcar) return Array.from(new Set([...selecionadas, ...keysAlvo]));
  const remover = new Set(keysAlvo);
  return selecionadas.filter((k) => !remover.has(k));
}

/** true se TODAS as keysAlvo estão marcadas (estado do toggle do grupo/geral). */
export function todasMarcadas(selecionadas: string[], keysAlvo: string[]): boolean {
  if (keysAlvo.length === 0) return false;
  const set = new Set(selecionadas);
  return keysAlvo.every((k) => set.has(k));
}
