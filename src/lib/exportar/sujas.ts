// Visão Geral — aplica UMA edição de célula no Map de `sujas` (produto → {campo: valor}). PURA.
// `valor === undefined` = a pessoa voltou a célula ao valor original (ex. Keywords): tira só a chave, e o produto sem mais nada tocado
// deixa de estar "alterado" (sai do Map). Devolve o Map novo e se o produto ficou vazio (quem chama solta a base de `rev` dele).
export function aplicarEdicaoSuja(
  prev: ReadonlyMap<string, Record<string, unknown>>,
  modeloId: string,
  key: string,
  valor: unknown,
): { sujas: Map<string, Record<string, unknown>>; produtoLimpo: boolean } {
  const prox = new Map(prev);
  const campos = { ...(prev.get(modeloId) ?? {}) };
  if (valor === undefined) delete campos[key];
  else campos[key] = valor;
  if (Object.keys(campos).length === 0) {
    prox.delete(modeloId);
    return { sujas: prox, produtoLimpo: true };
  }
  prox.set(modeloId, campos);
  return { sujas: prox, produtoLimpo: false };
}
