// Reforma do Direcionamento — T2, parte A: LEITURA da proporção da grade recebida (algoritmo FIXO; só os parâmetros mudam).
//
// DESENHADA do zero (decisão do dono, 07/dez: o engine.js é inspiração, não oráculo): as fixtures em
// `tests/fixtures/direcionamento-motor-casos.ts` fixam ESTA definição; a correção final é o dono julgar na prévia 5190.
//
// Entrada: a grade de UMA cor (tamanho → peças; 0 = não veio). Saída: pesos por tamanho (mesma ordem de `tamanhos`;
// 0 = tamanho que não veio) — a "unidade de grade" que as regras de quantidade repetem (k grades = k × proporção).
//
// Fluxo (primeira etapa que fecha ganha):
//   0. nenhuma peça → tudo 0.
//   1. < 4 tamanhos com peça → 1 para cada tamanho que veio ("1-1-1").
//   2. LOTE PAREJO — ≥ 4 tamanhos, dupla central (P/M) presente e os tamanhos praticamente iguais (maior − menor ≤ margem, ou
//      ≤ limiar da média nos lotes grandes) → padrão da marca 1-1-2-2-1-1, sem aviso.
//   3. PADRÃO DA MARCA — mesmas condições: testa, NESTA ordem, quais tamanhos pesam 2 (o resto pesa 1): P+M · PP+P+M · P+M+G ·
//      PP+P+M+G · só M · só P. Um candidato vale quando existe k inteiro tal que |peças − k·peso| ≤ margem em TODO tamanho que
//      veio E o erro relativo ≤ limiar.
//   4. BUSCA GENÉRICA ("montanha"), só com proporção EXATA (peças = k·peso, sem margem): pesos inteiros 1..4 (1..2 se `opcao4x`
//      desligada), sequência que sobe e depois desce; vence a menor soma de pesos.
//   5. FORA DO PADRÃO: nada fechou → `foraDoPadrao = true`; `proporcao` = padrão da marca (1-1-2-2-1-1) e `opcoes` traz o que o
//      operador pode escolher: [1-1-2-2-1-1] e, com `opcao4x`, [1-1-4-4-1-1].
//
// Posições (agnósticas a Letra/Número — o motor fala do N-ésimo tamanho): num lado de n tamanhos a dupla central é
// (⌈n/2⌉−1, ⌈n/2⌉) = P/M (n=6: PPP PP **P M** G GG); PP = P−1; G = M+1.
//
// Pontos assumidos (validam na prévia 5190):
//  • "erro relativo" = distância de variação total entre a distribuição observada e a proporção
//    (½·Σ|peças/Σpeças − peso/Σpesos|, de 0 a 1) — independe do k e da escala da grade;
//  • "lote parelho → 1-1-2-2-1-1" (spec §7): etapa 2 acima;
//  • "nível 3 só com proporção exata" (spec §7): lido como o 3º nível da LEITURA (a busca genérica) — ela não usa margem;
//  • a opção 4x também limita a busca genérica a pesos ≤ 2 quando desligada.

import { LEITURA_PADRAO, type ParamsLeitura } from "./tipos";

export type MetodoLeitura = "vazia" | "poucos" | "parelho" | "marca" | "generica" | "fora";
export type ResultadoLeitura = {
  proporcao: number[];
  foraDoPadrao: boolean;
  /** só com `foraDoPadrao`: o que o operador pode escolher (a 1ª é o padrão da marca). */
  opcoes?: number[][];
  /** erro relativo da `proporcao` devolvida (0..1). */
  erro: number;
  metodo: MetodoLeitura;
};

const inteiro = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const soma = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0);

/** Erro relativo (distância de variação total) entre a grade `q` e os pesos `w`. 0 = idêntica; 1 = disjunta. */
export function erroRelativo(q: readonly number[], w: readonly number[]): number {
  const sq = soma(q);
  const sw = soma(w);
  if (sq <= 0 || sw <= 0) return 1;
  let d = 0;
  for (let i = 0; i < q.length; i++) d += Math.abs(q[i] / sq - (w[i] ?? 0) / sw);
  return d / 2;
}

/** Existe k ≥ 1 inteiro com |q − k·w| ≤ margem em todo tamanho que veio? */
function cabeNaMargem(q: readonly number[], w: readonly number[], margem: number): boolean {
  let sqw = 0;
  let sw2 = 0;
  for (let i = 0; i < q.length; i++) {
    if (q[i] <= 0) continue;
    sqw += q[i] * w[i];
    sw2 += w[i] * w[i];
  }
  if (sw2 <= 0) return false;
  const kls = sqw / sw2;
  const ini = Math.max(1, Math.floor(kls) - 1);
  const fim = Math.ceil(kls) + 1;
  for (let k = ini; k <= fim; k++) {
    let ok = true;
    for (let i = 0; i < q.length && ok; i++)
      if (q[i] > 0 && Math.abs(q[i] - k * w[i]) > margem) ok = false;
    if (ok) return true;
  }
  return false;
}

