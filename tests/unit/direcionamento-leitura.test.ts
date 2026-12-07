import { describe, it, expect } from "vitest";
import {
  lerProporcao,
  lerProporcaoVetor,
  erroRelativo,
} from "@/lib/direcionamento/leitura-proporcao";
import { LEITURA_PADRAO, normalizarLeitura } from "@/lib/direcionamento/tipos";
import { CASOS_LEITURA, LEITURA, TAM6, TAM6_NUM } from "../fixtures/direcionamento-motor-casos";

describe("lerProporcao — fixtures (a NOSSA definição, spec §7)", () => {
  for (const c of CASOS_LEITURA) {
    it(c.nome, () => {
      const r = lerProporcaoVetor(c.grade, c.params ?? LEITURA);
      expect(r.proporcao).toEqual(c.esperado.proporcao);
      expect(r.foraDoPadrao).toBe(c.esperado.foraDoPadrao);
      if (c.esperado.opcoes) expect(r.opcoes).toEqual(c.esperado.opcoes);
      else expect(r.opcoes).toBeUndefined();
      if (c.esperado.metodo) expect(r.metodo).toBe(c.esperado.metodo);
    });
  }
});

describe("lerProporcao — assinatura (grade por nome de tamanho)", () => {
  it("lê Record<tamanho, peças> na ordem de `tamanhos`", () => {
    const grade = Object.fromEntries(TAM6.map((t, i) => [t, [9, 10, 21, 22, 9, 10][i]]));
    expect(lerProporcao(grade, LEITURA, TAM6).proporcao).toEqual([1, 1, 2, 2, 1, 1]);
  });
  it("lado NÚMERO (34..44) lê igual: o motor fala da posição, não do nome", () => {
    const grade = Object.fromEntries(TAM6_NUM.map((t, i) => [t, [4, 6, 7, 8, 4, 4][i]]));
    expect(lerProporcao(grade, LEITURA, TAM6_NUM).proporcao).toEqual([1, 1, 2, 2, 1, 1]);
  });
  it("sem `tamanhos` usa a ordem das chaves e devolve a proporção nessa ordem", () => {
    expect(lerProporcao({ A: 5, B: 5, C: 5 }, LEITURA).proporcao).toEqual([1, 1, 1]);
  });
  it("ignora lixo (negativo/NaN/texto) como 0 e arredonda fracionário", () => {
    const r = lerProporcaoVetor([-3, Number.NaN, 5, 5, 5, "x" as unknown as number], LEITURA);
    expect(r.proporcao).toEqual([0, 0, 1, 1, 1, 0]);
    expect(lerProporcaoVetor([9.4, 10.2, 20.6, 22, 9, 10], LEITURA).proporcao).toEqual([
      1, 1, 2, 2, 1, 1,
    ]);
  });
  it("lado de 5 tamanhos: a dupla central é (⌈n/2⌉−1, ⌈n/2⌉) = posições 2 e 3", () => {
    expect(lerProporcaoVetor([10, 10, 20, 20, 10], LEITURA).proporcao).toEqual([1, 1, 2, 2, 1]);
  });
  it("sem a dupla central presente (≥4 tamanhos, mas só as pontas) cai na busca genérica", () => {
    const r = lerProporcaoVetor([10, 10, 0, 0, 10, 10], LEITURA);
    expect(r.proporcao).toEqual([1, 1, 0, 0, 1, 1]);
    expect(r.metodo).toBe("generica");
    expect(r.foraDoPadrao).toBe(false);
  });
});

describe("erro relativo (distância de variação total)", () => {
  it("0 quando a grade é exatamente a proporção; independe da escala", () => {
    expect(erroRelativo([10, 10, 20, 20, 10, 10], [1, 1, 2, 2, 1, 1])).toBeCloseTo(0, 12);
    expect(erroRelativo([1, 1, 2, 2, 1, 1], [5, 5, 10, 10, 5, 5])).toBeCloseTo(0, 12);
  });
  it("fica entre 0 e 1", () => {
    const e = erroRelativo([3, 3, 3, 3, 3, 3], [1, 1, 2, 2, 1, 1]);
    expect(e).toBeGreaterThan(0.08);
    expect(e).toBeLessThanOrEqual(1);
  });
  it("as duas leituras do spec ficam abaixo do limiar padrão (0,08)", () => {
    expect(erroRelativo([9, 10, 21, 22, 9, 10], [1, 1, 2, 2, 1, 1])).toBeLessThan(0.08);
    expect(erroRelativo([4, 6, 7, 8, 4, 4], [1, 1, 2, 2, 1, 1])).toBeLessThan(0.08);
  });
});

describe("parâmetros da leitura", () => {
  it("o default é margem 3 · limiar 0,08 · opção 4x ligada", () => {
    expect(LEITURA_PADRAO).toEqual({ margem: 3, limiar: 0.08, opcao4x: true });
    expect(normalizarLeitura({})).toEqual(LEITURA_PADRAO);
    expect(normalizarLeitura(null)).toEqual(LEITURA_PADRAO);
  });
  it("normaliza no mesmo domínio da validação do servidor (margem inteira 0..50, limiar 0..1)", () => {
    expect(normalizarLeitura({ margem: 99, limiar: 7, opcao4x: false })).toEqual({
      margem: 50,
      limiar: 1,
      opcao4x: false,
    });
    expect(normalizarLeitura({ margem: -2, limiar: -1 })).toEqual({
      margem: 0,
      limiar: 0,
      opcao4x: true,
    });
    expect(normalizarLeitura({ margem: "3", opcao4x: "sim" })).toEqual(LEITURA_PADRAO);
  });
  it("margem maior aceita grade mais bagunçada no padrão da marca", () => {
    const grade = [7, 13, 21, 25, 7, 13];
    const rigida = lerProporcaoVetor(grade, { margem: 1, limiar: 0.2, opcao4x: true });
    const folgada = lerProporcaoVetor(grade, { margem: 6, limiar: 0.2, opcao4x: true });
    expect(folgada.metodo).toBe("marca");
    expect(rigida.metodo).not.toBe("marca");
  });
});
