import type { MedidaKey } from "@/lib/relatorio/catalogo";
import type { NoArvore } from "@/lib/relatorio/arvore";

/**
 * Medidas ADITIVAS (somar o resto faz sentido). As demais (médias, razões,
 * percentuais, leadtime...) NÃO podem ser somadas. Lista explícita de propósito:
 * não depende do catálogo.
 */
const MEDIDAS_ADITIVAS = new Set<string>([
  "n_produtos",
  "n_familias",
  "pecas_planejadas",
  "pecas_reais",
  "pecas_direcionadas",
  "consumo_tecido_previsto_m",
  "custo_previsto_total",
  "custo_real_total",
]);

/**
 * Série p/ gráfico: só o 1º nível (`nos` = raízes), ordenado desc pela medida.
 *
 * - Nó em que a medida está AUSENTE de `m` (pai sintetizado, sem subtotais) é
 *   excluído da série; só `null` com a chave presente conta como 0.
 * - `top`: mantém os N maiores. Se a medida é ADITIVA, o resto é somado numa
 *   linha "Outros". Se NÃO é aditiva (média/razão/%), o resto é DESCARTADO, sem
 *   "Outros" (somar daria um número sem sentido).
 */
export function serieGrafico(
  nos: NoArvore[],
  medida: MedidaKey,
  top?: number,
): { nome: string; valor: number }[] {
  const itens = nos
    .filter((n) => medida in n.m)
    .map((n) => ({ nome: n.rotulo, valor: n.m[medida] ?? 0 }))
    .sort((a, b) => b.valor - a.valor);
  if (top == null || top < 0 || itens.length <= top) return itens;
  const mantidos = itens.slice(0, top);
  if (!MEDIDAS_ADITIVAS.has(medida)) return mantidos;
  const resto = itens.slice(top).reduce((s, i) => s + i.valor, 0);
  return [...mantidos, { nome: "Outros", valor: resto }];
}
