import type { MedidaKey } from "@/lib/relatorio/catalogo";
import type { NoArvore } from "@/lib/relatorio/arvore";

/**
 * Achata a árvore em matriz (CSV/impressão): 1 linha por nó, em DFS (pai antes
 * dos filhos). Colunas: `eixo_1..eixo_N` (1 por nível de profundidade; o rótulo
 * do nó fica na coluna do seu nível — a posição é a indentação) + 1 coluna por
 * medida (null/ausente → "").
 */
export function achatarArvore(nos: NoArvore[], medidas: MedidaKey[]): Record<string, unknown>[] {
  const prof = (lista: NoArvore[]): number =>
    lista.length === 0 ? 0 : 1 + Math.max(...lista.map((n) => prof(n.filhos)));
  const nNiveis = prof(nos);

  const out: Record<string, unknown>[] = [];
  const visitar = (no: NoArvore, d: number) => {
    const linha: Record<string, unknown> = {};
    for (let i = 0; i < nNiveis; i++) linha[`eixo_${i + 1}`] = i === d ? no.rotulo : "";
    for (const k of medidas) linha[k] = no.m[k] ?? "";
    out.push(linha);
    for (const f of no.filhos) visitar(f, d + 1);
  };
  for (const n of nos) visitar(n, 0);
  return out;
}