/** Candidatos do padrão da marca, na ordem de teste (pesos sobre TODAS as posições; os ausentes são zerados depois). */
function candidatosMarca(n: number): number[][] {
  const cB = Math.ceil(n / 2);
  const cA = cB - 1;
  const pp = cA - 1;
  const g = cB + 1;
  const conjuntos = [[cA, cB], [pp, cA, cB], [cA, cB, g], [pp, cA, cB, g], [cB], [cA]];
  const vistos = new Set<string>();
  const out: number[][] = [];
  for (const c of conjuntos) {
    const w = Array.from({ length: n }, (_, i) => (c.includes(i) ? 2 : 1));
    const chave = w.join("-");
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push(w);
  }
  return out;
}

/** Padrão da marca restrito aos tamanhos que vieram (dupla central com peso `pesoDobro`). */
function padraoMarca(q: readonly number[], pesoDobro: number): number[] {
  const n = q.length;
  const cB = Math.ceil(n / 2);
  const cA = cB - 1;
  return q.map((x, i) => (x <= 0 ? 0 : i === cA || i === cB ? pesoDobro : 1));
}

function buscaGenerica(
  q: readonly number[],
  presentes: number[],
  p: ParamsLeitura,
): number[] | null {
  const m = presentes.length;
  if (m > 12) return null; // limite de sanidade da enumeração
  const maxPeso = p.opcao4x ? 4 : 2;
  let melhor: { w: number[]; erro: number; soma: number } | null = null;
  const atual: number[] = [];
  const visita = () => {
    const w = new Array(q.length).fill(0) as number[];
    presentes.forEach((idx, j) => {
      w[idx] = atual[j];
    });
    if (!cabeNaMargem(q, w, 0)) return; // nível 3: só proporção EXATA (sem margem)
    const erro = erroRelativo(q, w);
    const s = soma(w);
    if (
      !melhor ||
      erro < melhor.erro - 1e-12 ||
      (Math.abs(erro - melhor.erro) <= 1e-12 && s < melhor.soma)
    )
      melhor = { w, erro, soma: s };
  };
  const gera = (j: number, ant: number, descendo: boolean) => {
    if (j === m) {
      visita();
      return;
    }
    for (let w = 1; w <= maxPeso; w++) {
      if (j > 0 && descendo && w > ant) continue;
      atual[j] = w;
      gera(j + 1, w, j > 0 && (descendo || w < ant));
    }
  };
  gera(0, 0, false);
  return melhor ? (melhor as { w: number[] }).w : null;
}

/** Lê a proporção a partir de um vetor de peças já ordenado por tamanho (0 = não veio). */
export function lerProporcaoVetor(
  qBruto: readonly number[],
  params: ParamsLeitura = LEITURA_PADRAO,
): ResultadoLeitura {
  const q = qBruto.map(inteiro);
  const n = q.length;
  const presentes = q.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);

  if (presentes.length === 0)
    return { proporcao: q.map(() => 0), foraDoPadrao: false, erro: 0, metodo: "vazia" };
  if (presentes.length < 4)
    return {
      proporcao: q.map((x) => (x > 0 ? 1 : 0)),
      foraDoPadrao: false,
      erro: erroRelativo(
        q,
        q.map((x) => (x > 0 ? 1 : 0)),
      ),
      metodo: "poucos",
    };

  const cB = Math.ceil(n / 2);
  const cA = cB - 1;
  if (q[cA] > 0 || q[cB] > 0) {
    const vistos = presentes.map((i) => q[i]);
    const maior = Math.max(...vistos);
    const menor = Math.min(...vistos);
    const media = soma(vistos) / vistos.length;
    if (maior - menor <= params.margem || (maior - menor) / media <= params.limiar + 1e-12) {
      const w = padraoMarca(q, 2);
      return { proporcao: w, foraDoPadrao: false, erro: erroRelativo(q, w), metodo: "parelho" };
    }
    for (const cand of candidatosMarca(n)) {
      const w = cand.map((x, i) => (q[i] > 0 ? x : 0));
      if (!cabeNaMargem(q, w, params.margem)) continue;
      const erro = erroRelativo(q, w);
      if (erro <= params.limiar + 1e-12)
        return { proporcao: w, foraDoPadrao: false, erro, metodo: "marca" };
    }
  }

  const g = buscaGenerica(q, presentes, params);
  if (g) return { proporcao: g, foraDoPadrao: false, erro: erroRelativo(q, g), metodo: "generica" };

  const base = padraoMarca(q, 2);
  const opcoes = [base];
  if (params.opcao4x) opcoes.push(padraoMarca(q, 4));
  return {
    proporcao: base,
    foraDoPadrao: true,
    opcoes,
    erro: erroRelativo(q, base),
    metodo: "fora",
  };
}

/**
 * Lê a proporção de uma grade `tamanho → peças`. `tamanhos` fixa a ORDEM (e o comprimento de `proporcao`); sem ele vale a ordem das
 * chaves de `grade` (passe `tamanhos` sempre que a ordem importar — chaves numéricas como "36" o JS reordena sozinho).
 */
export function lerProporcao(
  grade: Record<string, number>,
  params: ParamsLeitura = LEITURA_PADRAO,
  tamanhos?: readonly string[],
): ResultadoLeitura {
  const nomes = tamanhos ? [...tamanhos] : Object.keys(grade ?? {});
  return lerProporcaoVetor(
    nomes.map((t) => inteiro(grade?.[t])),
    params,
  );
}
