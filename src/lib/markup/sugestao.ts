/**
 * Markup Avançado — lógica pura da arquitetura de preço por combinação.
 * Fonte única, usada pela tela de Markup avançado E pela composição no Sheet do Planejamento.
 *
 * Conceitos (ver spec 2026-12-04-markup-avancado):
 *  - Faixas: régua única de pontos de preço (ex. 58/68/.../998), editável por escopo.
 *  - Faixa-alvo: intervalo [precoMin, precoMax] por combinação (escolhido pela loja).
 *  - Custo-alvo = preço ÷ markup (fórmula do Excel: ROUND(preço/markup)).
 *  - Sugestão: base = custo × markup ideal; faixas clicáveis = as cujo markup resultante
 *    (preço÷custo) fica dentro de [markup×0,9, markup×1,1]; quando NENHUMA cabe, a mais
 *    próxima mesmo fora, com o % de desvio. Nunca automático — a pessoa clica/edita.
 */

export const MARGEM_MARKUP = 0.1; // ±10% sobre o markup ideal

/** Ordena as faixas crescente e remove duplicatas/inválidas. */
export function faixasOrdenadas(faixas: readonly number[]): number[] {
  const vistos = new Set<number>();
  const out: number[] = [];
  for (const v of faixas) {
    const n = Number(v);
    if (n > 0 && !vistos.has(n)) {
      vistos.add(n);
      out.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * Índice da faixa em que um valor cai (a maior faixa <= valor). -1 se abaixo da 1ª faixa
 * ou valor inválido. Uma faixa cobre do seu valor até (exclusivo) o da próxima.
 */
export function faixaDe(valor: number, faixas: readonly number[]): number {
  const v = Number(valor);
  if (!(v > 0)) return -1;
  const fx = faixasOrdenadas(faixas);
  let idx = -1;
  for (let i = 0; i < fx.length; i++) {
    if (v >= fx[i]) idx = i;
  }
  return idx;
}

/** Custo-alvo = preço ÷ markup (fórmula do Excel). Arredondado ao inteiro, como a planilha. */
export function custoAlvo(preco: number, markup: number): number | null {
  const p = Number(preco);
  const m = Number(markup);
  if (!(p > 0) || !(m > 0)) return null;
  return Math.round(p / m);
}

/**
 * Contagem de modelos por faixa: dado o preço efetivo de cada modelo da combinação,
 * devolve um array paralelo às faixas (ordenadas) com quantos modelos caem em cada uma.
 * Modelo sem preço (<=0) é ignorado; preço abaixo da 1ª faixa não entra em nenhuma.
 */
export function contagemPorFaixa(precos: readonly number[], faixas: readonly number[]): number[] {
  const fx = faixasOrdenadas(faixas);
  const cont = new Array<number>(fx.length).fill(0);
  for (const pr of precos) {
    const idx = faixaDe(pr, fx);
    if (idx >= 0) cont[idx] += 1;
  }
  return cont;
}

/** A faixa v está dentro do intervalo-alvo [precoMin, precoMax]? (null em qualquer limite = sem alvo = false) */
export function dentroDoAlvo(v: number, precoMin: number | null | undefined, precoMax: number | null | undefined): boolean {
  if (precoMin == null || precoMax == null) return false;
  const a = Math.min(Number(precoMin), Number(precoMax));
  const b = Math.max(Number(precoMin), Number(precoMax));
  return v >= a && v <= b;
}

export type SugestaoMarkup = {
  /** preço base = custo × markup ideal (não arredondado a faixa) */
  base: number;
  /** markup ideal usado */
  markup: number;
  /** limites do markup aceitável (ideal ±10%) */
  markupMin: number;
  markupMax: number;
  /** faixas clicáveis que respeitam o markup ±10% (vazio quando nenhuma cabe) */
  candidatas: number[];
  /** faixa recomendada (a candidata mais próxima do base); null se não há candidata */
  recomendada: number | null;
  /** true quando NENHUMA faixa cabe na margem (produto "fora da arquitetura") */
  foraMargem: boolean;
  /** quando foraMargem: a faixa mais próxima da margem, mesmo fora; null se não há faixas */
  recomendadaFora: number | null;
  /** quando foraMargem: % de desvio do markup dessa faixa vs o ideal (negativo = abaixo) */
  desvioPct: number;
};

/**
 * Sugestão inteligente de preço para um produto, dado seu custo e o markup ideal da combinação.
 * Retorna null se custo ou markup inválidos (sem sugestão possível).
 */
export function sugestaoInteligente(custo: unknown, markup: unknown, faixas: readonly number[]): SugestaoMarkup | null {
  const c = Number(custo);
  const mk = Number(markup);
  if (!(c > 0) || !(mk > 0)) return null;

  const fx = faixasOrdenadas(faixas);
  const base = c * mk;
  const markupMin = mk * (1 - MARGEM_MARKUP);
  const markupMax = mk * (1 + MARGEM_MARKUP);

  // candidatas = faixas cujo markup resultante (preço÷custo) cabe na margem
  const candidatas = fx.filter((v) => {
    const mkReal = v / c;
    return mkReal >= markupMin - 1e-9 && mkReal <= markupMax + 1e-9;
  });

  // recomendada = candidata mais próxima do base
  let recomendada: number | null = null;
  let melhor = Infinity;
  for (const v of candidatas) {
    const d = Math.abs(v - base);
    if (d < melhor) {
      melhor = d;
      recomendada = v;
    }
  }

  // (A) nenhuma cabe na margem → a mais próxima mesmo fora, com o % de desvio
  let foraMargem = false;
  let recomendadaFora: number | null = null;
  let desvioPct = 0;
  if (candidatas.length === 0) {
    foraMargem = true;
    let melhorD = Infinity;
    for (const v of fx) {
      const mkReal = v / c;
      // distância do markup resultante ao intervalo [markupMin, markupMax]
      const dist = mkReal < markupMin ? markupMin - mkReal : mkReal > markupMax ? mkReal - markupMax : 0;
      if (dist < melhorD) {
        melhorD = dist;
        recomendadaFora = v;
      }
    }
    if (recomendadaFora != null) {
      const mkR = recomendadaFora / c;
      desvioPct = Math.round((mkR / mk - 1) * 100);
    }
  }

  return { base, markup: mk, markupMin, markupMax, candidatas, recomendada, foraMargem, recomendadaFora, desvioPct };
}
