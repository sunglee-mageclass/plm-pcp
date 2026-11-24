import type { MedidaKey } from "@/lib/relatorio/catalogo";
import type { NoArvore } from "@/lib/relatorio/arvore";

/**
 * Série p/ gráfico: só o 1º nível (`nos` = raízes), ordenado desc pela medida
 * (null = 0). Após `top` itens, o resto é somado em "Outros".
 */
export function serieGrafico(
  nos: NoArvore[],
  medida: MedidaKey,
  top?: number,
): { nome: string; valor: number }[] {
  const itens = nos
    .map((n) => ({ nome: n.rotulo, valor: n.m[medida] ?? 0 }))
    .sort((a, b) => b.valor - a.valor);
  if (top == null || top < 0 || itens.length <= top) return itens;
  const resto = itens.slice(top).reduce((s, i) => s + i.valor, 0);
  return [...itens.slice(0, top), { nome: "Outros", valor: resto }];
}
