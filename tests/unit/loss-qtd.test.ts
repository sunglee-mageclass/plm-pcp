// Quantidade COM PERDA de aviamento e insumo — T1: fonte ÚNICA no TS (`src/lib/loss-qtd.ts`), espelho de
// `public._plan_tecido_metros_variante(consumo, loss, pecas, 1)`. Casos compartilhados com o SQL: tests/fixtures/loss-qtd-casos.ts
// (SQL em tests/integration/loss-geral.test.ts).
import { describe, it, expect } from "vitest";
import { CASOS_QTD, CASOS_PAR, CASOS_LOSS_INICIAL } from "../fixtures/loss-qtd-casos";
import { qtdComLoss, fatorLoss, fatorPorPar, mapaFatorPorPar, lossInicial, chaveParInsumo, chaveParAviamento } from "@/lib/loss-qtd";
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
