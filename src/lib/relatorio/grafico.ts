import type { MedidaKey } from "@/lib/relatorio/catalogo";
import type { NoArvore } from "@/lib/relatorio/arvore";

/**
 * Medidas ADITIVAS (somar o resto faz sentido). As demais (médias, razões,
 * percentuais, leadtime...) NÃO podem ser somadas. Lista explícita de propósito:
 * não depende do catálogo.
 */
export const MEDIDAS_ADITIVAS = new Set<string>([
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
 * - `eixoTempo`: série temporal (1º eixo é mês/ano/mês de lançamento/semana).
 *   PRESERVA a ordem de entrada (já cronológica, vinda do motor/árvore) em vez de
 *   ordenar por valor, e `top`/"Outros" NÃO se aplicam (mantém todos os pontos).
 */
export function serieGrafico(
  nos: NoArvore[],
  medida: MedidaKey,
  top?: number,
  eixoTempo?: boolean,
): { nome: string; valor: number }[] {
  const itens = nos
    .filter((n) => medida in n.m)
    .map((n) => ({ nome: n.rotulo, valor: n.m[medida] ?? 0 }));
  if (eixoTempo) return itens;
  itens.sort((a, b) => b.valor - a.valor);
  if (top == null || top < 0 || itens.length <= top) return itens;
  const mantidos = itens.slice(0, top);
  if (!MEDIDAS_ADITIVAS.has(medida)) return mantidos;
  const resto = itens.slice(top).reduce((s, i) => s + i.valor, 0);
  return [...mantidos, { nome: "Outros", valor: resto }];
}

/**
 * Série EMPILHADA (2º eixo): usa as mesmas raízes de `serieGrafico` (mesmo top/ordem/"Outros") e, em cada uma, empilha os FILHOS
 * (2º eixo). `chaves` = rótulos dos filhos (até `maxChaves` maiores por soma; o resto vira "Outros" só se a medida é ADITIVA,
 * senão é descartado). A raiz agregada "Outros" do top (sem nó correspondente) entra INTEIRA na chave "Outros" — a soma das raízes
 * cortadas nunca some. Rótulos de filhos iguais na mesma raiz são SOMADOS; as raízes são casadas aos nós por (rótulo + valor),
 * consumindo cada nó uma vez (rótulos duplicados não se sobrescrevem).
 * Sem nenhum filho (só 1 eixo) devolve `chaves: []` — o chamador cai no gráfico simples.
 */
export function serieEmpilhada(
  nos: NoArvore[],
  medida: MedidaKey,
  top?: number,
  eixoTempo?: boolean,
  maxChaves = 7,
): { linhas: Record<string, number | string>[]; chaves: string[] } {
  const base = serieGrafico(nos, medida, top, eixoTempo);
  const usados = new Set<NoArvore>();
  const casados = base.map((b) => {
    const no = nos.find((n) => !usados.has(n) && n.rotulo === b.nome && medida in n.m && (n.m[medida] ?? 0) === b.valor);
    if (no) usados.add(no);
    return { b, no };
  });
  const totais = new Map<string, number>();
  for (const { no } of casados) {
    for (const f of no?.filhos ?? []) {
      if (!(medida in f.m)) continue;
      totais.set(f.rotulo, (totais.get(f.rotulo) ?? 0) + (f.m[medida] ?? 0));
    }
  }
  if (totais.size === 0) return { linhas: [], chaves: [] };
  const ordenadas = [...totais.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const aditiva = MEDIDAS_ADITIVAS.has(medida);
  const chaves = ordenadas.slice(0, maxChaves);
  const resto = new Set(ordenadas.slice(maxChaves));
  let temOutros = false;
  const soma = (linha: Record<string, number | string>, k: string, v: number) => {
    linha[k] = ((linha[k] as number | undefined) ?? 0) + v;
  };
  const linhas = casados.map(({ b, no }) => {
    const linha: Record<string, number | string> = { nome: b.nome };
    if (!no || no.filhos.length === 0) {
      // Agregado "Outros" do top (ou raiz sem filhos): a barra inteira vai para "Outros".
      soma(linha, "Outros", b.valor);
      temOutros = true;
      return linha;
    }
    for (const f of no.filhos) {
      if (!(medida in f.m)) continue;
      const v = f.m[medida] ?? 0;
      if (resto.has(f.rotulo)) {
        if (aditiva) { soma(linha, "Outros", v); temOutros = true; }
      } else soma(linha, f.rotulo, v);
    }
    return linha;
  });
  const semOutros = chaves.filter((k) => k !== "Outros");
  return { linhas, chaves: temOutros ? [...semOutros, "Outros"] : chaves };
}
