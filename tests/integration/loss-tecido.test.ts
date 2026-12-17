// LOSS do tecido no Plan. Tecido — migration 20261231370000_loss_tecido_compra (+ `_down` em supabase/rollback/) — desenho
// docs/superpowers/specs/2026-12-17-loss-tecido-design.md. Este arquivo NASCE na T1 com o bloco "helper" (a fonte ÚNICA da conta de metros
// em SQL, `public._plan_tecido_metros_variante`, contra a MESMA fixture do TS: tests/fixtures/loss-tecido-casos.ts); a T2/T3 acrescentam os
// blocos da necessidade e da prévia do pedido.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration é aplicada DENTRO da txn pelo harness (aplicarArquivo: sem
// BEGIN/COMMIT, NUNCA \i) e a cópia NÃO a recebe de forma permanente por este arquivo.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { CASOS_METROS, CASOS_CUSTO } from "../fixtures/loss-tecido-casos";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231370000_loss_tecido_compra.sql";
const DOWN = "supabase/rollback/20261231370000_loss_tecido_compra_down.sql";
const SIG = "public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)";
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");

const md5Fn = async (c: PgClient, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

/** Roda `fn` num SAVEPOINT; devolve o erro do Postgres (código + mensagem) ou null. A txn do teste segue usável. */
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<{ code: string; msg: string } | null> {
  await c.query("SAVEPOINT l370_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT l370_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT l370_t");
    await c.query("RELEASE SAVEPOINT l370_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

const HELPER_ESTRANHO = `CREATE FUNCTION public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric)
  RETURNS numeric LANGUAGE sql IMMUTABLE AS $f$ SELECT 1::numeric $f$`;

describe.skipIf(!RODA)("loss-tecido T1 — helper SQL `_plan_tecido_metros_variante` (a fonte única da conta de metros)", () => {
  it.each(CASOS_METROS)("SQL _plan_tecido_metros_variante $nome == fixture", async (c) => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const r = await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante($1::numeric, $2::numeric, $3::numeric, $4::numeric)::text AS m`, [
        c.consumo,
        c.loss,
        c.grade,
        c.mult,
      ]);
      expect(Number(r.m)).toBeCloseTo(c.esperado, 9);
    });
  });

  it.each(CASOS_CUSTO)("SQL _custo_linha $nome == fixture (o SQL é exato; a tolerância 0,01 é do lado TS)", async (c) => {
    await withTx(async (cx) => {
      const r = await um<{ v: string }>(cx, `SELECT public._custo_linha($1::numeric, $2::numeric, $3::numeric)::text AS v`, [c.preco, c.consumo, c.loss]);
      expect(Number(r.v)).toBeCloseTo(c.esperado, 9);
    });
  });

  it("helper: IMMUTABLE, search_path=public, NÃO strict, NÃO definer, 1 só assinatura, SEM execute para PUBLIC/anon/authenticated", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const a = await um<{ vol: string; cfg: string | null; strict: boolean; definer: boolean; n: string; ret: string }>(
        cx,
        `SELECT p.provolatile AS vol, p.proconfig::text AS cfg, p.proisstrict AS strict, p.prosecdef AS definer, p.prorettype::regtype::text AS ret,
                (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = '_plan_tecido_metros_variante')::text AS n
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG],
      );
      expect(a.vol).toBe("i");
      expect(a.cfg).toContain("search_path=public");
      expect(a.strict).toBe(false);
      expect(a.definer).toBe(false);
      expect(a.ret).toBe("numeric");
      expect(a.n).toBe("1");
      for (const papel of ["public", "anon", "authenticated"]) {
        const r = await um<{ p: boolean }>(cx, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS p`, [papel, SIG]);
        expect(r.p, `EXECUTE para ${papel}`).toBe(false);
      }
    });
  });

  it("helper: nulos viram 0/1 (consumo/perda/grade null → 0; multiplicador null → 1; multiplicador 0 continua 0)", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const f = async (...a: (number | null)[]) =>
        Number((await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante($1::numeric, $2::numeric, $3::numeric, $4::numeric)::text AS m`, a)).m);
      expect(await f(null, 5, 10, 2)).toBe(0); // consumo null → 0
      expect(await f(1.5, null, 10, null)).toBeCloseTo(15, 9); // perda null → 0; mult null → 1
      expect(await f(1.5, 5, null, 1)).toBe(0); // grade null → 0
      expect(await f(2, 10, 5, null)).toBeCloseTo(11, 9); // 2 × 1,10 × 5 × 1
      expect(await f(1.5, 5, 10, 0)).toBe(0); // mult 0 → 0 (só NULL cai em 1)
    });
  });

  it("helper: SEM arredondamento (4+ casas intactas — o round de 4 casas do déficit é da prévia, não daqui)", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const r = await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante(1.333333, 7, 3, 1)::text AS m`);
      expect(Number(r.m)).toBeCloseTo(4.27999893, 9); // 1,333333 × 1,07 × 3 — numeric exato, sem round (arredondar a 4 casas daria 4,2800)
    });
  });
});

describe.skipIf(!RODA)("loss-tecido T1 — migration 20261231370000 (v1: só o helper) e o `_down`", () => {
  it("cabeçalho ACCEPTED-MD5 (lido pelo kit): helper NOVO, md5 DEPOIS = o do catálogo depois da ida; arquivo ASCII, 1 BEGIN/1 COMMIT", async () => {
    const t = lerArq(MIG);
    expect(t).toMatch(/ACCEPTED-MD5/);
    expect(t).toContain("public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)\n--     ANTES  (ausente: funcao NOVA)\n--     DEPOIS ");
    const depois = /DEPOIS ([0-9a-f]{32})/.exec(t)?.[1];
    expect(depois).toBeTruthy();
    expect((t.match(new RegExp(depois!, "g")) ?? []).length).toBeGreaterThanOrEqual(2); // cabeçalho + guarda/pós (deriva-pins.pl exige >= 2)
    expect(/^[\x00-\x7F]*$/.test(t)).toBe(true);
    expect((t.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((t.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    expect(/^[\x00-\x7F]*$/.test(lerArq(DOWN))).toBe(true);
    await withTx(async (cx) => {
      expect(await md5Fn(cx, SIG)).toBeNull(); // a cópia NÃO a recebe de forma permanente
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, SIG)).toBe(depois);
    });
  });

  it("ida idempotente: a 2ª aplicação é no-op (mesmo md5, mesma ACL)", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const m1 = await md5Fn(cx, SIG);
      const acl1 = (await um<{ a: string | null }>(cx, "SELECT proacl::text AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).a;
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, SIG)).toBe(m1);
      expect((await um<{ a: string | null }>(cx, "SELECT proacl::text AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).a).toBe(acl1);
    });
  });

  it("guarda da ida: helper com outro texto = P0001 loss370_fn e NADA muda", async () => {
    await withTx(async (cx) => {
      await cx.query(HELPER_ESTRANHO);
      const antes = await md5Fn(cx, SIG);
      const e = await tenta(cx, () => aplicarArquivo(cx, MIG));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_fn");
      expect(await md5Fn(cx, SIG)).toBe(antes);
    });
  });

  it("`_down`: apaga o helper; idempotente (2ª vez = no-op); a ida refaz", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const m = await md5Fn(cx, SIG);
      await aplicarArquivo(cx, DOWN);
      expect(await md5Fn(cx, SIG)).toBeNull();
      await aplicarArquivo(cx, DOWN); // idempotente
      expect(await md5Fn(cx, SIG)).toBeNull();
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, SIG)).toBe(m);
    });
  });

  it("`_down`: RECUSA (P0001 loss370_down) se alguma função de public cita o helper — e o helper fica", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      await cx.query(`CREATE FUNCTION public._l370_cita() RETURNS numeric LANGUAGE sql AS $f$ SELECT public._plan_tecido_metros_variante(1, 0, 1, 1) $f$`);
      const e = await tenta(cx, () => aplicarArquivo(cx, DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(await md5Fn(cx, SIG)).not.toBeNull();
    });
  });

  it("`_down`: helper com outro texto = P0001 loss370_down e NADA muda", async () => {
    await withTx(async (cx) => {
      await cx.query(HELPER_ESTRANHO);
      const antes = await md5Fn(cx, SIG);
      const e = await tenta(cx, () => aplicarArquivo(cx, DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(await md5Fn(cx, SIG)).toBe(antes);
    });
  });
});
