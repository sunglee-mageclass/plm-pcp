// E1 — grade única do card, T7 (TELA): a CONTA ÚNICA em TS. Espelho de `_e1_pesos` / `_e1_destrinchar_mr` / `_e1_fora_da_proporcao` / `_e1_atende_auto`
// (supabase/migrations/20261231130000_e1_grade_regra.sql). A MESMA fixture roda no SQL (tests/integration/e1-grade-regra.test.ts): TS = SQL caso a caso.
// Mexeu na regra = mexe nos dois lados E em tests/fixtures/grade-unica-casos.ts.
// DELTA DA SOBRA (D4, §13.1): `destrincharGrade` virou a conta NOVA (a sobra pela proporção não é repartida; testada em tests/unit/grade-sobra.test.ts com CASOS_SOBRA) e o corpo de
// antes — o MAIOR RESTO que esta fixture (CASOS_GRADE_UNICA) fixa — passou a se chamar `destrincharMaiorResto` (⇄ `_e1_destrinchar_mr`). Casos movidos/mudados: ver o commit.
import { describe, it, expect } from "vitest";
import { destrincharGrade, destrincharMaiorResto, distribuiTotal, foraDaProporcao, pesosDaGrade, somaGrade, sobraDaProporcao } from "@/lib/grade-proporcao";
import { splitMaiorResto } from "@/lib/produto-acabado";
import { atendimentoDoBloco } from "@/lib/plan-tecido/atendimento";
import type { PtVariante } from "@/lib/plan-tecido/types";
import { CASOS_ATENDE, CASOS_FORA_DA_PROPORCAO, CASOS_GRADE_UNICA, GRADE_6, GRADE_ARK, type CorBloco, type CorT1 } from "../fixtures/grade-unica-casos";

describe("destrincharMaiorResto — a conta única de ANTES da sobra (o maior resto; fixture = a mesma do SQL `_e1_destrinchar_mr`)", () => {
  it.each(CASOS_GRADE_UNICA)("$nome", (caso) => {
    const r = destrincharMaiorResto(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
    expect(r).toEqual(caso.esperado);
    // invariantes: fecha com o total e traz TODOS os tamanhos da loja (os de peso 0 com 0)
    if (caso.total > 0 && caso.tamanhos.length > 0) {
      expect(somaGrade(r)).toBe(caso.total);
      expect(Object.keys(r).sort()).toEqual([...new Set(caso.tamanhos)].sort());
    }
  });

  it("argumentos nulos não quebram: total nulo/NaN = {}, grade nula = {}, proporção nula = regra do Tamanho em", () => {
    expect(destrincharGrade(null as unknown as number, null, GRADE_6, "letra")).toEqual({});
    expect(destrincharGrade(NaN, null, GRADE_6, "letra")).toEqual({});
    expect(destrincharGrade(10, null, null as unknown as string[], "letra")).toEqual({});
    expect(destrincharGrade(10, undefined, [], null)).toEqual({});
    expect(destrincharGrade(7, undefined, GRADE_ARK, null)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 });
  });

  it("o resultado sai na ORDEM da grade da loja (a tela itera Object.keys)", () => {
    const r = destrincharGrade(74, { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3 }, GRADE_6, "letra");
    expect(Object.keys(r)).toEqual(GRADE_6);
  });
});

