// Visão Geral — aplica UMA edição de célula no Map de `sujas` (produto → {campo: valor}). PURA.
// `valor === undefined` = a pessoa voltou a célula ao valor original (ex. Keywords): tira só a chave, e o produto sem mais nada tocado
// deixa de estar "alterado" (sai do Map). Devolve o Map novo e se o produto ficou vazio (quem chama solta a base de `rev` dele).
import { ncmMudouInvalido } from "@/lib/ncm";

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

/**
 * NCM só com 8 números: ids dos produtos tocados cujo NCM EDITADO não fecha 8 números. Só conta o que MUDOU em relação ao original
 * (`originais`: id → NCM da linha como veio do servidor; sem ele, o editado é comparado com vazio): digitar de volta o mesmo valor
 * antigo não vira acusação. A célula ganha o estado inválido e o Salvar fica travado enquanto esta lista não for vazia.
 */
export function produtosComNcmInvalido(
  sujas: ReadonlyMap<string, Record<string, unknown>>,
  originais?: ReadonlyMap<string, unknown>,
): string[] {
  const ids: string[] = [];
  for (const [id, campos] of sujas) {
    const v = campos.ncm;
    if (typeof v !== "string") continue;
    const original = originais?.get(id);
    if (ncmMudouInvalido(v, typeof original === "string" ? original : null)) ids.push(id);
  }
  return ids;
}
