// LOSS do tecido no Plan. Tecido — T1: fonte ÚNICA da conta de metros no TS (`metrosVariante`, espelho de `public._plan_tecido_metros_variante`).
// Casos compartilhados com o SQL: tests/fixtures/loss-tecido-casos.ts (SQL em tests/integration/loss-tecido.test.ts).
import { describe, it, expect } from "vitest";
import { CASOS_METROS, CASOS_CUSTO, TOLERANCIA_CUSTO } from "../fixtures/loss-tecido-casos";
import { metrosVariante, necessidadeVariante, clampLoss } from "@/lib/plan-tecido/calc";
import { makeEmptyBlocks, recomputeBlock } from "@/components/desenvolvimento/modelo-detail/types";

describe("loss-tecido T1 — metrosVariante / necessidadeVariante / clampLoss", () => {
  it.each(CASOS_METROS)("metrosVariante $nome", (c) =>
    expect(metrosVariante(c.consumo, c.loss, c.grade, c.mult)).toBeCloseTo(c.esperado, 9),
  );

  it("necessidadeVariante sem o 4º parâmetro = sem perda (chamadores antigos)", () =>
    expect(necessidadeVariante(1.4, 90, 1)).toBeCloseTo(126, 9));

  it("necessidadeVariante(…, loss) delega", () => expect(necessidadeVariante(1.72, 104, 1, 5)).toBeCloseTo(187.824, 9));

  it("necessidadeVariante com loss 0 explícito = a conta de antes (consumo × grade × mult), bit a bit", () => {
    for (const [consumo, grade, mult] of [
      [1.4, 90, 1],
      [0.8, 90, 1],
      [1, 10, 0.5],
      [1.35, 12, 1.1],
      [1.72, 104, 1],
    ])
      expect(necessidadeVariante(consumo, grade, mult, 0)).toBe(consumo * grade * mult);
  });

  it("entradas inválidas viram 0 (consumo/loss/grade) e o multiplicador ausente vale 1, como o SQL (coalesce)", () => {
    expect(metrosVariante(NaN, 5, 10, 1)).toBe(0);
    expect(metrosVariante(1.5, NaN, 10, 1)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 5, NaN, 1)).toBe(0);
    expect(metrosVariante(1.5, 0, 10, undefined as unknown as number)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 0, 10, null as unknown as number)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 0, 10, 0)).toBe(0); // multiplicador 0 continua 0 (só null/undefined cai em 1)
  });

  it.each([
    [-3, 0],
    [150, 100],
    [NaN, 0],
    ["", 0],
    [5, 5],
    ["7", 7],
    [null, 0],
    [undefined, 0],
    [100, 100],
    [0, 0],
  ])("clampLoss(%p) = %p", (i, o) => expect(clampLoss(i)).toBe(o));
});

describe("loss-tecido T1 — o custo do card (recomputeBlock) bate com a fixture de custo (tolerância R-CD4)", () => {
  it.each(CASOS_CUSTO)("recomputeBlock $nome", (c) => {
    const bloco = { ...makeEmptyBlocks()[0], artigo_id: "a1", consumo: c.consumo, loss_percent: c.loss };
    const r = recomputeBlock(bloco, { a1: { preco_por_metro: c.preco } });
    expect(Math.abs(r.custo_previsto - c.esperado)).toBeLessThanOrEqual(TOLERANCIA_CUSTO + 1e-9);
  });
});
