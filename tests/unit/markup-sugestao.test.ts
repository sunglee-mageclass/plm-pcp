// Markup Avançado — testes da lógica pura de sugestão (src/lib/markup/sugestao.ts).
// Espelha o algoritmo validado no mockup (artifact T35eDwMsDahEUeU4kHU2vF v10):
// base = custo × markup ideal; candidatas = faixas no markup ±10%; fora-da-margem = a mais próxima.
import { describe, it, expect } from "vitest";
import {
  faixasOrdenadas,
  faixaDe,
  custoAlvo,
  contagemPorFaixa,
  dentroDoAlvo,
  sugestaoInteligente,
} from "@/lib/markup/sugestao";

const REGUA = [58, 68, 78, 88, 98, 118, 148, 198, 248, 298, 348, 398, 498, 598, 798, 998];

describe("faixasOrdenadas", () => {
  it("ordena crescente, remove duplicatas e inválidas", () => {
    expect(faixasOrdenadas([248, 58, 98, 58, 0, -5, 148])).toEqual([58, 98, 148, 248]);
  });
});

describe("faixaDe", () => {
  it("devolve o índice da maior faixa <= valor", () => {
    expect(faixaDe(61, REGUA)).toBe(0); // cai em 58
    expect(faixaDe(68, REGUA)).toBe(1); // exatamente 68
    expect(faixaDe(400, REGUA)).toBe(11); // 398
  });
  it("-1 abaixo da 1ª faixa ou inválido", () => {
    expect(faixaDe(40, REGUA)).toBe(-1);
    expect(faixaDe(0, REGUA)).toBe(-1);
  });
});

describe("custoAlvo = preço ÷ markup (fórmula do Excel, arredondado)", () => {
  it("Acessórios markup 4,84 → 58÷4,84=12 e 148÷4,84=31", () => {
    expect(custoAlvo(58, 4.84)).toBe(12);
    expect(custoAlvo(148, 4.84)).toBe(31);
  });
  it("null sem preço ou sem markup", () => {
    expect(custoAlvo(0, 4.84)).toBeNull();
    expect(custoAlvo(148, 0)).toBeNull();
  });
});

describe("contagemPorFaixa", () => {
  it("conta modelos por faixa, ignora sem preço e abaixo da 1ª", () => {
    const precos = [60, 65, 70, 200, 0, 40];
    // 60,65 → faixa 58 (idx0)=2 ; 70 → faixa 68 (idx1)=1 ; 200 → faixa 198 (idx7)=1 ; 0 e 40 fora
    const cont = contagemPorFaixa(precos, REGUA);
    expect(cont[0]).toBe(2);
    expect(cont[1]).toBe(1);
    expect(cont[7]).toBe(1);
    expect(cont.reduce((a, b) => a + b, 0)).toBe(4);
  });
});

describe("dentroDoAlvo", () => {
  it("true dentro de [min,max], normaliza invertido, false sem alvo", () => {
    expect(dentroDoAlvo(248, 198, 398)).toBe(true);
    expect(dentroDoAlvo(498, 198, 398)).toBe(false);
    expect(dentroDoAlvo(248, 398, 198)).toBe(true); // invertido normaliza
    expect(dentroDoAlvo(248, null, 398)).toBe(false);
  });
});

describe("sugestaoInteligente — caso normal (candidatas na margem)", () => {
  it("Blusa Marcella: custo 64,21, markup 5,3 → 348 cabe (markup 5,42×)", () => {
    const s = sugestaoInteligente(64.21, 5.3, REGUA)!;
    expect(s).not.toBeNull();
    expect(s.foraMargem).toBe(false);
    expect(s.candidatas).toContain(348);
    expect(s.recomendada).toBe(348);
    // base = 64,21 × 5,3 = 340,31
    expect(s.base).toBeCloseTo(340.31, 2);
  });
});

describe("sugestaoInteligente — FORA DA MARGEM (opção A do dono)", () => {
  it("Calça Marcella: custo 83,55, markup 5,3 → nenhuma cabe; a mais próxima = 398 (−10%)", () => {
    const s = sugestaoInteligente(83.55, 5.3, REGUA)!;
    expect(s.foraMargem).toBe(true);
    expect(s.candidatas).toEqual([]);
    expect(s.recomendadaFora).toBe(398); // 398/83,55 = 4,76× (−10% do ideal 5,3)
    expect(s.desvioPct).toBe(-10);
    // base = 83,55 × 5,3 = 442,81
    expect(s.base).toBeCloseTo(442.81, 2);
  });
});

describe("sugestaoInteligente — sem custo/markup", () => {
  it("null quando custo ou markup inválidos", () => {
    expect(sugestaoInteligente(0, 5.3, REGUA)).toBeNull();
    expect(sugestaoInteligente(83.55, 0, REGUA)).toBeNull();
  });
});
