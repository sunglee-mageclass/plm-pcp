// Quantidade COM PERDA de aviamento e insumo + % Loss padrão da loja (frente `loss-geral`; desenho
// docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md, plano docs/superpowers/plans/2026-12-18-loss-planejado-e-padrao.md).
// T1 — "fonte única": a conta SQL que o servidor já usa (`public._plan_tecido_metros_variante`, da 370000) = a mesma conta do TS (`src/lib/loss-qtd.ts`),
// contra os MESMOS casos: tests/fixtures/loss-qtd-casos.ts. Nenhuma função nova: esta tarefa só PROVA a equivalência.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). Rodar UM arquivo por vez, com `--no-file-parallelism`.
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { CASOS_QTD, CASOS_PAR } from "../fixtures/loss-qtd-casos";
import { LOSSG_ORDEM, LOSSG_ARQUIVOS, LOSSG_REG, LOSSG_SUCESSORAS, lossgBlocos, lossgViva, aplicaLossg, voltaLossgSePreciso, md5LossgSucessor } from "./lossg-helpers";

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

// ======================================================================================================================================
// T7 (Step 1) — HARNESS `lossg-helpers.ts` + gancho `LOSSG_TXN=1` do db.ts: as migrations da frente (400000 → 450000) que EXISTIREM no disco são aplicadas DENTRO da txn do teste.
// Aqui só o contrato do harness (independe de qual migration já nasceu); o que cada migration faz é testado no `describe` dela.
// ======================================================================================================================================
const SIG_SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";

describe("loss-geral T7 — harness lossg (puro, sem banco)", () => {
  it("a ordem de aplicação é 400000 → 410000 → 420000 → 430000 → 440000 → 450000, cada uma com ida e `_down` em pastas certas", () => {
    expect([...LOSSG_ORDEM]).toEqual(["400000", "410000", "420000", "430000", "440000", "450000"]);
    for (const id of LOSSG_ORDEM) {
      const a = LOSSG_ARQUIVOS[id];
      expect(a.mig, id).toMatch(new RegExp(`^supabase/migrations/20261231${id}_[a-z0-9_]+\\.sql$`));
      expect(a.down, id).toBe(a.mig.replace("supabase/migrations/", "supabase/rollback/").replace(/\.sql$/, "_down.sql"));
    }
    expect(LOSSG_ARQUIVOS["400000"].drop).toBe("supabase/rollback/20261231400000_loss_padrao_config_down_drop.sql");
  });

  it("bloco registrado tem md5 de 32 hex, ANTES ≠ DEPOIS e uma sentinela que está nas funções dele", () => {
    for (const [id, b] of Object.entries(LOSSG_REG)) {
      expect(Object.keys(b!.MD5), id).toContain(b!.sentinela);
      for (const [sig, m] of Object.entries(b!.MD5)) {
        expect(m.depois, `${id} ${sig}`).toMatch(/^[0-9a-f]{32}$/);
        if (m.antes !== null) expect(m.antes, `${id} ${sig}`).toMatch(/^[0-9a-f]{32}$/);
        expect(m.antes, `${id} ${sig}`).not.toBe(m.depois);
      }
    }
  });

  it("`lossgBlocos`: só entram os blocos cujo arquivo existe; sem nenhum no disco = lista vazia", () => {
    expect(lossgBlocos(() => false)).toEqual([]);
    const reg = { "400000": { sentinela: "public.f()", MD5: { "public.f()": { antes: null, depois: "a".repeat(32) } } } };
    const so400 = lossgBlocos((rel) => rel === LOSSG_ARQUIVOS["400000"].mig, reg);
    expect(so400.map((b) => b.id)).toEqual(["400000"]);
  });

  it("`lossgBlocos`: migration NO DISCO sem registro de md5 = erro que manda registrar (nunca aplica às cegas)", () => {
    expect(() => lossgBlocos((rel) => rel === LOSSG_ARQUIVOS["420000"].mig, {})).toThrow(/420000.*LOSSG_REG/);
  });

  it("`md5LossgSucessor`: pino ANTIGO do md5 de uma função da frente aceita também o DEPOIS; outra função ou outro md5 = só o pinado (nunca troca o pino)", () => {
    const antes = LOSSG_REG["400000"]!.MD5[SIG_SCL].antes!;
    const depois = LOSSG_REG["400000"]!.MD5[SIG_SCL].depois;
    // com as sucessoras REGISTRADAS (hoje só a 460000 do corvo, por cima da 400000) a cadeia continua: antes → depois da 400000 → depois de cada sucessora; sem elas, só o par da 400000
    const naCadeia = LOSSG_SUCESSORAS.map((s) => s.MD5[SIG_SCL].depois);
    expect(md5LossgSucessor(SIG_SCL, antes, [])).toEqual([antes, depois]);
    expect(md5LossgSucessor(SIG_SCL, antes)).toEqual([antes, depois, ...naCadeia]);
    expect(md5LossgSucessor(SIG_SCL.replace("public.", ""), antes)).toEqual([antes, depois, ...naCadeia]); // com ou sem `public.`
    expect(md5LossgSucessor(SIG_SCL, "0".repeat(32))).toEqual(["0".repeat(32)]);
    expect(md5LossgSucessor("public.outra_funcao()", antes)).toEqual([antes]);
  });
});

describe.skipIf(!RODA)("loss-geral T7 — harness lossg: aplica / desfaz DENTRO da txn", () => {
  it("`aplicaLossg` é idempotente e `lossgViva` acompanha o que há no disco; `voltaLossgSePreciso` devolve ao ANTES (e é no-op se já está)", async () => {
    await withTx(async (cx) => {
      const nBlocos = lossgBlocos().length;
      await voltaLossgSePreciso(cx);
      expect(await lossgViva(cx)).toBe(false);
      await aplicaLossg(cx);
      expect(await lossgViva(cx)).toBe(nBlocos > 0);
      await aplicaLossg(cx); // 2ª vez: no-op
      expect(await lossgViva(cx)).toBe(nBlocos > 0);
      await voltaLossgSePreciso(cx);
      expect(await lossgViva(cx)).toBe(false);
      await voltaLossgSePreciso(cx); // no-op
      expect(await lossgViva(cx)).toBe(false);
    });
  });
});
