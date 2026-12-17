// LOSS do tecido no Plan. Tecido — migration 20261231370000_loss_tecido_compra (+ `_down` em supabase/rollback/) — desenho
// docs/superpowers/specs/2026-12-17-loss-tecido-design.md. Este arquivo NASCE na T1 com o bloco "helper" (a fonte ÚNICA da conta de metros
// em SQL, `public._plan_tecido_metros_variante`, contra a MESMA fixture do TS: tests/fixtures/loss-tecido-casos.ts); a T2 acrescenta o bloco da
// necessidade (`_plan_tecido_nec_variante_core`, 2 ramos: perda no plano / metragem ENVIADA no card cortado) e a T3 o da prévia do pedido.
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

/** O texto de ANTES da necessidade (o vivo na cópia antes da 370000) como o `_down` o devolve. */
const RE_NEC_ANTES_NO_DOWN = /CREATE OR REPLACE FUNCTION public\._plan_tecido_nec_variante_core[\s\S]*?\$function\$\s*;/;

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

describe.skipIf(!RODA)("loss-tecido T1/T2 — migration 20261231370000 (helper + necessidade) e o `_down`", () => {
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
    expect(/^[\x00-\x7F]*$/.test(lerArq(DOWN).replace(RE_NEC_ANTES_NO_DOWN, ""))).toBe(true); // o _down traz o ANTES da nec byte a byte (os acentos dos comentários dele fazem parte do md5)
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

// ======================================================================================================================================
// T2 — `_plan_tecido_nec_variante_core` com 2 ramos (a: vaga NÃO cortada, ou cortada SEM nenhuma enviada > 0 → helper com perda; b: card cortado
// → `cad_tecido_variantes.metragem_enviada`). Números REAIS medidos na T0 (.superpowers/sdd/2026-12-17-loss-tecido/t0-baseline.md), Ave Rara / RESORT 27.
// ======================================================================================================================================
const NEC = "public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])";
const NEC_ANTES_MD5 = "825a4b1b1cca8e3309f10b272fc8c76d";
const NEC_RE_ANTES = /CREATE OR REPLACE FUNCTION public\._plan_tecido_nec_variante_core[\s\S]*?\$function\$\s*;/;

type Resort = { tenant: string; col: string };
type LinhaNec = { artigo_id: string; v: string; n: number };

/** Ave Rara / RESORT 27, achados por NOME. null = a cópia não tem (o teste avisa e sai, em vez de falhar à toa). */
async function resort27(c: PgClient): Promise<Resort | null> {
  const r = await c.query(
    `SELECT c.tenant_id AS tenant, c.id AS col FROM colecoes c JOIN tenants t ON t.id = c.tenant_id WHERE t.nome = 'Ave Rara' AND c.nome = 'RESORT 27'`,
  );
  return r.rows.length === 1 ? (r.rows[0] as Resort) : null;
}

/** A vaga (slot) do card `ref` no plano da coleção. */
async function slotDe(c: PgClient, a: Resort, ref: string): Promise<string> {
  const r = await c.query(
    `SELECT sl.id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id
       JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id JOIN modelos m ON m.id = sl.modelo_id
      WHERE p.colecao_id = $1 AND p.tenant_id = $2 AND m.ref = $3`,
    [a.col, a.tenant, ref],
  );
  if (r.rows.length !== 1) throw new Error(`vaga do card ${ref}: esperado 1, achei ${r.rows.length}`);
  return r.rows[0].id as string;
}

/** A necessidade (por artigo × variante) da seleção de vagas (null = coleção inteira). `fn` = a função (default a pública). */
async function necDe(c: PgClient, a: Resort, slots: string[] | null, fn = NEC.replace(/\(.*$/, "")): Promise<LinhaNec[]> {
  const r = await c.query(`SELECT artigo_id, variante_tecido_id AS v, nec_m::text AS n FROM ${fn}($1, $2, $3::uuid[])`, [a.tenant, a.col, slots]);
  return r.rows.map((x) => ({ artigo_id: x.artigo_id as string, v: x.v as string, n: Number(x.n) }));
}
const soma = (ls: LinhaNec[]) => ls.reduce((s, l) => s + l.n, 0);
const porVariante = (ls: LinhaNec[]) => {
  const m = new Map<string, number>();
  for (const l of ls) m.set(l.v, (m.get(l.v) ?? 0) + l.n);
  return m;
};

describe.skipIf(!RODA)("loss-tecido T2 — `_plan_tecido_nec_variante_core`: 2 ramos (perda no plano / metragem ENVIADA do card cortado) + regra do §9", () => {
  it("BTCC0541 (não cortado, 1,72 m × 104 pç × 1,05) nec = 187,824", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "BTCC0541")]);
      expect(ls).toHaveLength(1);
      expect(soma(ls)).toBeCloseTo(187.824, 6); // hoje 178,88 (sem a perda)
    });
  });

  it("OPVC1596 (cortado, enviada em 3 cores) nec = 541,80 e NÃO 630 pela grade", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "OPVC1596")]);
      expect(ls).toHaveLength(3);
      expect(soma(ls)).toBeCloseTo(541.8, 6);
      expect(soma(ls)).not.toBeCloseTo(630, 0); // a grade COM perda (o que o ramo (a) daria se o card cortado ficasse nele)
      expect(soma(ls)).not.toBeCloseTo(600, 0); // a grade SEM perda (a nec de hoje)
    });
  });

  it("OPVC1616 (cortado) nec = 432,00 (a enviada inclui o déficit de corte 144)", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "OPVC1616")]);
      expect(ls).toHaveLength(6);
      expect(soma(ls)).toBeCloseTo(432, 6);
    });
  });

  it("§9: OPVL1520 (cortado, NENHUMA enviada > 0) fica no ramo (a) = 736,512 (grade × (1 + perda); hoje 701,44)", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const slot = await slotDe(cx, a, "OPVL1520");
      const ls = await necDe(cx, a, [slot]);
      expect(ls).toHaveLength(6);
      expect(soma(ls)).toBeCloseTo(736.512, 6);
      // premissa do §9 na cópia: o card é cortado e NENHUMA cor tem enviada > 0
      const p = await um<{ cortado: boolean; n_env: string }>(
        cx,
        `SELECT bool_or(c.enviado_corte) AS cortado, count(*) FILTER (WHERE ctv.metragem_enviada > 0 AND ctv.variante_tecido_id IS NOT NULL)::text AS n_env
           FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id LEFT JOIN cad_tecidos ct ON ct.cad_id = c.id LEFT JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
          WHERE sl.id = $1`,
        [slot],
      );
      expect(p.cortado).toBe(true);
      expect(p.n_env).toBe("0");
    });
  });

  it("§9: ao dar enviada > 0 a UMA cor de OPVL1520, o card inteiro passa ao ramo (b): as outras cores contam 0", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const slot = await slotDe(cx, a, "OPVL1520");
      const alvo = await um<{ id: string; artigo: string; v: string }>(
        cx,
        `SELECT ctv.id, vt.artigo_id AS artigo, ctv.variante_tecido_id AS v
           FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
           JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id JOIN variantes_tecido vt ON vt.id = ctv.variante_tecido_id
          WHERE sl.id = $1 AND ctv.variante_tecido_id IS NOT NULL ORDER BY ctv.id LIMIT 1`,
        [slot],
      );
      await cx.query(`UPDATE cad_tecido_variantes SET metragem_enviada = 10 WHERE id = $1`, [alvo.id]);
      const ls = await necDe(cx, a, [slot]);
      expect(ls).toHaveLength(1);
      expect(ls[0].v).toBe(alvo.v);
      expect(ls[0].artigo_id).toBe(alvo.artigo);
      expect(ls[0].n).toBeCloseTo(10, 6);
    });
  });

  it("[RF-1] cor da Explosão FORA do BOM da vaga entra pela enviada (teste sintético; sem caso real na cópia)", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const slot = await slotDe(cx, a, "OPVC1596");
      const antes = await necDe(cx, a, [slot]);
      // uma variante do tenant que NÃO está no BOM da vaga nem na Explosão do card
      const nova = await um<{ id: string; artigo: string }>(
        cx,
        `SELECT vt.id, vt.artigo_id AS artigo FROM variantes_tecido vt
          WHERE vt.tenant_id = $1 AND vt.artigo_id IS NOT NULL
            AND vt.id NOT IN (SELECT vv.variante_tecido_id FROM plan_tecido_materiais mt JOIN plan_tecido_variantes vv ON vv.material_id = mt.id
                               WHERE mt.slot_id = $2 AND vv.variante_tecido_id IS NOT NULL)
            AND vt.id <> ALL ($3::uuid[])
          ORDER BY vt.id LIMIT 1`,
        [a.tenant, slot, antes.map((l) => l.v)],
      );
      const ct = await um<{ id: string; ordem: number }>(
        cx,
        `SELECT ct.id, coalesce((SELECT max(ordem) FROM cad_tecido_variantes WHERE cad_tecido_id = ct.id), 0) + 1 AS ordem
           FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
          WHERE sl.id = $1 ORDER BY ct.numero, ct.id LIMIT 1`,
        [slot],
      );
      await cx.query(`INSERT INTO cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada) VALUES ($1, $2, $3, 7)`, [ct.id, nova.id, ct.ordem]);
      const ls = await necDe(cx, a, [slot]);
      expect(ls).toHaveLength(antes.length + 1);
      const l = ls.find((x) => x.v === nova.id);
      expect(l?.n).toBeCloseTo(7, 6);
      expect(l?.artigo_id).toBe(nova.artigo);
      expect(soma(ls)).toBeCloseTo(541.8 + 7, 6);
    });
  });

  it("reprovado NÃO cortado sai (cortado reprovado entra, como hoje); vaga sem card conta com perda; _slot_ids NULL = coleção inteira", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      const sBt = await slotDe(cx, a, "BTCC0541");
      const sEnv = await slotDe(cx, a, "OPVC1616");
      const sOp = await slotDe(cx, a, "OPVL1520");
      // reprovado no Planejamento: o não cortado sai; os cortados (com enviada e sem enviada) ficam
      await cx.query(`UPDATE modelos SET status_planejamento = 'reprovado' WHERE id IN (SELECT modelo_id FROM plan_tecido_slots WHERE id = ANY($1::uuid[]))`, [[sBt, sEnv, sOp]]);
      expect(await necDe(cx, a, [sBt])).toHaveLength(0);
      expect(soma(await necDe(cx, a, [sEnv]))).toBeCloseTo(432, 6);
      expect(soma(await necDe(cx, a, [sOp]))).toBeCloseTo(736.512, 6);
      // reprovado no Dev também sai
      await cx.query(`UPDATE modelos SET status_planejamento = NULL, status_desenvolvimento = 'reprovado' WHERE id IN (SELECT modelo_id FROM plan_tecido_slots WHERE id = $1)`, [sBt]);
      expect(await necDe(cx, a, [sBt])).toHaveLength(0);
      // vaga SEM card (modelo_id nulo) conta, com a perda do material: 1,72 × 1,05 × 104
      await cx.query(`UPDATE plan_tecido_slots SET modelo_id = NULL WHERE id = $1`, [sBt]);
      const sem = await necDe(cx, a, [sBt]);
      expect(sem).toHaveLength(1);
      expect(sem[0].n).toBeCloseTo(187.824, 6);
      // _slot_ids NULL = coleção inteira = as vagas todas, e a soma de 2 metades = o todo
      const todas = (await cx.query(
        `SELECT sl.id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id
          WHERE p.colecao_id = $1 AND p.tenant_id = $2 ORDER BY sl.id`,
        [a.col, a.tenant],
      )).rows.map((r) => r.id as string);
      expect(todas.length).toBeGreaterThan(100);
      const inteira = porVariante(await necDe(cx, a, null));
      const comTodas = porVariante(await necDe(cx, a, todas));
      expect([...comTodas.keys()].sort()).toEqual([...inteira.keys()].sort());
      for (const [v, n] of inteira) expect(comTodas.get(v)!, v).toBeCloseTo(n, 6);
      const m1 = porVariante(await necDe(cx, a, todas.slice(0, Math.floor(todas.length / 2))));
      const m2 = porVariante(await necDe(cx, a, todas.slice(Math.floor(todas.length / 2))));
      for (const [v, n] of inteira) expect((m1.get(v) ?? 0) + (m2.get(v) ?? 0), v).toBeCloseTo(n, 6);
    });
  });

  it("reflexo (8.b): por variante de RESORT 27 cujas vagas são TODAS de cards não cortados/não reprovados com plano == card, nec == espelho da reserva_mod (CARD)", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      await aplicarArquivo(cx, MIG);
      // ESPELHO da `reserva_mod` do `_estoque_tecido_core` por (card, variante) — a MESMA fórmula de tests/integration/plan-tecido-reserva-outras.test.ts
      // (SQL_RESERVA_POR_COLECAO, ali agrupada por (variante, coleção); aqui por (card, variante) para decidir "plano == card" vaga a vaga). Copiada, não importada.
      const espelhoSql = `
        SELECT m.id AS mid, mv.variante_tecido_id AS v,
               sum(coalesce(mt.consumo,0) * (1 + coalesce(mt.loss_percent,0)/100.0)
                   * CASE WHEN mt.tipo = 'tecido' AND mt.numero = 1 THEN coalesce(g.gt,0)
                          WHEN mv.complementa_variante_ids IS NOT NULL AND cardinality(mv.complementa_variante_ids) > 0
                            THEN public._grade_soma_pares(mt.modelo_id, mv.complementa_variante_ids)
                          ELSE coalesce(g.gt,0) END
                   * coalesce(mv.multiplicador,1))::float8 AS m
          FROM modelo_tecido_variantes mv
          JOIN modelo_tecidos mt ON mt.id = mv.modelo_tecido_id
          JOIN modelos m ON m.id = mt.modelo_id AND m.tenant_id = $1 AND m.colecao_id = $2
          LEFT JOIN (SELECT modelo_id, variante_numero, sum(coalesce(grade_total,0)) gt FROM modelo_grades WHERE variante_numero IS NOT NULL GROUP BY 1,2) g
            ON g.modelo_id = mt.modelo_id AND g.variante_numero = mv.ordem
         WHERE mv.variante_tecido_id IS NOT NULL
         GROUP BY m.id, mv.variante_tecido_id`;
      const card = new Map<string, number>(); // `${modelo}|${variante}`
      for (const r of (await cx.query(espelhoSql, [a.tenant, a.col])).rows) card.set(`${r.mid}|${r.v}`, Number(r.m));
      // o lado do PLANO por (card, variante), com o helper, e quais variantes têm vaga "especial" (sem card / cortada / reprovada)
      const plano = new Map<string, number>();
      const especial = new Set<string>();
      const porModeloVar = (await cx.query(
        `SELECT sl.modelo_id AS mid, vv.variante_tecido_id AS v,
                sum(public._plan_tecido_metros_variante(mt.consumo, mt.loss_percent, vv.grade_total, vv.multiplicador))::float8 AS m,
                bool_or(sl.modelo_id IS NULL
                        OR EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id = sl.modelo_id AND c.enviado_corte)
                        OR lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' OR lower(coalesce(mo.status_planejamento,'')) = 'reprovado') AS especial
           FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id
           LEFT JOIN modelos mo ON mo.id = sl.modelo_id
           JOIN plan_tecido_materiais mt ON mt.slot_id = sl.id JOIN plan_tecido_variantes vv ON vv.material_id = mt.id
          WHERE p.colecao_id = $1 AND p.tenant_id = $2 AND vv.variante_tecido_id IS NOT NULL
          GROUP BY sl.modelo_id, vv.variante_tecido_id`,
        [a.col, a.tenant],
      )).rows;
      for (const r of porModeloVar) {
        plano.set(`${r.mid}|${r.v}`, Number(r.m));
        if (r.especial) especial.add(r.v as string);
      }
      // variante "pura": nenhuma vaga especial e, em TODO par (card, variante) dela (do plano OU do card), plano == card
      const variantes = new Set<string>([...plano.keys(), ...card.keys()].map((k) => k.split("|")[1]));
      const puras: string[] = [];
      for (const v of variantes) {
        if (especial.has(v)) continue;
        const pares = new Set<string>([...plano.keys(), ...card.keys()].filter((k) => k.endsWith(`|${v}`)));
        if ([...pares].every((k) => Math.abs((plano.get(k) ?? 0) - (card.get(k) ?? 0)) < 0.001)) puras.push(v);
      }
      const nec = porVariante(await necDe(cx, a, null));
      // fixture: a cópia tem variantes assim (T0: 130 de 206); abaixo de 50 a premissa do dado mudou — avisa e sai
      if (puras.length < 50) return void console.warn(`[loss-tecido T2] reflexo: só ${puras.length} variantes puras (esperado ~130) — o dado da cópia mudou; teste pulado`);
      for (const v of puras) {
        const esperado = [...card.entries()].filter(([k]) => k.endsWith(`|${v}`)).reduce((s, [, m]) => s + m, 0);
        expect(nec.get(v) ?? 0, `variante ${v}: nec (plano, com perda) == espelho da reserva (card, com perda)`).toBeCloseTo(esperado, 3);
      }
    });
  });

  it("RESORT 27 inteira: nec == t0-baseline (101.336,34 ±0,01; hoje 97.417,25) e nec_depois − nec_hoje == Σ perda (ramo a) + Σ(enviada − grade) (ramo b)", async () => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return void console.warn("[loss-tecido T2] sem Ave Rara/RESORT 27 na cópia — teste pulado");
      // impressão digital dos dados do T0 (t0-baseline.md c.3): se a cópia mudou, os números pinados não valem — avisa e sai
      const dig = await um<{ slots: string; cortados: string; com_env: string; ctv_env: string; soma_env: string }>(
        cx,
        `WITH sl AS (SELECT sl.id, sl.modelo_id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id
                       JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id WHERE p.colecao_id = $1 AND p.tenant_id = $2)
         SELECT (SELECT count(*) FROM sl)::text AS slots,
                (SELECT count(DISTINCT sl.modelo_id) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte)::text AS cortados,
                (SELECT count(DISTINCT sl.modelo_id) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
                  JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS com_env,
                (SELECT count(*) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
                  JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS ctv_env,
                (SELECT coalesce(sum(v.metragem_enviada),0) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
                  JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS soma_env`,
        [a.col, a.tenant],
      );
      if (dig.slots !== "502" || dig.cortados !== "17" || dig.com_env !== "16" || dig.ctv_env !== "73" || Number(dig.soma_env) !== 7390.4) {
        return void console.warn(`[loss-tecido T2] RESORT 27 mudou desde a T0 (${JSON.stringify(dig)}) — os números pinados não valem; teste pulado`);
      }
      // a nec de HOJE = o texto de ANTES (devolvido pelo _down) instalado em pg_temp
      const down = lerArq(DOWN);
      const m = down.match(NEC_RE_ANTES);
      expect(m, "o _down traz o texto de ANTES da nec").toBeTruthy();
      await cx.query(m![0].replace("public._plan_tecido_nec_variante_core", "pg_temp._nec_hoje").replace(/\s*;\s*$/, ""));
      await aplicarArquivo(cx, MIG);
      const hoje = soma(await necDe(cx, a, null, "pg_temp._nec_hoje"));
      const depois = soma(await necDe(cx, a, null));
      expect(hoje).toBeCloseTo(97417.25, 1);
      expect(depois).toBeCloseTo(101336.34, 1);
      // a decomposição, por um caminho INDEPENDENTE (por vaga, não por variante): a perda das linhas do ramo (a) + (enviada − o que o plano dava) nas vagas do ramo (b)
      const delta = await um<{ d: string }>(
        cx,
        `WITH vagas AS (SELECT sl.id, sl.modelo_id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id
                          JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id WHERE p.colecao_id = $1 AND p.tenant_id = $2),
              env AS (SELECT v.id AS slot_id, sum(ctv.metragem_enviada) AS e
                        FROM vagas v JOIN cad c ON c.modelo_id = v.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
                        JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id AND ctv.metragem_enviada > 0 AND ctv.variante_tecido_id IS NOT NULL
                        JOIN variantes_tecido vt ON vt.id = ctv.variante_tecido_id AND vt.artigo_id IS NOT NULL GROUP BY v.id),
              hoje AS (SELECT v.id AS slot_id,
                              coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1) AS base,
                              coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1) * coalesce(mt.loss_percent,0) / 100.0 AS perda
                         FROM vagas v LEFT JOIN modelos mo ON mo.id = v.modelo_id
                         JOIN plan_tecido_materiais mt ON mt.slot_id = v.id JOIN plan_tecido_variantes vv ON vv.material_id = mt.id
                         LEFT JOIN variantes_tecido vt ON vt.id = vv.variante_tecido_id
                        WHERE vv.variante_tecido_id IS NOT NULL
                          AND NOT ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' OR lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
                                   AND NOT EXISTS (SELECT 1 FROM cad cc WHERE cc.modelo_id = mo.id AND cc.enviado_corte))
                          AND coalesce(vt.artigo_id, mt.artigo_id) IS NOT NULL)
         SELECT ((SELECT coalesce(sum(perda),0) FROM hoje WHERE slot_id NOT IN (SELECT slot_id FROM env))
               + (SELECT coalesce(sum(e),0) FROM env)
               - (SELECT coalesce(sum(base),0) FROM hoje WHERE slot_id IN (SELECT slot_id FROM env)))::text AS d`,
        [a.col, a.tenant],
      );
      expect(depois - hoje).toBeCloseTo(Number(delta.d), 3);
      expect(depois - hoje).toBeCloseTo(101336.34 - 97417.25, 1);
    });
  });

  it("migration: md5 DEPOIS da nec == o do cabeçalho (ANTES = 825a4b1b…); ACL/atributos IGUAIS aos de antes; 1 assinatura por nome; o texto cita metragem_enviada e o helper", async () => {
    const t = lerArq(MIG);
    const bloco = /public\._plan_tecido_nec_variante_core\(uuid,uuid,uuid\[\]\)\n--     ANTES  ([0-9a-f]{32})[^\n]*\n--     DEPOIS ([0-9a-f]{32})/.exec(t);
    expect(bloco, "cabeçalho ACCEPTED-MD5 da nec (ANTES/DEPOIS)").toBeTruthy();
    const [, antesHdr, depoisHdr] = bloco!;
    expect(antesHdr).toBe(NEC_ANTES_MD5);
    expect((t.match(new RegExp(depoisHdr, "g")) ?? []).length).toBeGreaterThanOrEqual(2); // cabeçalho + guarda/pós (deriva-pins.pl exige >= 2)
    await withTx(async (cx) => {
      const atrib = async () =>
        (await um<{ a: string }>(
          cx,
          `SELECT coalesce(p.proacl::text,'') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text,'') || p.prorettype::regtype::text || p.proowner::regrole::text
                  || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid) AS a
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [NEC],
        )).a;
      expect(await md5Fn(cx, NEC), "a cópia segue no ANTES (a 370000 não é permanente)").toBe(NEC_ANTES_MD5);
      const a0 = await atrib();
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, NEC)).toBe(depoisHdr);
      expect(await atrib()).toBe(a0);
      const x = await um<{ n: string; src: string; segdef: boolean; stable: string }>(
        cx,
        `SELECT (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = '_plan_tecido_nec_variante_core')::text AS n,
                p.prosrc AS src, p.prosecdef AS segdef, p.provolatile::text AS stable
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [NEC],
      );
      expect(x.n).toBe("1");
      expect(x.src).toContain("metragem_enviada");
      expect(x.src).toContain("_plan_tecido_metros_variante");
      expect(x.segdef).toBe(true);
      expect(x.stable).toBe("s");
      for (const papel of ["public", "anon", "authenticated"]) {
        const r = await um<{ p: boolean }>(cx, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS p`, [papel, NEC]);
        expect(r.p, `EXECUTE para ${papel}`).toBe(false);
      }
      // 2ª aplicação = no-op (mesmo md5, mesma ACL)
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, NEC)).toBe(depoisHdr);
      expect(await atrib()).toBe(a0);
    });
  });

  it("guarda da ida: nec com outro texto = P0001 loss370_fn e NADA muda (nem o helper entra)", async () => {
    await withTx(async (cx) => {
      await cx.query(`CREATE OR REPLACE FUNCTION public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
        RETURNS TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
        AS $f$ SELECT NULL::uuid, NULL::uuid, 1::numeric WHERE false $f$`);
      const antes = await md5Fn(cx, NEC);
      const e = await tenta(cx, () => aplicarArquivo(cx, MIG));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_fn");
      expect(await md5Fn(cx, NEC)).toBe(antes);
      expect(await md5Fn(cx, SIG)).toBeNull();
    });
  });

  it("`_down`: devolve a nec ao ANTES (825a4b1b…) e apaga o helper; 2ª vez = no-op; a ida refaz (md5 DEPOIS igual)", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const depois = await md5Fn(cx, NEC);
      expect(depois).not.toBe(NEC_ANTES_MD5);
      await aplicarArquivo(cx, DOWN);
      expect(await md5Fn(cx, NEC)).toBe(NEC_ANTES_MD5);
      expect(await md5Fn(cx, SIG)).toBeNull();
      await aplicarArquivo(cx, DOWN); // idempotente
      expect(await md5Fn(cx, NEC)).toBe(NEC_ANTES_MD5);
      expect(await md5Fn(cx, SIG)).toBeNull();
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, NEC)).toBe(depois);
    });
  });

  it("`_down`: nec com outro texto = P0001 loss370_down e NADA muda", async () => {
    await withTx(async (cx) => {
      await aplicarArquivo(cx, MIG);
      await cx.query(`CREATE OR REPLACE FUNCTION public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
        RETURNS TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
        AS $f$ SELECT NULL::uuid, NULL::uuid, 1::numeric WHERE false $f$`);
      const antes = await md5Fn(cx, NEC);
      const e = await tenta(cx, () => aplicarArquivo(cx, DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(await md5Fn(cx, NEC)).toBe(antes);
      expect(await md5Fn(cx, SIG)).not.toBeNull();
    });
  });
});
