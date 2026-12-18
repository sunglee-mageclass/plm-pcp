// Quantidade COM PERDA de aviamento e insumo + % Loss padrão da loja (frente `loss-geral`; desenho
// docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md, plano docs/superpowers/plans/2026-12-18-loss-planejado-e-padrao.md).
// T1 — "fonte única": a conta SQL que o servidor já usa (`public._plan_tecido_metros_variante`, da 370000) = a mesma conta do TS (`src/lib/loss-qtd.ts`),
// contra os MESMOS casos: tests/fixtures/loss-qtd-casos.ts. Nenhuma função nova: esta tarefa só PROVA a equivalência.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). Rodar UM arquivo por vez, com `--no-file-parallelism`.
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { CASOS_QTD, CASOS_PAR } from "../fixtures/loss-qtd-casos";

const RODA = hasDb && ehBancoLocal();

describe.skipIf(!RODA)("loss-geral T1 — fonte única: _plan_tecido_metros_variante(consumo, loss, pecas, 1) == fixture", () => {
  it.each(CASOS_QTD)("SQL $nome", async (c) => {
    await withTx(async (cx) => {
      const r = await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante($1::numeric, $2::numeric, $3::numeric, 1)::text AS m`, [
        c.consumo,
        c.loss,
        c.pecas,
      ]);
      expect(Number(r.m)).toBeCloseTo(c.esperado, 9);
    });
  });

  it.each(CASOS_PAR.filter((c) => c.linhas.reduce((s, l) => s + l.consumo, 0) > 0))(
    "SQL fator do par $nome = Σ(consumo × (1 + perda/100)) ÷ Σ consumo (a mesma conta do TS, linha a linha pela função da fonte única)",
    async (c) => {
      await withTx(async (cx) => {
        const r = await um<{ f: string }>(
          cx,
          `SELECT (sum(public._plan_tecido_metros_variante(x.consumo, x.loss, 1, 1)) / sum(x.consumo))::text AS f
             FROM jsonb_to_recordset($1::jsonb) AS x(consumo numeric, loss numeric)`,
          [JSON.stringify(c.linhas)],
        );
        expect(Number(r.f)).toBeCloseTo(c.fator, 12);
      });
    },
  );

  it("a função da fonte única existe, é IMMUTABLE e não arredonda (1,333333 × 3 × 1,07 = 4,27999...)", async () => {
    await withTx(async (cx) => {
      const r = await um<{ m: string; v: string }>(
        cx,
        `SELECT public._plan_tecido_metros_variante(1.333333, 7, 3, 1)::text AS m,
                (SELECT provolatile::text FROM pg_proc WHERE oid = 'public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)'::regprocedure) AS v`,
      );
      expect(Number(r.m)).toBeCloseTo(1.333333 * 1.07 * 3, 9);
      expect(r.v).toBe("i");
    });
  });
});
