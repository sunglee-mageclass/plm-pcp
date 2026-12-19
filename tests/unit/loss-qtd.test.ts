// Quantidade COM PERDA de aviamento e insumo — T1: fonte ÚNICA no TS (`src/lib/loss-qtd.ts`), espelho de
// `public._plan_tecido_metros_variante(consumo, loss, pecas, 1)`. Casos compartilhados com o SQL: tests/fixtures/loss-qtd-casos.ts
// (SQL em tests/integration/loss-geral.test.ts).
import { describe, it, expect } from "vitest";
import { CASOS_QTD, CASOS_PAR, CASOS_LOSS_INICIAL } from "../fixtures/loss-qtd-casos";
import { qtdComLoss, fatorLoss, fatorPorPar, mapaFatorPorPar, lossInicial, chaveParInsumo, chaveParAviamento, enviarInsumoPorTamanhoFicha } from "@/lib/loss-qtd";
import { metrosVariante } from "@/lib/plan-tecido/calc";

describe("loss-geral T1 — qtdComLoss", () => {
  it.each(CASOS_QTD)("$nome", (c) => expect(qtdComLoss(c.consumo, c.pecas, c.loss)).toBeCloseTo(c.esperado, 9));

  it("é a MESMA conta do tecido: qtdComLoss(c, p, l) === metrosVariante(c, l, p, 1)", () => {
    for (const c of CASOS_QTD) expect(qtdComLoss(c.consumo, c.pecas, c.loss)).toBe(metrosVariante(c.consumo, c.loss ?? 0, c.pecas, 1));
  });

  it("entrada inválida (null, undefined, texto, NaN) vale 0, como o coalesce do SQL", () => {
    expect(qtdComLoss(null, 104, 5)).toBe(0);
    expect(qtdComLoss(undefined, 104, 5)).toBe(0);
    expect(qtdComLoss(1.58, null, 5)).toBe(0);
    expect(qtdComLoss(1.58, 104, undefined)).toBeCloseTo(164.32, 9);
    expect(qtdComLoss("1,5" as unknown as number, 104, 5)).toBe(0);
    expect(qtdComLoss(Number.NaN, 104, 5)).toBe(0);
  });

  it("loss 0 dá a conta de antes (consumo × peças), bit a bit", () => {
    for (const [consumo, pecas] of [[1.58, 104], [0.44, 104], [1, 10], [2.5, 7], [0.98, 33]]) expect(qtdComLoss(consumo, pecas, 0)).toBe(consumo * pecas);
  });
});

describe("loss-geral T1 — fatorLoss", () => {
  it("1 + loss/100; vazio/inválido = 1", () => {
    expect(fatorLoss(5)).toBeCloseTo(1.05, 12);
    expect(fatorLoss(0)).toBe(1);
    expect(fatorLoss(null)).toBe(1);
    expect(fatorLoss(undefined)).toBe(1);
    expect(fatorLoss(100)).toBe(2);
  });
});

describe("loss-geral T1 — fatorPorPar", () => {
  it.each(CASOS_PAR)("$nome", (c) => expect(fatorPorPar(c.linhas.map((l) => ({ consumo: l.consumo, loss_percent: l.loss }))) ).toBeCloseTo(c.fator, 12));

  it("[RF-1] o total do par é exato: Σ base_i × fator = Σ qtdComLoss(consumo_i, peças, loss_i)", () => {
    const PECAS = 104;
    for (const c of CASOS_PAR) {
      const soma = c.linhas.reduce((s, l) => s + l.consumo, 0);
      if (soma <= 0) continue; // sem consumo não há quantidade a repartir
      const fator = fatorPorPar(c.linhas.map((l) => ({ consumo: l.consumo, loss_percent: l.loss })));
      const exato = c.linhas.reduce((s, l) => s + qtdComLoss(l.consumo, PECAS, l.loss), 0);
      const porFator = c.linhas.reduce((s, l) => s + l.consumo * PECAS * fator, 0);
      expect(porFator).toBeCloseTo(exato, 9);
    }
  });

  it("aceita consumo/perda em texto numérico (numeric do banco chega como string)", () => {
    expect(fatorPorPar([{ consumo: "2.5", loss_percent: "5.00" }, { consumo: "0.98", loss_percent: "0.00" }])).toBeCloseTo(1.035919540229885, 12);
  });
});