describe("pesosDaGrade — espelho de _e1_pesos (R1)", () => {
  it("Σ > 0: o peso de cada tamanho é a proporção lida chave cheia → só-letra → só-número; TODO tamanho da loja aparece (peso 0 também)", () => {
    expect(pesosDaGrade({ "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3 }, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 });
    expect(pesosDaGrade({ PPP: 1, "36": 2 }, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 });
  });
  it("a soma é SÓ sobre os tamanhos da loja: proporção em chave fora da grade não conta (cai na regra do Tamanho em)", () => {
    expect(pesosDaGrade({ "99|XX": 5 }, GRADE_ARK, "letra")).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 1, GG: 1 });
  });
  it("sem proporção: peso 1 só nos tamanhos do lado do Tamanho em; nulo/legado = letra; se ninguém tem o lado, todos pesam 1", () => {
    expect(pesosDaGrade(null, GRADE_ARK, "numero")).toEqual({ "36": 1, "38": 1, "40": 1, "42": 1, "44": 1, PP: 0, P: 0, M: 0, G: 0, GG: 0 });
    expect(pesosDaGrade({}, GRADE_ARK, null)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 1, GG: 1 });
    expect(pesosDaGrade(null, ["34", "36"], "letra")).toEqual({ "34": 1, "36": 1 });
    expect(pesosDaGrade(null, ["PP", "P"], "numero")).toEqual({ PP: 1, P: 1 });
  });
  it("grade nula = {}", () => {
    expect(pesosDaGrade({ PP: 1 }, null, "letra")).toEqual({});
  });
});

describe("foraDaProporcao — espelho de _e1_fora_da_proporcao (fixture = a mesma do SQL)", () => {
  it.each(CASOS_FORA_DA_PROPORCAO)("$nome", (caso) => {
    expect(foraDaProporcao(caso.grades, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toBe(caso.esperado);
  });

  it("gravado em texto numérico vale como número; lixo = 0; total nulo/negativo = nunca fora", () => {
    // delta da sobra: a conta de 74 em 1-2-3-3 agora é 8/16/24/24 (era 8/16/25/25) — "8" = 8, 16.4 → 16, "abc"/null = 0
    const dentro = { "34|PPP": "8", "36|PP": 16.4, "38|P": 24, "40|M": 24, "42|G": "abc", "44|GG": null } as unknown as Record<string, number>;
    expect(foraDaProporcao(dentro, 74, { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3 }, GRADE_6, "letra")).toBe(false);
    expect(foraDaProporcao({ "34|PPP": 5 }, null as unknown as number, null, GRADE_6, "letra")).toBe(false);
    expect(foraDaProporcao({ "34|PPP": 5 }, -3, null, GRADE_6, "letra")).toBe(false);
  });
});

describe("distribuiTotal — a régua da tela agora é a conta NOVA (a sobra não é repartida)", () => {
  const TAM = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
  it("distribuiTotal(74, grade, 1-2-3-3-0-0) = 8/16/24/24/0/0 (BLUSA MARIENE — o exemplo do dono; antes 8/16/25/25 = 74): Σ 72, sobram 2", () => {
    const g = distribuiTotal(74, TAM, { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 });
    expect(g).toEqual({ "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 });
    expect(somaGrade(g)).toBe(72);
  });

  it("com proporção: o mesmo resultado que destrincharGrade (a conta é uma só)", () => {
    const prop = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 2, "44|GG": 1 };
    for (const total of [1, 7, 74, 104, 1000]) {
      expect(distribuiTotal(total, TAM, prop)).toEqual(destrincharGrade(total, prop, TAM, "letra"));
    }
  });

  it("sem proporção com visiveis: resto pela CHAVE (não pela posição), só nos visíveis", () => {
    const LETRA = ["PP", "P", "M", "G", "GG"];
    // 11 ÷ 5 = 2 base, resto 1 → a menor chave entre os visíveis é "G" (code unit: G < GG < M < P < PP); os numerados (fora de `visiveis`) ficam 0
    const g = distribuiTotal(11, GRADE_ARK, {}, LETRA);
    expect(g).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 2, P: 2, M: 2, G: 3, GG: 2 });
    // 7 ÷ 5 = 1 base, resto 2 → G e GG
    expect(distribuiTotal(7, GRADE_ARK, {}, LETRA)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 });
  });

  it("sem proporção e sem visiveis: divide entre TODOS os tamanhos recebidos, resto pela chave", () => {
    // 7 ÷ 3 = 2 base, resto 1 → a menor chave (code unit: M < P < PP) = "M"
    expect(distribuiTotal(7, ["PP", "P", "M"], null)).toEqual({ PP: 2, P: 2, M: 3 });
  });

  it("total <= 0 zera TODAS as células (a tela mantém as chaves); nenhum tamanho = {}", () => {
    expect(distribuiTotal(0, ["PP", "M"], { PP: 1 })).toEqual({ PP: 0, M: 0 });
    expect(distribuiTotal(-4, ["PP", "M"], null)).toEqual({ PP: 0, M: 0 });
    expect(distribuiTotal(10, [], { PP: 1 })).toEqual({});
  });

  it("Σ + sobra === total (a sobra é a do `sobraDaProporcao`) e a ordem das chaves é a de `tamanhos`", () => {
    const prop = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3 };
    for (const total of [1, 2, 9, 10, 74, 137]) {
      const g = distribuiTotal(total, TAM, prop);
      expect(somaGrade(g) + sobraDaProporcao(total, prop, TAM, null)).toBe(total);
      expect(Object.keys(g)).toEqual(TAM);
    }
  });
});