describe("loss-geral T1 — mapaFatorPorPar", () => {
  const bom = [
    { etiqueta_id: "e1", cor_id: "c1", consumo: 1, loss_percent: 5 },
    { etiqueta_id: "e1", cor_id: "c1", consumo: 1, loss_percent: 0 },
    { etiqueta_id: "e1", cor_id: "c2", consumo: 2, loss_percent: 10 },
    { etiqueta_id: null, cor_id: null, consumo: 9, loss_percent: 50 },
  ];
  const chave = (l: (typeof bom)[number]) => (l.etiqueta_id ? `${l.etiqueta_id}|${l.cor_id ?? ""}` : null);

  it("agrupa pelo par e ignora linha sem chave", () => {
    const m = mapaFatorPorPar(bom, chave);
    expect([...m.keys()].sort()).toEqual(["e1|c1", "e1|c2"]);
    expect(m.get("e1|c1")).toBeCloseTo(1.025, 12);
    expect(m.get("e1|c2")).toBeCloseTo(1.1, 12);
  });

  it("BOM vazio → mapa vazio (quem consulta cai em 1 = linha sem par)", () => {
    expect(mapaFatorPorPar([], chave).size).toBe(0);
  });
});

describe("loss-geral T1 — lossInicial", () => {
  it.each(CASOS_LOSS_INICIAL)("$nome", (c) => expect(lossInicial(c.entrada)).toBe(c.esperado));

  it("[RF-8] limita a 0..100 com 2 casas", () => {
    expect(lossInicial(12.345)).toBe(12.35);
    expect(lossInicial(100.01)).toBe(100);
    expect(lossInicial(-0.5)).toBe(0);
  });
});

describe("loss-geral T3 — chave do par (BOM e CAD usam a MESMA)", () => {
  it("insumo = etiqueta|cor; cor vazia/ausente = etiqueta|; sem etiqueta = null", () => {
    expect(chaveParInsumo("e1", "c1")).toBe("e1|c1");
    expect(chaveParInsumo("e1", null)).toBe("e1|");
    expect(chaveParInsumo("e1", undefined)).toBe("e1|");
    expect(chaveParInsumo(null, "c1")).toBeNull();
    expect(chaveParInsumo("", "c1")).toBeNull();
  });
  it("aviamento = aviamento|variante; variante ausente = aviamento|; sem aviamento = null", () => {
    expect(chaveParAviamento("a1", "v1")).toBe("a1|v1");
    expect(chaveParAviamento("a1", null)).toBe("a1|");
    expect(chaveParAviamento(undefined, "v1")).toBeNull();
  });
  it("linha do BOM e linha do CAD do mesmo par caem na MESMA chave", () => {
    const m = mapaFatorPorPar([{ etiqueta_id: "e1", cor_id: null, consumo: 2, loss_percent: 5 }], (l) => chaveParInsumo(l.etiqueta_id, l.cor_id));
    expect(m.get(chaveParInsumo("e1", "") ?? "")).toBeCloseTo(1.05, 12);
  });
});