describe("splitMaiorResto — aritmética EXATA em inteiros (espelho do SQL _split_maior_resto)", () => {
  it("1000 em 1-4-7: as 3 frações valem 1/3 EXATAS; a sobra vai à menor chave (em ponto flutuante dava outra)", () => {
    expect(splitMaiorResto(1000, { a: 1, b: 4, c: 7 })).toEqual({ a: 84, b: 333, c: 583 });
  });
  it("pesos fracionários: 4 em 0,5-1,5 → 1/3 (escala decimal comum, sem ponto flutuante)", () => {
    expect(splitMaiorResto(4, { a: 0.5, b: 1.5 })).toEqual({ a: 1, b: 3 });
    expect(splitMaiorResto(10, { a: 0.1, b: 0.2 })).toEqual({ a: 3, b: 7 });
  });
  it("total não inteiro é arredondado (o SQL recebe integer); NaN = 0", () => {
    expect(splitMaiorResto(10.4, { a: 1, b: 1 })).toEqual({ a: 5, b: 5 });
    expect(splitMaiorResto(NaN, { a: 1, b: 1 })).toEqual({ a: 0, b: 0 });
  });
  it("peso inválido (NaN/negativo) vale 0; todos ≤ 0 = igualitário (ramo degenerado do SQL)", () => {
    expect(splitMaiorResto(10, { a: NaN, b: 2, c: -1 })).toEqual({ a: 0, b: 10, c: 0 });
    expect(splitMaiorResto(10, { a: -1, b: 0 })).toEqual({ a: 5, b: 5 });
  });
  it("PA/PI: o caso do teste de integração (21 em P6 M10 G4 → a sobra vai ao M)", () => {
    expect(splitMaiorResto(21, { P: 6, M: 10, G: 4 })).toEqual({ P: 6, M: 11, G: 4 });
  });
});

describe("atendimentoDoBloco — a MESMA fixture do SQL (_e1_atende_auto): TS = SQL caso a caso", () => {
  const t1 = (cs: CorT1[]): PtVariante[] => cs.map((c, i) => ({ variante_tecido_id: c.k, cor_id: c.cor_id, ordem: i + 1, multiplicador: 1, grades: {}, grade_total: 0 }));
  const bl = (cs: CorBloco[]): PtVariante[] =>
    cs.map((c, i) => ({ variante_tecido_id: c.k, cor_id: c.cor_id, ordem: i + 1, multiplicador: 1, grades: {}, grade_total: 0, ...(c.atende !== undefined ? { atende: c.atende } : {}) }));

  it.each(CASOS_ATENDE)("$nome", (caso) => {
    const at = atendimentoDoBloco(t1(caso.t1), bl(caso.bloco));
    expect(Object.fromEntries(at.porCor)).toEqual(caso.esperado);
    // a ordem dentro de cada lista é a do Tecido 1 (toEqual compara arrays em ordem)
    for (const [kb, lista] of at.porCor) expect(lista).toEqual(caso.esperado[kb]);
  });
});