// loss-geral T16 (decisão do coordenador): "Qtd a Enviar" do insumo por tamanho NÃO vinculado nas fichas impressas.
// Medido na cópia: 0 de 2.315 linhas têm chave em `enviar_por_tamanho` — sem esta regra a ficha por tamanho sairia em branco SEMPRE.
describe("loss-geral T16 — enviarInsumoPorTamanhoFicha (reparte o total conferido pela planejada BASE)", () => {
  // consumo 3 × peças P 15 / M 40 / G 15 = base 45 / 120 / 45 (Σ 210)
  const TAMS = [{ tamanho: "38|P", pecas: 15 }, { tamanho: "40|M", pecas: 40 }, { tamanho: "42|G", pecas: 15 }];
  const f = (total: number | null | undefined, gravado: Record<string, number | null | undefined> | null | undefined = {}, consumo = 3, tams = TAMS) =>
    enviarInsumoPorTamanhoFicha(consumo, total, gravado, tams);
  const soma2 = (v: (number | null)[]) => Math.round(v.reduce<number>((s, x) => s + (x ?? 0), 0) * 100);

  it("1. chave gravada no tamanho = o gravado (inclusive 0), com ou sem total", () => {
    expect(f(null, { "38|P": 15, "40|M": 7, "42|G": 0 })).toEqual([15, 7, 0]);
    expect(f(999, { "38|P": 15, "40|M": 7, "42|G": 0 })).toEqual([15, 7, 0]);
  });

  it("2. sem chave e total NULL (ninguém conferiu) = branco em todos", () => {
    expect(f(null)).toEqual([null, null, null]);
    expect(f(undefined)).toEqual([null, null, null]);
    expect(f(null, null)).toEqual([null, null, null]);
    expect(f(null, { "38|P": null })).toEqual([null, null, null]); // chave com valor nulo = sem chave
  });

  it("3a. sem chave e total 0 = 0 em todos (conferido)", () => {
    expect(f(0)).toEqual([0, 0, 0]);
    expect(f(0, {}, 0)).toEqual([0, 0, 0]); // Σ base 0 também: o 0 conferido vence
  });

  it("3b. total igual à Σ base (tolerância 0,01) = exatamente a base do tamanho (o número de antes)", () => {
    expect(f(210)).toEqual([45, 120, 45]);
    expect(f(210.01)).toEqual([45, 120, 45]);
    expect(f(209.99)).toEqual([45, 120, 45]);
    expect(f(210.005)).toEqual([45, 120, 45]);
    // a base NÃO é arredondada (os números de hoje): consumo 1,58 × 104 peças etc.
    const b = enviarInsumoPorTamanhoFicha(1.58, 164.32, {}, [{ tamanho: "a", pecas: 104 }]);
    expect(b).toEqual([1.58 * 104]);
  });

  it("3c. total fora da tolerância reparte na proporção da base", () => {
    expect(f(105)).toEqual([22.5, 60, 22.5]);
    expect(f(420)).toEqual([90, 240, 90]);
    expect(f(210.02)).not.toEqual([45, 120, 45]); // 0,02 de diferença já reparte
    expect(soma2(f(210.02))).toBe(21002);
  });

  it("3d. Σ base 0 com total > 0: o total na 1ª linha de tamanho e branco nas outras", () => {
    expect(f(7.5, {}, 0)).toEqual([7.5, null, null]);
  });

  it("4. a soma das linhas IMPRESSAS (2 casas) fecha com o total; a diferença vai para o tamanho de maior base", () => {
    // 10 × 45/210 = 2,142… · 10 × 120/210 = 5,714… → 2,14 + 5,71 + 2,14 = 9,99: sobra 1 centavo para o M
    expect(f(10)).toEqual([2.14, 5.72, 2.14]);
    // empate de base: o 1º ganha o centavo
    const iguais = [{ tamanho: "a", pecas: 10 }, { tamanho: "b", pecas: 10 }, { tamanho: "c", pecas: 10 }];
    expect(f(10, {}, 1, iguais).map((x) => x)).toEqual([3.34, 3.33, 3.33]);
    for (const total of [10, 33.33, 100, 1234.56, 0.07, 1.01, 77.77]) {
      const v = f(total);
      expect(soma2(v), `total ${total}`).toBe(Math.round(total * 100));
      for (const x of v) expect(Math.round((x ?? 0) * 100) / 100, `total ${total}`).toBe(x);
    }
  });

  it("4b. o ajuste do centavo nunca deixa linha negativa (total minúsculo em muitos tamanhos)", () => {
    const cinco = ["a", "b", "c", "d", "e"].map((tamanho) => ({ tamanho, pecas: 1 }));
    const v = f(0.025, {}, 1, cinco);
    expect(soma2(v)).toBe(Math.round(0.025 * 100));
    for (const x of v) expect(x).toBeGreaterThanOrEqual(0);
  });

  it("5. chaves parciais: o tamanho SEM chave fica em branco (não reparte), o com chave vale o gravado", () => {
    expect(f(210, { "38|P": 15, "42|G": 0 })).toEqual([15, null, 0]);
    expect(f(0, { "40|M": 4 })).toEqual([null, 4, null]);
  });

  it("sem tamanhos = lista vazia; consumo/total inválidos não quebram", () => {
    expect(f(10, {}, 3, [])).toEqual([]);
    expect(f(Number.NaN)).toEqual([null, null, null]);
    expect(enviarInsumoPorTamanhoFicha(null, 5, {}, TAMS)).toEqual([5, null, null]); // consumo vazio = Σ base 0
  });
});
