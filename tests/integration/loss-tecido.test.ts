// LOSS do tecido no Plan. Tecido — migration 20261231370000_loss_tecido_compra (+ `_down` em supabase/rollback/) — desenho
// docs/superpowers/specs/2026-12-17-loss-tecido-design.md. Este arquivo NASCE na T1 com o bloco "helper" (a fonte ÚNICA da conta de metros
// em SQL, `public._plan_tecido_metros_variante`, contra a MESMA fixture do TS: tests/fixtures/loss-tecido-casos.ts); a T2 acrescenta o bloco da
// necessidade (`_plan_tecido_nec_variante_core`, 2 ramos: perda no plano / metragem ENVIADA no card cortado) e a T3 o da prévia do pedido (`_plan_tecido_previa_pedido_core`:
// CTEs `cortado`/`cortado_nonsel`, `outras_col` em 2 ramos, chaves `cortado_*` na cobertura) + a migration inteira (ida/volta/LIFO/registro) + a paridade ao vivo (8.f, ativada na T4).
// DOIS MODOS (T1-M1): padrão (a cópia ainda NÃO recebeu a 370000 de forma permanente) e `LOSS_TXN=1` (db.ts aplica a 370000 DENTRO de cada txn). Os testes que afirmam o estado "antes" (helper ausente,
// nec 825a4b1b, `CREATE FUNCTION` do helper estranho…) rodam em `txAntes` = `withTx` + `voltaLossSePreciso` (no-op no modo padrão) — o MESMO teste vale nos dois modos e depois do deploy.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration é aplicada DENTRO da txn pelo harness (aplicarArquivo: sem
// BEGIN/COMMIT, NUNCA \i) e a cópia NÃO a recebe de forma permanente por este arquivo.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { CASOS_METROS, CASOS_CUSTO } from "../fixtures/loss-tecido-casos";
import { voltaLossSePreciso, lossViva, aplicaLoss, LOSS_MIG, LOSS_DOWN, LOSS_MD5, LOSS_SENTINELA, md5LossSucessor, marcadoresCortadoDo } from "./loss-helpers";
import { voltaLossgSePreciso } from "./lossg-helpers";
import { arvoreDaDemanda, necVivoPorVariante, aComprarVivoPorArtigo, reprovadoSaiDaDemanda, type CoberturaVarRow } from "@/lib/plan-tecido/calc";
import type { PtArvore } from "@/lib/plan-tecido/types";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231370000_loss_tecido_compra.sql";
const DOWN = "supabase/rollback/20261231370000_loss_tecido_compra_down.sql";
const SIG = "public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)";
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");

/**
 * Volta ao estado "antes" da 370000 NESTA txn, na ordem certa (LIFO): primeiro o que veio DEPOIS dela no 64º (a LOSS GERAL: a 440000 cita o helper `_plan_tecido_metros_variante`
 * em `_estoque_aviamento_core`, e o `_down` da 370000 recusa enquanto alguma função o citar; as sucessoras de outra frente, ex.: o corvo, saem antes de todos), depois a 370000.
 * Cada passo é no-op quando aquela frente não está viva (banco do 63º sem gancho, ou só com `LOSS_TXN=1`): o MESMO teste vale com o 64º aplicado e no 63º.
 */
async function voltaAteAntesDa370000(cx: PgClient): Promise<void> {
  await voltaLossgSePreciso(cx);
  await voltaLossSePreciso(cx);
}
/** `withTx` NORMALIZADO ao estado "antes" da 370000: se ela está viva nesta txn (gancho `LOSS_TXN=1`, ou a cópia pós-deploy) desfaz o 64º por cima e aplica o `_down` dela; no modo padrão é no-op. */
const txAntes = (fn: (cx: PgClient) => Promise<void>): Promise<void> =>
  withTx(async (cx) => {
    await voltaAteAntesDa370000(cx);
    await fn(cx);
  });
/** O literal acentuado do RAISE 42501 da prévia (a mensagem não muda; mesma exceção da 350000): única coisa não-ASCII da ida. */
const LITERAL_ACENTUADO = "'Coleção de outra loja.'";
const ASCII = /^[\x00-\x7F]*$/;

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
/** O texto de ANTES da prévia (o vivo na cópia antes da 370000) como o `_down` o devolve. */
const RE_PREVIA_ANTES_NO_DOWN = /CREATE OR REPLACE FUNCTION public\._plan_tecido_previa_pedido_core[\s\S]*?\$function\$\s*;/;

const HELPER_ESTRANHO = `CREATE FUNCTION public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric)
  RETURNS numeric LANGUAGE sql IMMUTABLE AS $f$ SELECT 1::numeric $f$`;

describe.skipIf(!RODA)("loss-tecido T1 — helper SQL `_plan_tecido_metros_variante` (a fonte única da conta de metros)", () => {
  it.each(CASOS_METROS)("SQL _plan_tecido_metros_variante $nome == fixture", async (c) => {
    await txAntes(async (cx) => {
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
    await txAntes(async (cx) => {
      const r = await um<{ v: string }>(cx, `SELECT public._custo_linha($1::numeric, $2::numeric, $3::numeric)::text AS v`, [c.preco, c.consumo, c.loss]);
      expect(Number(r.v)).toBeCloseTo(c.esperado, 9);
    });
  });

  it("helper: IMMUTABLE, search_path=public, NÃO strict, NÃO definer, 1 só assinatura, SEM execute para PUBLIC/anon/authenticated", async (ctx) => {
    await txAntes(async (cx) => {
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

  it("helper: nulos viram 0/1 (consumo/perda/grade null → 0; multiplicador null → 1; multiplicador 0 continua 0)", async (ctx) => {
    await txAntes(async (cx) => {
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

  it("helper: SEM arredondamento (4+ casas intactas — o round de 4 casas do déficit é da prévia, não daqui)", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const r = await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante(1.333333, 7, 3, 1)::text AS m`);
      expect(Number(r.m)).toBeCloseTo(4.27999893, 9); // 1,333333 × 1,07 × 3 — numeric exato, sem round (arredondar a 4 casas daria 4,2800)
    });
  });
});

describe.skipIf(!RODA)("loss-tecido T1/T2 — migration 20261231370000 (helper + necessidade) e o `_down`", () => {
  it("cabeçalho ACCEPTED-MD5 (lido pelo kit): helper NOVO, md5 DEPOIS = o do catálogo depois da ida; arquivo ASCII, 1 BEGIN/1 COMMIT", async (ctx) => {
    const t = lerArq(MIG);
    expect(t).toMatch(/ACCEPTED-MD5/);
    expect(t).toContain("public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)\n--     ANTES  (ausente: funcao NOVA)\n--     DEPOIS ");
    const depois = /DEPOIS ([0-9a-f]{32})/.exec(t)?.[1];
    expect(depois).toBeTruthy();
    expect((t.match(new RegExp(depois!, "g")) ?? []).length).toBeGreaterThanOrEqual(2); // cabeçalho + guarda/pós (deriva-pins.pl exige >= 2)
    expect(ASCII.test(t.split(LITERAL_ACENTUADO).join(""))).toBe(true); // a ida é ASCII salvo o literal do RAISE 42501 da prévia (a mensagem existente não muda)
    expect((t.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((t.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    expect(ASCII.test(lerArq(DOWN).replace(RE_NEC_ANTES_NO_DOWN, "").replace(RE_PREVIA_ANTES_NO_DOWN, ""))).toBe(true); // o _down traz o ANTES da nec e o da prévia byte a byte (os acentos dos comentários deles fazem parte do md5)
    await txAntes(async (cx) => {
      expect(await md5Fn(cx, SIG)).toBeNull(); // a cópia NÃO a recebe de forma permanente
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, SIG)).toBe(depois);
    });
  });

  it("ida idempotente: a 2ª aplicação é no-op (mesmo md5, mesma ACL)", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const m1 = await md5Fn(cx, SIG);
      const acl1 = (await um<{ a: string | null }>(cx, "SELECT proacl::text AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).a;
      await aplicarArquivo(cx, MIG);
      expect(await md5Fn(cx, SIG)).toBe(m1);
      expect((await um<{ a: string | null }>(cx, "SELECT proacl::text AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).a).toBe(acl1);
    });
  });

  it("guarda da ida: helper com outro texto = P0001 loss370_fn e NADA muda", async (ctx) => {
    await txAntes(async (cx) => {
      await cx.query(HELPER_ESTRANHO);
      const antes = await md5Fn(cx, SIG);
      const e = await tenta(cx, () => aplicarArquivo(cx, MIG));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_fn");
      expect(await md5Fn(cx, SIG)).toBe(antes);
    });
  });

  it("`_down`: apaga o helper; idempotente (2ª vez = no-op); a ida refaz", async (ctx) => {
    await txAntes(async (cx) => {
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

  it("`_down`: RECUSA (P0001 loss370_down) se alguma função de public cita o helper — e o helper fica", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      await cx.query(`CREATE FUNCTION public._l370_cita() RETURNS numeric LANGUAGE sql AS $f$ SELECT public._plan_tecido_metros_variante(1, 0, 1, 1) $f$`);
      const e = await tenta(cx, () => aplicarArquivo(cx, DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(await md5Fn(cx, SIG)).not.toBeNull();
    });
  });

  it("`_down`: helper com outro texto = P0001 loss370_down e NADA muda", async (ctx) => {
    await txAntes(async (cx) => {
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
  it("BTCC0541 (não cortado, 1,72 m × 104 pç × 1,05) nec = 187,824", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "BTCC0541")]);
      expect(ls).toHaveLength(1);
      expect(soma(ls)).toBeCloseTo(187.824, 6); // hoje 178,88 (sem a perda)
    });
  });

  it("OPVC1596 (cortado, enviada em 3 cores) nec = 541,80 e NÃO 630 pela grade", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "OPVC1596")]);
      expect(ls).toHaveLength(3);
      expect(soma(ls)).toBeCloseTo(541.8, 6);
      expect(soma(ls)).not.toBeCloseTo(630, 0); // a grade COM perda (o que o ramo (a) daria se o card cortado ficasse nele)
      expect(soma(ls)).not.toBeCloseTo(600, 0); // a grade SEM perda (a nec de hoje)
    });
  });

  it("OPVC1616 (cortado) nec = 432,00 (a enviada inclui o déficit de corte 144)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      await aplicarArquivo(cx, MIG);
      const ls = await necDe(cx, a, [await slotDe(cx, a, "OPVC1616")]);
      expect(ls).toHaveLength(6);
      expect(soma(ls)).toBeCloseTo(432, 6);
    });
  });

  it("§9: OPVL1520 (cortado, NENHUMA enviada > 0) fica no ramo (a) = 736,512 (grade × (1 + perda); hoje 701,44)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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

  it("§9: ao dar enviada > 0 a UMA cor de OPVL1520, o card inteiro passa ao ramo (b): as outras cores contam 0", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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

  it("[RF-1] cor da Explosão FORA do BOM da vaga entra pela enviada (teste sintético; sem caso real na cópia)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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

  it("reprovado NÃO cortado sai (cortado reprovado entra, como hoje); vaga sem card conta com perda; _slot_ids NULL = coleção inteira", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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

  it("reflexo (8.b): por variante de RESORT 27 cujas vagas são TODAS de cards não cortados/não reprovados com plano == card, nec == espelho da reserva_mod (CARD)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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
      if (puras.length < 50) return ctx.skip(`reflexo: só ${puras.length} variantes puras (esperado ~130) — o dado da cópia mudou`);
      for (const v of puras) {
        const esperado = [...card.entries()].filter(([k]) => k.endsWith(`|${v}`)).reduce((s, [, m]) => s + m, 0);
        expect(nec.get(v) ?? 0, `variante ${v}: nec (plano, com perda) == espelho da reserva (card, com perda)`).toBeCloseTo(esperado, 3);
      }
    });
  });

  it("RESORT 27 inteira: nec == t0-baseline (101.336,34 ±0,01; hoje 97.417,25) e nec_depois − nec_hoje == Σ perda (ramo a) + Σ(enviada − grade) (ramo b)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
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
        return ctx.skip(`RESORT 27 mudou desde a T0 (${JSON.stringify(dig)}) — os números pinados não valem`);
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

  it("migration: md5 DEPOIS da nec == o do cabeçalho (ANTES = 825a4b1b…); ACL/atributos IGUAIS aos de antes; 1 assinatura por nome; o texto cita metragem_enviada e o helper", async (ctx) => {
    const t = lerArq(MIG);
    const bloco = /public\._plan_tecido_nec_variante_core\(uuid,uuid,uuid\[\]\)\n--     ANTES  ([0-9a-f]{32})[^\n]*\n--     DEPOIS ([0-9a-f]{32})/.exec(t);
    expect(bloco, "cabeçalho ACCEPTED-MD5 da nec (ANTES/DEPOIS)").toBeTruthy();
    const [, antesHdr, depoisHdr] = bloco!;
    expect(antesHdr).toBe(NEC_ANTES_MD5);
    expect((t.match(new RegExp(depoisHdr, "g")) ?? []).length).toBeGreaterThanOrEqual(2); // cabeçalho + guarda/pós (deriva-pins.pl exige >= 2)
    await txAntes(async (cx) => {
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

  it("guarda da ida: nec com outro texto = P0001 loss370_fn e NADA muda (nem o helper entra)", async (ctx) => {
    await txAntes(async (cx) => {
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

  it("`_down`: devolve a nec ao ANTES (825a4b1b…) e apaga o helper; 2ª vez = no-op; a ida refaz (md5 DEPOIS igual)", async (ctx) => {
    await txAntes(async (cx) => {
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

  it("`_down`: nec com outro texto = P0001 loss370_down e NADA muda", async (ctx) => {
    await txAntes(async (cx) => {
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

// ======================================================================================================================================
// T3 — `_plan_tecido_previa_pedido_core`: CTEs `cortado`/`cortado_nonsel` (crédito do card CORTADO no déficit), `outras_col` em 2 ramos, chaves `cortado_baixado_m`/`cortado_credito_m`
// na cobertura, `nec_m` com 4 casas SÓ na saída. Números REAIS medidos na T0 (t0-baseline.md), Ave Rara / RESORT 27. Cenários SINTÉTICOS na txn revertida para o que a cópia não tem (Ruling 4/5).
// ======================================================================================================================================
const PREV = "public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])";
const PREV_ANTES_MD5 = "149ccb37cd945baa9665fcb2217ecc51";
const PREV_RE_DEPOIS_NA_IDA = /CREATE OR REPLACE FUNCTION public\._plan_tecido_previa_pedido_core[\s\S]*?\$function\$\s*;/;
const SIG_E1_MARCAS = "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)";
const SIG_SALVAR_CORE = "public._salvar_plan_tecido_core(uuid,jsonb,integer)";

type CobL = {
  artigo_id: string; variante_tecido_id: string; label: string; nec_m: number; estoque_m: number; deficit_m: number;
  recebido_m: number; prev_receb_m: number; fisico_m: number; reserva_outras_m: number; cortado_baixado_m?: number; cortado_credito_m?: number;
};
type Previa = {
  fornecedores: { itens: { artigo_id: string; variante_tecido_id: string; necessidade_m: number; estoque_m: number; deficit_m: number; qtd: number | null }[] }[];
  sem_fornecedor: unknown[];
  cobertura: CobL[];
  bloqueios: unknown[];
  outras_colecoes: { artigo_id: string; colecoes: { colecao_id: string; colecao_nome: string; nec_m: number; papel: string }[] }[];
};

/** A prévia (jsonb) da seleção de vagas (null = coleção inteira). `fn` = a função (default a pública; ou `pg_temp._algo`). */
async function previaDe(c: PgClient, a: Resort, slots: string[] | null, fn = PREV.replace(/\(.*$/, "")): Promise<Previa> {
  const r = await c.query(`SELECT ${fn}($1, $2, $3::uuid[]) AS p`, [a.tenant, a.col, slots]);
  return r.rows[0].p as Previa;
}
const somaCob = (p: Previa, k: "nec_m" | "deficit_m" | "cortado_credito_m" | "cortado_baixado_m") => p.cobertura.reduce((s, l) => s + Number(l[k] ?? 0), 0);
const cobDe = (p: Previa, v: string) => p.cobertura.find((l) => l.variante_tecido_id === v);

/** Todas as vagas do plano da coleção. */
async function vagasDe(c: PgClient, a: Resort): Promise<string[]> {
  return (await c.query(
    `SELECT sl.id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id
      WHERE p.colecao_id = $1 AND p.tenant_id = $2 ORDER BY sl.id`,
    [a.col, a.tenant],
  )).rows.map((r) => r.id as string);
}

/** `session_replication_role = replica` só durante `fn` (volta ao valor de antes): a preparação sintética não dispara gatilhos nem FK (a txn é revertida). Só na cópia local. */
async function semGatilhos<R>(c: PgClient, fn: () => Promise<R>): Promise<R> {
  const papel = (await um<{ v: string }>(c, "SELECT current_setting('session_replication_role') AS v")).v;
  await c.query("SET LOCAL session_replication_role = 'replica'");
  try {
    return await fn();
  } finally {
    await c.query(`SET LOCAL session_replication_role = '${papel}'`);
  }
}

/** Esvazia TODAS as fontes do `oc_link` da coleção (OC própria, aplicada, hint de slot, vínculo de card): a cobertura por OC some e o `cortado` credita TODA baixa de CAD cortado (OC fora do oc_link). */
async function esvaziaOcLink(c: PgClient, a: Resort): Promise<void> {
  await semGatilhos(c, async () => {
    await c.query(`DELETE FROM plan_tecido_ocs WHERE colecao_id = $1`, [a.col]);
    await c.query(`DELETE FROM plan_tecido_oc_aplicada WHERE colecao_id = $1`, [a.col]);
    await c.query(`DELETE FROM plan_tecido_slot_oc WHERE colecao_id = $1`, [a.col]);
    await c.query(`DELETE FROM modelo_tecido_oc_links WHERE modelo_id IN (SELECT id FROM modelos WHERE colecao_id = $1 AND tenant_id = $2)`, [a.col, a.tenant]);
  });
}

/**
 * Instala em pg_temp o texto de ANTES da prévia (o `_down` o guarda byte a byte). `comNecAntiga`: também o texto de ANTES da necessidade em `pg_temp._nec_hoje` e a prévia antiga passa a chamá-lo —
 * o "antes" REAL (conta sem perda, sem enviada, sem crédito); sem isso a prévia antiga lê a necessidade NOVA (isola só o que a T3 mudou na prévia).
 */
async function instalaPreviaAntes(c: PgClient, nome: string, comNecAntiga: boolean): Promise<string> {
  const down = lerArq(DOWN);
  const m = down.match(RE_PREVIA_ANTES_NO_DOWN);
  expect(m, "o _down traz o texto de ANTES da prévia").toBeTruthy();
  let txt = m![0].replace("public._plan_tecido_previa_pedido_core", `pg_temp.${nome}`).replace(/\s*;\s*$/, "");
  if (comNecAntiga) {
    const n = down.match(NEC_RE_ANTES);
    expect(n, "o _down traz o texto de ANTES da necessidade").toBeTruthy();
    await c.query(n![0].replace("public._plan_tecido_nec_variante_core", "pg_temp._nec_hoje").replace(/\s*;\s*$/, ""));
    expect(txt.split("public._plan_tecido_nec_variante_core(").length - 1, "chamadas da nec na prévia antiga").toBeGreaterThanOrEqual(3);
    txt = txt.split("public._plan_tecido_nec_variante_core(").join("pg_temp._nec_hoje(");
  }
  await c.query(txt);
  return `pg_temp.${nome}`;
}

/** Impressão digital dos dados do T0 (RESORT 27): se a cópia mudou, os números pinados não valem — o teste avisa e sai em vez de falhar à toa. */
async function resortIntacta(c: PgClient, a: Resort): Promise<boolean> {
  const d = await um<{ slots: string; cortados: string; com_env: string; ctv_env: string; soma_env: string; baixas: string; soma_baixas: string }>(
    c,
    `WITH sl AS (SELECT sl.id, sl.modelo_id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id
                   JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id WHERE p.colecao_id = $1 AND p.tenant_id = $2)
     SELECT (SELECT count(*) FROM sl)::text AS slots,
            (SELECT count(DISTINCT sl.modelo_id) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte)::text AS cortados,
            (SELECT count(DISTINCT sl.modelo_id) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
              JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS com_env,
            (SELECT count(*) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
              JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS ctv_env,
            (SELECT coalesce(sum(v.metragem_enviada),0) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
              JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)::text AS soma_env,
            (SELECT count(*) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN estoque_tecido_baixas b ON b.cad_id = c.id)::text AS baixas,
            (SELECT coalesce(sum(b.quantidade),0) FROM sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN estoque_tecido_baixas b ON b.cad_id = c.id)::text AS soma_baixas`,
    [a.col, a.tenant],
  );
  const ok = d.slots === "502" && d.cortados === "17" && d.com_env === "16" && d.ctv_env === "73" && Number(d.soma_env) === 7390.4 && d.baixas === "46" && Number(d.soma_baixas) === 5406.14;
  if (!ok) console.warn(`[loss-tecido T3] RESORT 27 mudou desde a T0 (${JSON.stringify(d)}) — os números pinados não valem; teste pulado`);
  return ok;
}

describe.skipIf(!RODA)("loss-tecido T3 — prévia do pedido: `cortado` (crédito do card cortado), `cortado_nonsel`, chaves `cortado_*`, `outras_col` em 2 ramos", () => {
  it("OPVC1596 (cortado): cortado_baixado_m = 541,80 e cortado_credito_m = 0 (3 OCs em oc_link COM card: a pedida bruta já cobre; nada 2×); déficit 0 nas 3 cores", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      const p = await previaDe(cx, a, [await slotDe(cx, a, "OPVC1596")]);
      expect(p.cobertura).toHaveLength(3);
      expect(somaCob(p, "nec_m")).toBeCloseTo(541.8, 3);
      expect(somaCob(p, "cortado_baixado_m")).toBeCloseTo(541.8, 4); // 247,00 + 127,80 + 167,00 (T0)
      expect(somaCob(p, "cortado_credito_m")).toBe(0);
      expect(somaCob(p, "deficit_m")).toBe(0);
      for (const l of p.cobertura) {
        expect(l).toHaveProperty("cortado_baixado_m");
        expect(l).toHaveProperty("cortado_credito_m");
      }
    });
  });

  it("OPVC1616 (cortado): crédito 206,22 (3 rolos FORA do oc_link: 64,22 / 96 / 46); baixado 288; o déficit de corte (144 = 3 forros × 48) segue 'a comprar'; nec 432,00", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      const p = await previaDe(cx, a, [await slotDe(cx, a, "OPVC1616")]);
      expect(p.cobertura).toHaveLength(6);
      expect(somaCob(p, "nec_m")).toBeCloseTo(432, 3);
      expect(somaCob(p, "cortado_baixado_m")).toBeCloseTo(288, 4);
      expect(somaCob(p, "cortado_credito_m")).toBeCloseTo(206.22, 4);
      const cred = p.cobertura.filter((l) => Number(l.cortado_credito_m) > 0).map((l) => Number(l.cortado_credito_m)).sort((x, y) => x - y);
      expect(cred).toHaveLength(3);
      expect(cred[0]).toBeCloseTo(46, 4);
      expect(cred[1]).toBeCloseTo(64.22, 4);
      expect(cred[2]).toBeCloseTo(96, 4);
      // forros: nada baixado, nada creditado, a enviada (48 m cada) segue "a comprar"
      const forros = p.cobertura.filter((l) => Number(l.cortado_baixado_m) === 0);
      expect(forros).toHaveLength(3);
      for (const f of forros) {
        expect(Number(f.nec_m)).toBeCloseTo(48, 3);
        expect(Number(f.deficit_m)).toBeCloseTo(48, 3);
      }
      expect(forros.reduce((s, f) => s + Number(f.deficit_m), 0)).toBeCloseTo(144, 3);
      // tecidos (com crédito): cobertos (as OCs vinculadas já cobrem a nec; o crédito não é o que zera aqui — Ruling 4)
      for (const l of p.cobertura.filter((x) => Number(x.cortado_credito_m) > 0)) expect(Number(l.deficit_m)).toBe(0);
    });
  });

  it("[RF-3] baixa sem oc_tecido_item_id é INALCANÇÁVEL (a coluna é NOT NULL): o `left join` fica inofensivo e o teste avisa se um dia a coluna aceitar NULL", async (ctx) => {
    await txAntes(async (cx) => {
      const r = await um<{ n: string }>(cx, `SELECT is_nullable AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'estoque_tecido_baixas' AND column_name = 'oc_tecido_item_id'`);
      expect(r.n, "se virar YES: criar o teste real do [RF-3] (baixa sem item entra em baixado_m, crédito 0) e tirar este").toBe("NO");
      await aplicarArquivo(cx, MIG);
      const src = (await um<{ s: string }>(cx, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [PREV])).s;
      expect(src).toContain("left join ocs_tecido_itens it on it.id = b.oc_tecido_item_id"); // o left join (e o `oc.id is not null` do filtro de crédito) seguem lá
      expect(src).toContain("oc.id is not null");
    });
  });

  it("o déficit DESCONTA o crédito (Ruling 4): identidade deficit_m == max(0, deficit_sem_crédito − cortado_credito_m) em TODAS as coleções (e seleções) do banco; cobertura traz as 2 chaves", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      // a MESMA prévia DEPOIS sem a linha `- coalesce(ct.credito_m,0)`: o que o déficit seria sem o crédito
      const m = lerArq(MIG).match(PREV_RE_DEPOIS_NA_IDA);
      expect(m, "a ida traz o texto DEPOIS da prévia").toBeTruthy();
      const linha = /\n[ \t]*- coalesce\(ct\.credito_m,0\)[^\n]*/g;
      expect((m![0].match(linha) ?? []).length, "a linha do crédito ocorre 1×").toBe(1);
      await cx.query(m![0].replace("public._plan_tecido_previa_pedido_core", "pg_temp._previa_sem_credito").replace(linha, "").replace(/\s*;\s*$/, ""));
      let linhas = 0;
      let comCredito = 0;
      const planos = (await cx.query(`SELECT tenant_id AS tenant, colecao_id AS col FROM plan_tecido ORDER BY 1, 2`)).rows as Resort[];
      expect(planos.length).toBeGreaterThan(0);
      for (const a of planos) {
        const vagas = await vagasDe(cx, a);
        for (const slots of [null, vagas.slice(0, 5), vagas.slice(-40)]) {
          const novo = await previaDe(cx, a, slots);
          const sem = await previaDe(cx, a, slots, "pg_temp._previa_sem_credito");
          const semPorV = new Map(sem.cobertura.map((l) => [l.variante_tecido_id, l]));
          expect(novo.cobertura.length).toBe(sem.cobertura.length);
          for (const l of novo.cobertura) {
            const s = semPorV.get(l.variante_tecido_id)!;
            const cred = Number(l.cortado_credito_m);
            expect(Number(l.deficit_m), `${a.col} ${l.variante_tecido_id}`).toBeCloseTo(Math.max(0, Number(s.deficit_m) - cred), 3);
            expect(Number(s.cortado_credito_m)).toBe(cred); // o texto de comparação só tira a LINHA do déficit; a coluna do crédito segue igual
            linhas++;
            if (cred > 0) comCredito++;
          }
        }
      }
      expect(linhas).toBeGreaterThan(300);
      expect(comCredito, "fixture: a cópia tem linhas com crédito (rolos de OPVC1616/OPVL1514)").toBeGreaterThan(0);
    });
  });

  it("SINTÉTICO — o crédito entra no déficit: OC FORA do oc_link credita a baixa inteira (déficit = nec − crédito, com clamp em 0); a prévia ANTIGA pedia tudo de novo", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      const slot = await slotDe(cx, a, "OPVC1616");
      const antiga = await instalaPreviaAntes(cx, "_previa_so_texto_antigo", false); // prévia antiga lendo a nec NOVA: isola o que a T3 mudou
      await esvaziaOcLink(cx, a); // sem oc_link: a cobertura por OC some e TODA baixa do cortado vira crédito
      const p = await previaDe(cx, a, [slot]);
      const old = await previaDe(cx, a, [slot], antiga);
      // tecidos: nec 96, baixado 96 (rolo fora + OC agora fora) -> crédito 96 -> déficit 0; antes (texto antigo) pedia os 96 de novo
      const tec = p.cobertura.filter((l) => Number(l.cortado_baixado_m) > 0);
      expect(tec).toHaveLength(3);
      for (const l of tec) {
        expect(Number(l.nec_m)).toBeCloseTo(96, 3);
        expect(Number(l.cortado_credito_m)).toBeCloseTo(Number(l.cortado_baixado_m), 6); // tudo credita (nenhuma OC em oc_link)
        expect(Number(l.deficit_m)).toBe(0);
        expect(Number(cobDe(old, l.variante_tecido_id)!.deficit_m), "a prévia ANTIGA (sem crédito) pede de novo o que já cortou").toBeCloseTo(96, 3);
      }
      expect(somaCob(p, "deficit_m")).toBeCloseTo(144, 3); // só os 3 forros (48 m cada, nada baixado)
      expect(somaCob(old, "deficit_m")).toBeCloseTo(432, 3);
      // crédito PARCIAL: a baixa do AZUL BEBÊ cai de 96 para 40 -> crédito 40 -> déficit = 96 − 40 = 56 (nec − crédito, sem clamp)
      const azul = cobDe(p, "de797a31-8337-4138-ac41-28dc79d0ef2c")!; // AZUL BEBÊ: UMA baixa de 96 (as outras 2 cores somam 96 em 2 baixas)
      expect(Number(azul.cortado_baixado_m)).toBeCloseTo(96, 6);
      await semGatilhos(cx, () =>
        cx.query(
          `UPDATE estoque_tecido_baixas b SET quantidade = 40 FROM cad c WHERE b.cad_id = c.id AND b.variante_tecido_id = $1 AND c.modelo_id = (SELECT modelo_id FROM plan_tecido_slots WHERE id = $2) AND b.quantidade = 96`,
          [azul.variante_tecido_id, slot],
        ),
      );
      const p2 = await previaDe(cx, a, [slot]);
      const l2 = cobDe(p2, azul.variante_tecido_id)!;
      expect(Number(l2.cortado_credito_m)).toBeCloseTo(40, 6);
      expect(Number(l2.deficit_m)).toBeCloseTo(56, 3);
      // crédito MAIOR que a nec (baixa de 200 > 96): clamp em 0, nunca negativo
      await semGatilhos(cx, () => cx.query(`UPDATE estoque_tecido_baixas b SET quantidade = 200 FROM cad c WHERE b.cad_id = c.id AND b.variante_tecido_id = $1 AND b.quantidade = 40`, [azul.variante_tecido_id]));
      const l3 = cobDe(await previaDe(cx, a, [slot]), azul.variante_tecido_id)!;
      expect(Number(l3.cortado_credito_m)).toBeCloseTo(200, 6);
      expect(Number(l3.deficit_m)).toBe(0);
    });
  });

  it("SINTÉTICO — as fontes do crédito: ROLO avulso e OC 'aplicada pura' creditam; OC PRÓPRIA, OC em oc_link com card e ROLO separado de OC que já cobre a coleção NÃO (a pedida bruta já cobre; nada 2×)", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      const slot = await slotDe(cx, a, "OPVC1616");
      const oc = async (numero: string) => (await um<{ id: string }>(cx, `SELECT id FROM ocs_tecido WHERE tenant_id = $1 AND numero_pedido = $2`, [a.tenant, numero])).id;
      const creditoPorCor = async () => {
        // 5f66d506 = PRETO (rolo 46 + OC 10054644 50), 70c47160 = AMARELO (rolo 64,22 + OC 10106488 31,78)
        const p = await previaDe(cx, a, [slot]);
        return { preto: Number(cobDe(p, "5f66d506-07c9-4db8-b8c7-e328ebfb89b9")!.cortado_credito_m), amarelo: Number(cobDe(p, "70c47160-02f1-4af7-85d6-092de1a854e3")!.cortado_credito_m) };
      };
      // real: só os rolos creditam (as 2 OCs normais estão em oc_link COM card)
      const real = await creditoPorCor();
      expect(real.preto).toBeCloseTo(46, 6);
      expect(real.amarelo).toBeCloseTo(64.22, 6);
      const o1 = await oc("10054644"); // 50 m do PRETO
      const o2 = await oc("10106488"); // 31,78 m do AMARELO
      // (4) [I-1 da revisão] ROLO SEPARADO de uma OC que já cobre a coleção: o rolo do PRETO (46 m) passa a ter como origem o item PRETO da 10054644 (em oc_link COM card). A pedida bruta
      // dessa OC já contém os metros do rolo (o `rolo_supply` EXCLUI esse rolo pelo mesmo motivo): creditar a baixa dele somaria de novo -> crédito 0. (Rolo AVULSO, sem origem, segue creditando: o real acima.)
      const rolo = await oc("RMI2608160000000016");
      const itemOrigem = (await um<{ id: string }>(cx, `SELECT id FROM ocs_tecido_itens WHERE oc_tecido_id = $1 AND variante_tecido_id = '5f66d506-07c9-4db8-b8c7-e328ebfb89b9' AND NOT coalesce(cancelado,false) ORDER BY id LIMIT 1`, [o1])).id;
      await semGatilhos(cx, () => cx.query(`UPDATE ocs_tecido SET rolo_origem_item_id = $2 WHERE id = $1`, [rolo, itemOrigem]));
      const c4 = await creditoPorCor();
      expect(c4.preto, "rolo separado de OC em oc_link com card: NÃO credita (a pedida bruta da OC de origem já cobre)").toBeCloseTo(0, 6);
      expect(c4.amarelo, "o rolo avulso do AMARELO segue creditando").toBeCloseTo(64.22, 6);
      // (1) 10054644 vira "aplicada pura": sai de TODA fonte de uso real (vínculo de card, hint de slot, própria) e fica só em plan_tecido_oc_aplicada -> has_card = false -> credita
      await semGatilhos(cx, async () => {
        await cx.query(`DELETE FROM modelo_tecido_oc_links WHERE oc_tecido_item_id IN (SELECT id FROM ocs_tecido_itens WHERE oc_tecido_id = $1)`, [o1]);
        await cx.query(`DELETE FROM plan_tecido_slot_oc WHERE oc_tecido_id = $1`, [o1]);
        await cx.query(`DELETE FROM plan_tecido_ocs WHERE oc_tecido_id = $1`, [o1]);
        await cx.query(`DELETE FROM plan_tecido_oc_aplicada WHERE oc_tecido_id = $1`, [o1]);
        await cx.query(`INSERT INTO plan_tecido_oc_aplicada (tenant_id, colecao_id, oc_tecido_id) VALUES ($1, $2, $3)`, [a.tenant, a.col, o1]);
      });
      const c1 = await creditoPorCor();
      // a OC de origem do rolo do PRETO deixou de cobrir a coleção (só aplicada, sem uso real): o rolo volta a creditar (46) + a baixa da própria OC (50) = 96
      expect(c1.preto, "aplicada pura (sem uso real) credita a baixa da OC — e o rolo cuja origem ela era volta a creditar").toBeCloseTo(96, 6);
      expect(c1.amarelo).toBeCloseTo(64.22, 6);
      // (2) 10106488 vira PRÓPRIA da coleção: owned -> a pedida bruta cobre -> NÃO credita (continua 64,22 = só o rolo)
      await semGatilhos(cx, async () => {
        await cx.query(`DELETE FROM plan_tecido_ocs WHERE oc_tecido_id = $1`, [o2]);
        await cx.query(`INSERT INTO plan_tecido_ocs (tenant_id, colecao_id, oc_tecido_id) VALUES ($1, $2, $3)`, [a.tenant, a.col, o2]);
      });
      expect((await creditoPorCor()).amarelo).toBeCloseTo(64.22, 6);
      // (3) 10106488 SAI de qualquer ligação com a coleção: fora do oc_link -> credita (31,78 + 64,22 = 96)
      await semGatilhos(cx, async () => {
        await cx.query(`DELETE FROM plan_tecido_ocs WHERE oc_tecido_id = $1`, [o2]);
        await cx.query(`DELETE FROM modelo_tecido_oc_links WHERE oc_tecido_item_id IN (SELECT id FROM ocs_tecido_itens WHERE oc_tecido_id = $1)`, [o2]);
        await cx.query(`DELETE FROM plan_tecido_slot_oc WHERE oc_tecido_id = $1`, [o2]);
        await cx.query(`DELETE FROM plan_tecido_oc_aplicada WHERE oc_tecido_id = $1`, [o2]);
      });
      expect((await creditoPorCor()).amarelo).toBeCloseTo(96, 6);
    });
  });

  it("[RF-5] SINTÉTICO — seleção com a vaga CORTADA FORA dela: nonsel_net = nec dos não selecionados − crédito deles (devolve ao pool próprio o que saiu de rolo); a prévia ANTIGA comia o pool; `_slot_ids` NULL == coleção cheia", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      // `_slot_ids` NULL == coleção cheia (a seleção de TODAS as vagas): cortado_nonsel fica vazia nos dois casos — ANTES de qualquer montagem do cenário
      const todas = await vagasDe(cx, a);
      const nulo = await previaDe(cx, a, null);
      const cheia = await previaDe(cx, a, todas);
      expect(cheia.cobertura.length).toBe(nulo.cobertura.length);
      expect(nulo.cobertura.length).toBe(202);
      const nuloPorV = new Map(nulo.cobertura.map((l) => [l.variante_tecido_id, l]));
      for (const l of cheia.cobertura) {
        const n = nuloPorV.get(l.variante_tecido_id)!;
        expect(Number(l.deficit_m), l.variante_tecido_id).toBeCloseTo(Number(n.deficit_m), 3);
        expect(Number(l.nec_m)).toBeCloseTo(Number(n.nec_m), 3);
        expect(Number(l.cortado_credito_m)).toBeCloseTo(Number(n.cortado_credito_m), 3);
      }
      const V = "de797a31-8337-4138-ac41-28dc79d0ef2c"; // AZUL BEBÊ (tecido): OPVC1616 (cortada, FORA da seleção) baixou 96 m de um rolo; OPVL1520 (a seleção) também usa
      const sel = [await slotDe(cx, a, "OPVL1520")];
      const compl = todas.filter((s2) => s2 !== sel[0]);
      const art = (await um<{ a: string }>(cx, `SELECT artigo_id AS a FROM variantes_tecido WHERE id = $1`, [V])).a;
      const nec = async (slots: string[]) => soma((await necDe(cx, a, slots)).filter((l) => l.v === V));
      const N = await nec(compl); // nec dos NÃO selecionados (cortada inclusive)
      const necS = await nec(sel);
      expect(necS).toBeGreaterThan(0);
      // uma OC não-rolo da variante (a fixture é OBRIGATÓRIA: a única de AZUL BEBÊ na cópia é a 10106488 — baixa NÃO mexe na `oc_pedida`, que é a pedida bruta)
      const item = await um<{ id: string; oc: string; kg: boolean; rend: string | null } | undefined>(
        cx,
        `SELECT it.id, it.oc_tecido_id AS oc, (ar.unidade_medida = 'kg') AS kg, ar.rendimento::text AS rend
           FROM ocs_tecido_itens it JOIN ocs_tecido oc ON oc.id = it.oc_tecido_id AND oc.tenant_id = $1 AND NOT coalesce(oc.is_rolo, false)
           JOIN artigos ar ON ar.id = it.artigo_id
          WHERE it.variante_tecido_id = $2 AND it.artigo_id = $3 AND NOT coalesce(it.cancelado, false) AND (ar.unidade_medida <> 'kg' OR coalesce(ar.rendimento, 0) > 0)
          ORDER BY it.quantidade_pedida DESC, it.id LIMIT 1`,
        [a.tenant, V, art],
      );
      expect(item, "fixture [RF-5]: OC não-rolo com item da variante AZUL BEBÊ (a 10106488 na cópia) — sem ela o teste não prova o nonsel_net").toBeTruthy();
      await esvaziaOcLink(cx, a); // oc_link = só o que eu montar: TODA baixa credita (OC fora)
      // C = o que os cortados NÃO selecionados baixaram dessa variante (independente da função: direto do ledger), SEM o que veio da OC própria que vou montar (essa não credita: a pedida bruta cobre)
      const C = Number(
        (await um<{ c: string }>(
          cx,
          `SELECT coalesce(sum(b.quantidade),0)::text AS c
             FROM estoque_tecido_baixas b JOIN cad c ON c.id = b.cad_id AND c.enviado_corte
             JOIN ocs_tecido_itens bi ON bi.id = b.oc_tecido_item_id JOIN ocs_tecido boc ON boc.id = bi.oc_tecido_id
            WHERE b.tenant_id = $1 AND b.variante_tecido_id = $2
              AND boc.id <> $4 AND coalesce(boc.rolo_origem_item_id, '00000000-0000-0000-0000-000000000000'::uuid) NOT IN (SELECT id FROM ocs_tecido_itens WHERE oc_tecido_id = $4)
              AND EXISTS (SELECT 1 FROM plan_tecido_slots sl WHERE sl.modelo_id = c.modelo_id AND sl.id = ANY($3::uuid[]))
              AND EXISTS (SELECT 1 FROM cad_tecidos ct JOIN cad_tecido_variantes v ON v.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND v.metragem_enviada > 0 AND v.variante_tecido_id IS NOT NULL)`,
          [a.tenant, V, compl, item!.oc],
        )).c,
      );
      expect(C, "o rolo de 96 m do AZUL BEBÊ (OPVC1616) credita").toBeGreaterThanOrEqual(96 - 1e-6);
      // uma OC PRÓPRIA da coleção com a pedida P = N − C + δ (δ = metade do menor entre o crédito e a nec da seleção): com nonsel_net o pool sobra δ; com a conta antiga (nonsel cheio) P − N < 0 -> 0
      const d = Math.min(C, necS) / 2;
      const P = N - C + d;
      expect(P).toBeGreaterThan(0);
      await semGatilhos(cx, async () => {
        await cx.query(`UPDATE ocs_tecido_itens SET cancelado = true WHERE oc_tecido_id = $1 AND id <> $2 AND variante_tecido_id = $3`, [item!.oc, item!.id, V]);
        await cx.query(`UPDATE ocs_tecido_itens SET quantidade_pedida = $2 WHERE id = $1`, [item!.id, item!.kg ? P / Number(item!.rend) : P]);
        await cx.query(`INSERT INTO plan_tecido_ocs (tenant_id, colecao_id, oc_tecido_id) VALUES ($1, $2, $3)`, [a.tenant, a.col, item!.oc]);
      });
      const antiga = await instalaPreviaAntes(cx, "_previa_so_texto_antigo", false);
      const novo = cobDe(await previaDe(cx, a, sel), V)!;
      const velho = cobDe(await previaDe(cx, a, sel, antiga), V)!;
      expect(Number(novo.nec_m)).toBeCloseTo(necS, 3);
      expect(Number(novo.cortado_credito_m)).toBe(0); // a vaga da seleção (ramo a) não baixou nada
      expect(Number(velho.deficit_m), "conta ANTIGA: o pool próprio (P) perde TODA a nec dos não selecionados (inclusive os metros que saíram de rolo) -> nada sobra").toBeCloseTo(necS, 3);
      expect(Number(novo.deficit_m), "nonsel_net: o pool sobra δ = metade do menor entre o crédito e a nec").toBeCloseTo(necS - d, 3);
      expect(Number(novo.deficit_m)).toBeLessThan(Number(velho.deficit_m));
    });
  });

  it("outras_col (8.e): Σ nec_m por (artigo, coleção) das `outras_colecoes` == Σ nec_variante_core DAQUELA coleção, para TODAS as coleções do banco (e nenhuma coleção/artigo sobra ou falta)", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const planos = (await cx.query(`SELECT tenant_id AS tenant, colecao_id AS col FROM plan_tecido ORDER BY 1, 2`)).rows as Resort[];
      expect(planos.length).toBeGreaterThan(1);
      let pares = 0;
      for (const a of planos) {
        const p = await previaDe(cx, a, null);
        const artigos = new Set(p.cobertura.map((l) => l.artigo_id));
        const doServidor = new Map<string, number>(); // `${artigo}|${coleção}` -> Σ papéis
        for (const o of p.outras_colecoes) {
          expect(artigos.has(o.artigo_id), "outras_colecoes só traz artigos da coleção atual").toBe(true);
          for (const c of o.colecoes) {
            expect(["principal", "substituto"]).toContain(c.papel);
            doServidor.set(`${o.artigo_id}|${c.colecao_id}`, (doServidor.get(`${o.artigo_id}|${c.colecao_id}`) ?? 0) + Number(c.nec_m));
          }
        }
        // o esperado, por coleção, da própria necessidade (core): Σ por artigo > 0, só artigos da coleção atual
        const esperado = new Map<string, number>();
        for (const b of planos) {
          if (b.tenant !== a.tenant || b.col === a.col) continue;
          const porArtigo = new Map<string, number>();
          for (const l of await necDe(cx, b, null)) porArtigo.set(l.artigo_id, (porArtigo.get(l.artigo_id) ?? 0) + l.n);
          for (const [art, n] of porArtigo) if (artigos.has(art) && n > 1e-9) esperado.set(`${art}|${b.col}`, n);
        }
        expect([...doServidor.keys()].sort(), `coleção ${a.col}: conjunto (artigo, coleção)`).toEqual([...esperado.keys()].sort());
        for (const [k, n] of esperado) expect(doServidor.get(k)!, `${a.col} ${k}`).toBeCloseTo(n, 2); // round(,4) por papel: tolerância 0,01
        pares += esperado.size;
      }
      expect(pares, "fixture: a cópia tem artigos compartilhados entre coleções").toBeGreaterThan(10);
    });
  });

  it("RESORT 27 inteira: Σ nec_m 101.336,34 · Σ deficit_m 30.667,07 · 202 linhas · Σ cortado_credito_m 427,22 (4 baixas FIFO em rolos) · Σ baixado 5.406,14 == t0-baseline (±0,01); nec_m com ≤ 4 casas", async (ctx) => {
    await txAntes(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicarArquivo(cx, MIG);
      const p = await previaDe(cx, a, null);
      expect(p.cobertura).toHaveLength(202);
      expect(somaCob(p, "nec_m")).toBeCloseTo(101336.34, 1);
      expect(somaCob(p, "deficit_m")).toBeCloseTo(30667.07, 1);
      expect(somaCob(p, "cortado_credito_m")).toBeCloseTo(427.22, 2); // 427,22 + 0 de OCs fora do oc_link (T0: nenhuma baixa em OC fora do oc_link nem aplicada pura)
      expect(somaCob(p, "cortado_baixado_m")).toBeCloseTo(5406.14, 2);
      // nec_m sai com no máximo 4 casas (o helper não arredonda; a prévia arredonda SÓ na saída — T2-M2)
      const raw = (await cx.query(`SELECT jsonb_path_query_array(public._plan_tecido_previa_pedido_core($1,$2,NULL), '$.cobertura[*].nec_m')::text AS t`, [a.tenant, a.col])).rows[0].t as string;
      for (const m of raw.matchAll(/(-?\d+)(?:\.(\d+))?/g)) expect((m[2] ?? "").length, `nec_m ${m[0]}`).toBeLessThanOrEqual(4);
      for (const f of p.fornecedores) for (const it of f.itens) expect(Math.abs(it.necessidade_m * 1e4 - Math.round(it.necessidade_m * 1e4))).toBeLessThan(1e-6);
      // o conjunto de (artigo, variante) é o MESMO de antes (T0: 0 novas, 0 sumidas) — comparado com a prévia ANTIGA sobre a nec ANTIGA
      const hoje = await instalaPreviaAntes(cx, "_previa_hoje", true);
      const antes = await previaDe(cx, a, null, hoje);
      expect(antes.cobertura).toHaveLength(202);
      expect(somaCob(antes, "nec_m")).toBeCloseTo(97417.25, 1);
      expect(somaCob(antes, "deficit_m")).toBeCloseTo(29247.66, 1);
      expect([...antes.cobertura.map((l) => `${l.artigo_id}|${l.variante_tecido_id}`)].sort()).toEqual([...p.cobertura.map((l) => `${l.artigo_id}|${l.variante_tecido_id}`)].sort());
      // regra: déficit sobe em 95 linhas, desce em 6, igual em 101; 10 linhas passam de 0 a > 0 (T0 §c.2, Ruling 7)
      const antPorV = new Map(antes.cobertura.map((l) => [l.variante_tecido_id, l]));
      let sobe = 0, desce = 0, igual = 0, zeroAPos = 0;
      for (const l of p.cobertura) {
        const d0 = Number(antPorV.get(l.variante_tecido_id)!.deficit_m);
        const d1 = Number(l.deficit_m);
        if (d1 > d0 + 5e-5) sobe++;
        else if (d1 < d0 - 5e-5) desce++;
        else igual++;
        if (d0 === 0 && d1 > 0) zeroAPos++;
      }
      expect({ sobe, desce, igual, zeroAPos }).toEqual({ sobe: 95, desce: 6, igual: 101, zeroAPos: 10 });
    });
  });

  it("aditivo (8.g): estoque_m/fisico_m/recebido_m/prev_receb_m/reserva_outras_m IGUAIS ao ANTES (prévia antiga sobre a nec antiga) em todas as coleções, com e sem seleção; qtd igual onde o déficit é igual", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const hoje = await instalaPreviaAntes(cx, "_previa_hoje", true);
      const planos = (await cx.query(`SELECT tenant_id AS tenant, colecao_id AS col FROM plan_tecido ORDER BY 1, 2`)).rows as Resort[];
      const aRes = await resort27(cx);
      let comparadas = 0;
      let qtdIguais = 0;
      for (const a of planos) {
        const vagas = await vagasDe(cx, a);
        for (const slots of [null, vagas.slice(0, 3)]) {
          const novo = await previaDe(cx, a, slots);
          const velho = await previaDe(cx, a, slots, hoje);
          const velhoPorK = new Map(velho.cobertura.map((l) => [`${l.artigo_id}|${l.variante_tecido_id}`, l]));
          const noDois = novo.cobertura.filter((l) => velhoPorK.has(`${l.artigo_id}|${l.variante_tecido_id}`));
          if (aRes && a.col === aRes.col) expect(noDois.length, "RESORT 27: o conjunto de linhas é o mesmo (T0)").toBe(novo.cobertura.length);
          for (const l of noDois) {
            const v = velhoPorK.get(`${l.artigo_id}|${l.variante_tecido_id}`)!;
            for (const k of ["estoque_m", "fisico_m", "recebido_m", "prev_receb_m", "reserva_outras_m"] as const)
              expect(Number(l[k]), `${a.col} ${l.variante_tecido_id} ${k}`).toBeCloseTo(Number(v[k]), 6);
            comparadas++;
          }
          // qtd (fornecedores[].itens[]): igual onde o déficit é igual
          const qtdV = new Map(velho.fornecedores.flatMap((f) => f.itens).map((i) => [`${i.artigo_id}|${i.variante_tecido_id}`, i]));
          for (const i of novo.fornecedores.flatMap((f) => f.itens)) {
            const v = qtdV.get(`${i.artigo_id}|${i.variante_tecido_id}`);
            if (v && Math.abs(Number(v.deficit_m) - Number(i.deficit_m)) < 5e-5) {
              expect(i.qtd, `qtd ${i.variante_tecido_id}`).toBe(v.qtd);
              expect(Number(i.estoque_m)).toBeCloseTo(Number(v.estoque_m), 6);
              qtdIguais++;
            }
          }
          // as chaves de topo não mudam (só o conteúdo)
          expect(Object.keys(novo).sort()).toEqual(Object.keys(velho).sort());
        }
      }
      expect(comparadas).toBeGreaterThan(300);
      expect(qtdIguais).toBeGreaterThan(20);
    });
  });
});

// ======================================================================================================================================
// T3 — a migration INTEIRA (3 funções): ida idempotente, guarda, pós-condição, `_down`, LIFO com os inversos antigos, 350000 independente, registro/harness.
// ======================================================================================================================================
const SIGS3 = Object.keys(LOSS_MD5);
const atribDe = async (c: PgClient, sig: string) =>
  (await um<{ a: string }>(
    c,
    `SELECT coalesce(p.proacl::text,'') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text,'') || p.prorettype::regtype::text || p.proowner::regrole::text
            || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid) AS a
       FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
    [sig],
  )).a;
const PREVIA_ESTRANHA = `CREATE OR REPLACE FUNCTION public._plan_tecido_previa_pedido_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
  RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ begin return '{}'::jsonb; end $f$`;

describe.skipIf(!RODA)("loss-tecido T3 — migration das 3 funções: ida/volta/LIFO/registro", () => {
  it("ida: md5 DEPOIS das 3 == o cabeçalho ACCEPTED-MD5 == LOSS_MD5; ACL/atributos da nec e da prévia IGUAIS; 1 assinatura por nome; a prévia cita cortado_credito_m e o helper; 2ª ida = no-op", async (ctx) => {
    const t = lerArq(MIG);
    await txAntes(async (cx) => {
      const antesAtrib = { nec: await atribDe(cx, NEC), prev: await atribDe(cx, PREV) };
      expect(await md5Fn(cx, PREV), "a cópia segue no ANTES (a 370000 não é permanente)").toBe(PREV_ANTES_MD5);
      await aplicarArquivo(cx, MIG);
      for (const sig of SIGS3) {
        expect(await md5Fn(cx, sig), sig).toBe(LOSS_MD5[sig].depois);
        const nome = sig.replace(/^public\./, "").replace(/\(.*$/, "");
        const n = await um<{ n: string }>(cx, `SELECT count(*)::text AS n FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = $1`, [nome]);
        expect(n.n, `1 assinatura de ${nome}`).toBe("1");
        // cada md5 DEPOIS aparece >= 2× no arquivo: cabeçalho + guarda/pós (deriva-pins.pl exige)
        expect((t.match(new RegExp(LOSS_MD5[sig].depois, "g")) ?? []).length, `${nome} DEPOIS no arquivo`).toBeGreaterThanOrEqual(2);
      }
      expect(await atribDe(cx, NEC)).toBe(antesAtrib.nec);
      expect(await atribDe(cx, PREV)).toBe(antesAtrib.prev);
      const src = (await um<{ s: string }>(cx, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [PREV])).s;
      expect(src).toContain("cortado_credito_m");
      expect(src).toContain("_plan_tecido_metros_variante");
      for (const papel of ["public", "anon", "authenticated"]) {
        const r = await um<{ p: boolean }>(cx, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS p`, [papel, PREV]);
        expect(r.p, `EXECUTE da prévia para ${papel}`).toBe(false);
      }
      await aplicarArquivo(cx, MIG); // idempotente
      for (const sig of SIGS3) expect(await md5Fn(cx, sig), sig).toBe(LOSS_MD5[sig].depois);
      expect(await atribDe(cx, PREV)).toBe(antesAtrib.prev);
    });
  });

  it("guarda da ida: prévia com outro texto = P0001 loss370_fn e NADA muda (nem o helper nem a nec entram)", async (ctx) => {
    await txAntes(async (cx) => {
      await cx.query(PREVIA_ESTRANHA);
      const [pAntes, nAntes] = [await md5Fn(cx, PREV), await md5Fn(cx, NEC)];
      const e = await tenta(cx, () => aplicarArquivo(cx, MIG));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_fn");
      expect(await md5Fn(cx, PREV)).toBe(pAntes);
      expect(await md5Fn(cx, NEC)).toBe(nAntes);
      expect(await md5Fn(cx, SIG)).toBeNull();
    });
  });

  it("`_down`: volta as 3 aos ANTES (825a4b1b / 149ccb37) e DROPA o helper; ACL igual; 2ª vez = no-op; a ida refaz (md5 DEPOIS iguais)", async (ctx) => {
    await txAntes(async (cx) => {
      const [aN, aP] = [await atribDe(cx, NEC), await atribDe(cx, PREV)];
      await aplicarArquivo(cx, MIG);
      await aplicarArquivo(cx, LOSS_DOWN);
      expect(await md5Fn(cx, NEC)).toBe(NEC_ANTES_MD5);
      expect(await md5Fn(cx, PREV)).toBe(PREV_ANTES_MD5);
      expect(await md5Fn(cx, SIG)).toBeNull();
      expect(await atribDe(cx, NEC)).toBe(aN);
      expect(await atribDe(cx, PREV)).toBe(aP);
      await aplicarArquivo(cx, LOSS_DOWN); // idempotente
      expect(await md5Fn(cx, PREV)).toBe(PREV_ANTES_MD5);
      await aplicarArquivo(cx, MIG);
      for (const sig of SIGS3) expect(await md5Fn(cx, sig), sig).toBe(LOSS_MD5[sig].depois);
    });
  });

  it("`_down`: sem a ida aplicada é no-op; prévia com outro texto = P0001 loss370_down e NADA muda", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, LOSS_DOWN); // com as 3 no ANTES: no-op (não derruba nada)
      expect(await md5Fn(cx, NEC)).toBe(NEC_ANTES_MD5);
      expect(await md5Fn(cx, PREV)).toBe(PREV_ANTES_MD5);
      await aplicarArquivo(cx, MIG);
      await cx.query(PREVIA_ESTRANHA);
      const antes = await md5Fn(cx, PREV);
      const e = await tenta(cx, () => aplicarArquivo(cx, LOSS_DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(await md5Fn(cx, PREV)).toBe(antes);
      expect(await md5Fn(cx, SIG)).not.toBeNull();
    });
  });

  it("`_down` RECUSA se OUTRA função de public cita o helper (o helper fica) — e a recusa desfaz o que o `_down` já tinha feito (as 3 seguem no DEPOIS)", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      await cx.query(`CREATE FUNCTION public._l370_cita2() RETURNS numeric LANGUAGE sql AS $f$ SELECT public._plan_tecido_metros_variante(1, 0, 1, 1) $f$`);
      const e = await tenta(cx, () => aplicarArquivo(cx, LOSS_DOWN));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toContain("loss370_down");
      expect(e?.msg).toContain("_l370_cita2");
      for (const sig of SIGS3) expect(await md5Fn(cx, sig), `${sig}: o SAVEPOINT do harness desfez o que o _down fez antes de recusar`).toBe(LOSS_MD5[sig].depois);
    });
  });

  it("LIFO (Ruling 2): com a 370000 viva os inversos ANTIGOS da prévia/nec RECUSAM (P0001); depois do 370000_down a cadeia EST → F3.1 → F3 → R15b desfaz em ordem", async (ctx) => {
    await txAntes(async (cx) => {
      await aplicarArquivo(cx, MIG);
      const downs = [
        ["supabase/rollback/20261117100000_est_reserva_outras_down.sql", "est_reserva_outras_down"],
        ["supabase/rollback/20261116100000_f3_1_papel_substituto_down.sql", "f3_1_papel_down"],
        ["supabase/rollback/20261115100000_f3_resumo_transparencia_down.sql", "f3_resumo_down"],
        ["supabase/rollback/20261025400000_plan_tecido_reprovado_down.sql", "medios_r15b"],
      ] as const;
      // com a 370000 viva: TODOS recusam (a guarda md5 de cada um) e nada muda
      const vivas: Record<string, string | null> = {};
      for (const s of SIGS3) vivas[s] = await md5Fn(cx, s);
      for (const [arq, marca] of downs) {
        const e = await tenta(cx, () => aplicarArquivo(cx, arq));
        expect(e?.code, arq).toBe("P0001");
        expect(e?.msg, arq).toContain(marca);
      }
      for (const s of SIGS3) expect(await md5Fn(cx, s), `${s} intocada pelas recusas`).toBe(vivas[s]);
      // o R15b recusa JÁ pela nec (825a4b1b esperado, vivo = 0e690be4) — depois do 370000_down passa a recusar só pela prévia (b62ef170 esperado; EST/F3.1/F3 vêm antes na LIFO)
      const eR15b = await tenta(cx, () => aplicarArquivo(cx, downs[3][0]));
      expect(eR15b?.msg).toContain("_plan_tecido_nec_variante_core");
      await aplicarArquivo(cx, LOSS_DOWN);
      expect(await md5Fn(cx, PREV)).toBe(PREV_ANTES_MD5);
      const eR15b2 = await tenta(cx, () => aplicarArquivo(cx, downs[3][0]));
      expect(eR15b2?.code).toBe("P0001");
      expect(eR15b2?.msg).not.toContain("_plan_tecido_nec_variante_core"); // a nec já não é o obstáculo
      expect(eR15b2?.msg).toContain("_plan_tecido_previa_pedido_core"); // falta desfazer EST/F3.1/F3 antes
      // a LIFO real: EST -> F3.1 -> F3 -> R15b, cada um passa depois do anterior
      for (const [arq] of downs) await aplicarArquivo(cx, arq);
      expect(await md5Fn(cx, PREV)).toBe("deefee4cadec3e5434aea0de970acc5f"); // a prévia da R11 (o R15b a tinha mudado por cima: b62ef170)
      expect(await md5Fn(cx, SIG)).toBeNull(); // e o helper não existe mais (nenhuma das cadeias antigas o conhece)
    });
  });

  it("350000 segue viva com a 370000 (pinos independentes) e as funções INTOCÁVEIS não mudam: só as 3 assinaturas da frente mudam no catálogo", async (ctx) => {
    await txAntes(async (cx) => {
      const intocaveis = [
        SIG_E1_MARCAS,
        SIG_SALVAR_CORE,
        "public._estoque_tecido_core(uuid)",
        "public._baixar_estoque_tecido_corte_core(uuid)",
        "public._plan_tecido_situacao_ocs_core(uuid,uuid)",
        "public._e1_plano_derivar(uuid)",
        "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)",
        "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)",
        "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)",
        "public._custo_linha(numeric,numeric,numeric)",
        "public._completar_deficit_corte_variante(uuid,uuid)",
      ];
      const antes: Record<string, string | null> = {};
      for (const s of intocaveis) antes[s] = await md5Fn(cx, s);
      expect((antes[SIG_E1_MARCAS] ?? "").slice(0, 8), "350000 viva na cópia").toBe("defbeb06");
      expect((antes[SIG_SALVAR_CORE] ?? "").slice(0, 8)).toBe("36c7e23f");
      expect((antes["public._estoque_tecido_core(uuid)"] ?? "").slice(0, 8)).toBe("f0090afb");
      expect((antes["public._baixar_estoque_tecido_corte_core(uuid)"] ?? "").slice(0, 8)).toBe("2a6f0ef2");
      expect((antes["public._custo_linha(numeric,numeric,numeric)"] ?? "").slice(0, 8)).toBe("461a7984");
      // o catálogo ANTES x DEPOIS da ida: só as 3 funções da frente mudam/aparecem (a lista inteira de assinaturas de public, md5 a md5)
      const todas = async () =>
        new Map((await cx.query(`SELECT p.oid::regprocedure::text AS s, md5(pg_get_functiondef(p.oid)) AS m FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'`)).rows.map((r) => [r.s as string, r.m as string]));
      const c0 = await todas();
      await aplicarArquivo(cx, MIG);
      const c1 = await todas();
      for (const s of intocaveis) expect(await md5Fn(cx, s), s).toBe(antes[s]);
      const mudou = [...c1.keys()].filter((k) => c0.get(k) !== c1.get(k)).sort();
      expect(mudou, "só estas assinaturas mudam/aparecem na ida").toEqual(
        ["_plan_tecido_metros_variante(numeric,numeric,numeric,numeric)", "_plan_tecido_nec_variante_core(uuid,uuid,uuid[])", "_plan_tecido_previa_pedido_core(uuid,uuid,uuid[])"].sort(),
      );
      expect([...c0.keys()].filter((k) => !c1.has(k))).toEqual([]); // nenhuma função some
    });
  });

  it("registro: LOSS_MD5 == cabeçalho ACCEPTED-MD5 (ANTES/DEPOIS) do arquivo; LOSS_MIG/LOSS_DOWN/LOSS_SENTINELA apontam para o que existe; RAISE só ASCII; 1 BEGIN/1 COMMIT; helpers se comportam", async (ctx) => {
    const t = lerArq(MIG);
    expect(LOSS_MIG).toBe(MIG);
    expect(LOSS_DOWN).toBe(DOWN);
    expect(LOSS_SENTINELA).toBe(NEC);
    for (const [sig, { antes, depois }] of Object.entries(LOSS_MD5)) {
      const m = new RegExp(`${sig.replace(/[()[\]]/g, "\\$&")}\\n--     ANTES  (\\(ausente: funcao NOVA\\)|[0-9a-f]{32})[^\\n]*\\n--     DEPOIS ([0-9a-f]{32})`).exec(t);
      expect(m, `bloco ACCEPTED-MD5 de ${sig}`).toBeTruthy();
      expect(m![2], `DEPOIS de ${sig}`).toBe(depois);
      expect(antes === null ? m![1].startsWith("(ausente") : m![1] === antes, `ANTES de ${sig}`).toBe(true);
    }
    // todo RAISE EXCEPTION NOVO da ida/volta (loss370_*) tem mensagem ASCII; o literal acentuado da prévia é o RAISE 42501 PRÉ-EXISTENTE (texto inalterado)
    for (const txt of [t, lerArq(DOWN)]) {
      const raises = [...txt.matchAll(/RAISE EXCEPTION 'loss370_[^']*'/g)].map((m) => m[0]);
      expect(raises.length).toBeGreaterThan(5);
      for (const r of raises) expect(ASCII.test(r), `RAISE ASCII: ${r}`).toBe(true);
    }
    expect((t.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((t.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    // md5LossSucessor: o pino ANTES da nec/prévia aceita também o DEPOIS; outro md5/função = só o pinado
    expect(md5LossSucessor(NEC, NEC_ANTES_MD5)).toEqual([NEC_ANTES_MD5, LOSS_MD5[NEC].depois]);
    expect(md5LossSucessor(PREV.replace("public.", ""), PREV_ANTES_MD5)).toEqual([PREV_ANTES_MD5, LOSS_MD5[PREV].depois]);
    expect(md5LossSucessor(PREV, "00000000000000000000000000000000")).toEqual(["00000000000000000000000000000000"]);
    expect(md5LossSucessor("public._estoque_tecido_core(uuid)", NEC_ANTES_MD5)).toEqual([NEC_ANTES_MD5]);
    // lossViva/aplicaLoss/voltaLossSePreciso (no modo LOSS_TXN=1 o gancho já a deixou viva)
    await withTx(async (cx) => {
      if (process.env.LOSS_TXN === "1") expect(await lossViva(cx), "o gancho LOSS_TXN=1 aplicou a 370000 nesta txn").toBe(true);
      await voltaAteAntesDa370000(cx); // com o 64º aplicado a 440000 (LOSS GERAL) cita o helper: ela sai ANTES do `_down` da 370000 (LIFO)
      expect(await lossViva(cx)).toBe(false);
      expect(await md5Fn(cx, SIG)).toBeNull();
      await voltaLossSePreciso(cx); // no-op com as 3 no ANTES
      await aplicaLoss(cx);
      expect(await lossViva(cx)).toBe(true);
      await aplicaLoss(cx); // no-op se viva
      expect(await lossViva(cx)).toBe(true);
      await voltaLossSePreciso(cx);
      expect(await lossViva(cx)).toBe(false);
      // as travas da suíte voltam ao normal depois de aplicar/voltar (SET LOCAL das migrations não vaza)
      expect((await um<{ v: string }>(cx, "SELECT current_setting('lock_timeout') AS v")).v).toBe("3s");
      expect((await um<{ v: string }>(cx, "SELECT current_setting('transaction_timeout') AS v")).v).toBe("0");
    });
  });
});

// ======================================================================================================================================
// T4 — paridade ao vivo (8.f): `aComprarVivoPorArtigo(cobertura, necVivoPorVariante(árvore com metragem_enviada)) == Σ deficit_m por artigo` em RESORT 27 (coleção COM corte).
// A árvore sai do `_plan_tecido_arvore_core` e recebe os marcadores da tela por `marcadoresCortadoDo` (loss-helpers: a MESMA regra do Sheet na T5 — todas as variantes de card com alguma
// enviada > 0 recebem o número, 0 quando sem linha; null nos demais); o `metrosDaVariante` do TS (calc.ts) faz o resto. Ativado na T4 (era `it.todo` da T3).
// ======================================================================================================================================
const variantesDaArvoreP = (arv: PtArvore): Set<string> => {
  const out = new Set<string>();
  for (const sub of arv.subcolecoes ?? []) for (const ln of sub.linhas ?? []) for (const sl of ln.slots ?? []) for (const m of sl.materiais ?? []) for (const v of m.variantes ?? []) if (v.variante_tecido_id) out.add(v.variante_tecido_id);
  return out;
};

type ParidadeRes = { comEnviada: number; comZero: number; foraDaArvore: string[]; soCadComEnviada: string[]; comparadas: number; cobertura: CobL[] };

/**
 * O núcleo da paridade 8.f na txn corrente (a 370000 JÁ viva): árvore do servidor + marcadores da tela → `necVivoPorVariante` (TS) × prévia (SQL). Afirma TUDO o que vale em qualquer cenário (nec viva ≈ nec_m
 * por variante presente nos 2 lados; "a comprar" vivo == Σ deficit_m por artigo; a cor só-do-CAD [RF-1] fica de fora da comparação mas está na cobertura com nec > 0) e devolve os contadores para
 * cada teste afirmar o que é seu (o real: há card cortado com enviada; o sintético: cor só-do-CAD e cor zerada [RF-2]).
 */
async function paridadeAoVivo(cx: PgClient, a: Resort): Promise<ParidadeRes> {
  let arv = (await um<{ a: PtArvore }>(cx, `SELECT public._plan_tecido_arvore_core($1) AS a`, [a.col])).a;
  arv = await marcadoresCortadoDo(cx, a.col, arv);
  let comEnviada = 0, comZero = 0;
  for (const sub of arv.subcolecoes ?? []) for (const ln of sub.linhas ?? []) for (const sl of ln.slots ?? []) for (const m of sl.materiais ?? []) for (const v of m.variantes ?? []) {
    if ((v.metragem_enviada ?? 0) > 0) comEnviada++;
    else if (v.metragem_enviada === 0) comZero++;
  }

  // reprovados que saem da demanda (a MESMA regra do servidor: reprovado e NÃO cortado)
  const { rows } = await cx.query(
    `SELECT m.id, m.status_desenvolvimento AS st, m.status_planejamento AS sp, EXISTS (SELECT 1 FROM cad cc WHERE cc.modelo_id = m.id AND cc.enviado_corte) AS cortado
       FROM modelos m WHERE m.colecao_id = $1 AND m.tenant_id = $2`,
    [a.col, a.tenant],
  );
  const reprovados = new Set(rows.filter((r) => reprovadoSaiDaDemanda(r.st, r.sp, r.cortado)).map((r) => r.id as string));
  const vivo = necVivoPorVariante(arvoreDaDemanda(arv, reprovados));

  const prev = await previaDe(cx, a, null);
  const cobTodas: CoberturaVarRow[] = prev.cobertura.map((r) => ({ artigo_id: r.artigo_id, variante_tecido_id: r.variante_tecido_id, nec_m: Number(r.nec_m), deficit_m: Number(r.deficit_m) }));

  // [RF-1]: cor que não está em NENHUMA vaga da árvore (cor só do CAD de card cortado) existe na cobertura do servidor, mas o TS não a enxerga — fica fora da comparação...
  const naArvore = variantesDaArvoreP(arv);
  const foraDaArvore = cobTodas.filter((r) => !naArvore.has(r.variante_tecido_id!)).map((r) => r.variante_tecido_id!);
  // ...e TODA uma dessas pertence a `cad_tecido_variantes` de card cortado da coleção (nada some sem dono)
  const doCad = new Set(
    (await cx.query(
      `SELECT DISTINCT ctv.variante_tecido_id AS v FROM cad cc JOIN modelos m ON m.id = cc.modelo_id AND m.colecao_id = $1 AND m.tenant_id = $2
         JOIN cad_tecidos ct ON ct.cad_id = cc.id JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
        WHERE cc.enviado_corte AND ctv.variante_tecido_id IS NOT NULL`,
      [a.col, a.tenant],
    )).rows.map((r) => r.v as string),
  );
  for (const v of foraDaArvore) expect(doCad.has(v), `variante ${v} fora da árvore sem dono no CAD cortado`).toBe(true);
  // a cor só-do-CAD com enviada > 0 aparece na cobertura do servidor com necessidade > 0 (a prévia a conta, não a perde)
  const soCadComEnviada = (await cx.query(
    `SELECT DISTINCT ctv.variante_tecido_id AS v FROM cad cc JOIN modelos m ON m.id = cc.modelo_id AND m.colecao_id = $1 AND m.tenant_id = $2
       JOIN cad_tecidos ct ON ct.cad_id = cc.id JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
      WHERE cc.enviado_corte AND ctv.metragem_enviada > 0 AND ctv.variante_tecido_id IS NOT NULL`,
    [a.col, a.tenant],
  )).rows.map((r) => r.v as string).filter((v) => !naArvore.has(v));
  for (const v of soCadComEnviada) {
    const l = prev.cobertura.find((x) => x.variante_tecido_id === v);
    expect(l, `cor só-do-CAD ${v} na cobertura`).toBeTruthy();
    expect(Number(l!.nec_m), `cor só-do-CAD ${v}: nec_m`).toBeGreaterThan(0);
  }

  // paridade nas variantes presentes nos 2 lados: nec viva ≈ nec_m (round(,4) na saída da prévia → 3 casas) e "a comprar" vivo == Σ deficit_m por artigo
  const cob = cobTodas.filter((r) => naArvore.has(r.variante_tecido_id!));
  for (const r of cob) expect(vivo.get(r.variante_tecido_id!) ?? 0, `nec viva ${r.variante_tecido_id}`).toBeCloseTo(r.nec_m, 3);
  const defPorArtigo = new Map<string, number>();
  const nPorArtigo = new Map<string, number>();
  for (const r of cob) {
    nPorArtigo.set(r.artigo_id, (nPorArtigo.get(r.artigo_id) ?? 0) + 1);
    if (r.deficit_m > 0) defPorArtigo.set(r.artigo_id, (defPorArtigo.get(r.artigo_id) ?? 0) + r.deficit_m);
  }
  const aComprar = aComprarVivoPorArtigo(cob, vivo);
  for (const [artigo, n] of nPorArtigo) {
    // cada linha tem erro ≤ 5e-5 (nec_m e deficit_m saem com round(,4)); a soma de n linhas ≤ n × 1e-4 (artigo que o vivo mostra com ≤ isso e o servidor com 0 é só o resíduo do round)
    expect(Math.abs((aComprar.get(artigo) ?? 0) - (defPorArtigo.get(artigo) ?? 0)), `a comprar vivo × déficit do servidor — artigo ${artigo}`).toBeLessThanOrEqual(n * 1e-4 + 1e-6);
  }
  // o total da coleção: a mesma conta em um número só
  expect([...aComprar.values()].reduce((x, y) => x + y, 0)).toBeCloseTo(cob.reduce((x, r) => x + r.deficit_m, 0), 1);
  // toda variante com necessidade viva aparece na cobertura do servidor (nada some de um lado só)
  const noServidor = new Set(prev.cobertura.map((r) => r.variante_tecido_id));
  for (const [vid, m] of vivo) if (m > 0) expect(noServidor.has(vid), `variante viva ${vid} ausente da cobertura do servidor`).toBe(true);
  return { comEnviada, comZero, foraDaArvore, soCadComEnviada, comparadas: cob.length, cobertura: prev.cobertura };
}

describe.skipIf(!RODA)("loss-tecido T4 — paridade ao vivo (8.f): TS (metrosDaVariante) × servidor (370000) em RESORT 27", () => {
  it("aComprarVivoPorArtigo(cobertura, necVivoPorVariante(marcadoresCortadoDo(árvore))) == Σ deficit_m por artigo; vivo ≈ nec_m nas variantes presentes nos 2 lados (RESORT 27 real: 17 cards cortados, 73 cores enviadas)", async (ctx) => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicaLoss(cx); // o servidor na 370000 (no-op se já viva: gancho LOSS_TXN=1 ou depois do deploy)
      expect(await lossViva(cx)).toBe(true);
      const r = await paridadeAoVivo(cx, a);
      expect(r.cobertura).toHaveLength(202);
      // pré-condição: a coleção TEM card cortado com enviada (senão a paridade "com corte" não prova nada) e as variantes comparadas são quase todas
      expect(r.comEnviada, "variantes da árvore com enviada > 0 (cards cortados)").toBe(73);
      expect(r.comparadas, "variantes comparadas").toBeGreaterThan(150);
    });
  });

  it("[RF-1] + [RF-2] SINTÉTICO na txn: cor só-do-CAD (enviada 7) fora da árvore fica na cobertura do servidor e fora da comparação; cor de card cortado ZERADA na Explosão é marcada 0 (não null) e a paridade segue", async (ctx) => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicaLoss(cx);
      const slot = await slotDe(cx, a, "OPVC1596"); // cortado, enviada em 3 cores (541,8)
      // [RF-2] enviada 0 em 2 das 3 cores (a Explosão "perdeu" a linha dessas cores): o servidor conta 0 (ramo b); a tela tem de marcar 0, não null
      const zeradas = (await cx.query(
        `UPDATE cad_tecido_variantes SET metragem_enviada = 0
          WHERE id IN (SELECT ctv.id FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
                         JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id WHERE sl.id = $1 AND ctv.metragem_enviada > 0 ORDER BY ctv.ordem, ctv.id LIMIT 2)
        RETURNING variante_tecido_id AS v`,
        [slot],
      )).rows.map((r) => r.v as string);
      expect(zeradas).toHaveLength(2);
      // [RF-1] uma cor do tenant que NÃO está em nenhuma vaga da árvore, na Explosão do card cortado, enviada 7 (receita do teste sintético da T2)
      const antes = await necDe(cx, a, null);
      const nova = await um<{ id: string }>(
        cx,
        `SELECT vt.id FROM variantes_tecido vt WHERE vt.tenant_id = $1 AND vt.artigo_id IS NOT NULL
            AND vt.id NOT IN (SELECT vv.variante_tecido_id FROM plan_tecido p JOIN plan_tecido_subcolecoes s ON s.plan_id = p.id JOIN plan_tecido_linhas l ON l.sub_id = s.id
                                JOIN plan_tecido_slots sl ON sl.linha_ref_id = l.id JOIN plan_tecido_materiais mt ON mt.slot_id = sl.id JOIN plan_tecido_variantes vv ON vv.material_id = mt.id
                               WHERE p.colecao_id = $2 AND vv.variante_tecido_id IS NOT NULL)
            AND vt.id <> ALL ($3::uuid[])
          ORDER BY vt.id LIMIT 1`,
        [a.tenant, a.col, antes.map((l) => l.v)],
      );
      const ct = await um<{ id: string; ordem: number }>(
        cx,
        `SELECT ct.id, coalesce((SELECT max(ordem) FROM cad_tecido_variantes WHERE cad_tecido_id = ct.id), 0) + 1 AS ordem
           FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
          WHERE sl.id = $1 ORDER BY ct.numero, ct.id LIMIT 1`,
        [slot],
      );
      await cx.query(`INSERT INTO cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada) VALUES ($1, $2, $3, 7)`, [ct.id, nova.id, ct.ordem]);

      const r = await paridadeAoVivo(cx, a);
      expect(r.comZero, "[RF-2] as 2 cores zeradas da Explosão marcadas com 0 (NÃO null)").toBeGreaterThanOrEqual(2);
      expect(r.foraDaArvore, "[RF-1] a cor só-do-CAD está na cobertura do servidor e fora da árvore").toContain(nova.id);
      expect(r.soCadComEnviada).toContain(nova.id);
      expect(Number(r.cobertura.find((l) => l.variante_tecido_id === nova.id)!.nec_m)).toBeCloseTo(7, 4);
      // o outro lado da moeda ([RF-2]): se a tela marcasse `null` em vez de 0, o TS cairia na conta do plano e a paridade quebraria — prova de que o teste enxerga isso
      const arvNull = (await um<{ a: PtArvore }>(cx, `SELECT public._plan_tecido_arvore_core($1) AS a`, [a.col])).a; // sem marcadores = todas null
      const necSemMarcadores = necVivoPorVariante(arvoreDaDemanda(arvNull, new Set()));
      const necComMarcadores = necVivoPorVariante(arvoreDaDemanda(await marcadoresCortadoDo(cx, a.col, arvNull), new Set()));
      for (const v of zeradas) expect(necSemMarcadores.get(v) ?? 0, `sem marcador a cor ${v} cairia no plano`).toBeGreaterThan(necComMarcadores.get(v) ?? 0);
    });
  });

  it("[I1] SINTÉTICO na txn: a MESMA cor na Explosão sob DOIS blocos (10 + 35 m, tipo/número diferentes): o servidor soma POR VARIANTE (ramo b, `group by artigo, variante`) e a tela (`marcadoresCortadoDo` = a regra do Sheet) entrega o total — a chave `tipo|número|cor` antiga quebrava a paridade", async (ctx) => {
    await withTx(async (cx) => {
      const a = await resort27(cx);
      if (!a) return ctx.skip("sem Ave Rara/RESORT 27 na cópia");
      if (!(await resortIntacta(cx, a))) return ctx.skip("RESORT 27 mudou desde a T0 (impressão digital) — os números pinados não valem");
      await aplicaLoss(cx);
      const slot = await slotDe(cx, a, "OPVC1596"); // cortado, enviada em 3 cores (541,8)
      // a 1ª cor com enviada do card (a variante `v` está no BOM/plano do card)
      const ref = await um<{ cad: string; v: string; m: string }>(
        cx,
        `SELECT ct.cad_id AS cad, ctv.variante_tecido_id AS v, ctv.metragem_enviada::text AS m
           FROM plan_tecido_slots sl JOIN cad c ON c.modelo_id = sl.modelo_id AND c.enviado_corte JOIN cad_tecidos ct ON ct.cad_id = c.id
           JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
          WHERE sl.id = $1 AND ctv.metragem_enviada > 0 ORDER BY ct.numero, ctv.ordem, ctv.id LIMIT 1`,
        [slot],
      );
      const antes = porVariante(await necDe(cx, a, [slot])).get(ref.v) ?? 0;
      expect(antes).toBeCloseTo(Number(ref.m), 4);
      // a MESMA cor, agora também num 2º bloco da Explosão (um número que o plano do card não tem) com 35 m
      const ct2 = await um<{ id: string }>(cx, `INSERT INTO cad_tecidos (cad_id, tipo, numero) VALUES ($1, 'forro', 9) RETURNING id`, [ref.cad]);
      await cx.query(`INSERT INTO cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada) VALUES ($1, $2, 1, 35)`, [ct2.id, ref.v]);
      // o servidor soma por variante: 10-e-tantos + 35
      const depois = porVariante(await necDe(cx, a, [slot])).get(ref.v) ?? 0;
      expect(depois, "servidor: Σ da enviada da cor nos 2 blocos").toBeCloseTo(Number(ref.m) + 35, 4);
      // a tela: o total da cor nos 2 blocos vai para a 1ª ocorrência (a chave antiga procurava `forro|9|cor` num material que não existe e perdia os 35)
      const arv = await marcadoresCortadoDo(cx, a.col, (await um<{ a: PtArvore }>(cx, `SELECT public._plan_tecido_arvore_core($1) AS a`, [a.col])).a);
      const vivoDoCard = necVivoPorVariante({ ...arv, subcolecoes: arv.subcolecoes.map((sb) => ({ ...sb, linhas: sb.linhas.map((ln) => ({ ...ln, slots: ln.slots.filter((sl) => sl.id === slot) })) })) });
      expect(vivoDoCard.get(ref.v), "tela: nec viva da cor no card").toBeCloseTo(Number(ref.m) + 35, 4);
      // e a paridade completa da coleção segue (nec viva ≈ nec_m por variante; "a comprar" vivo == Σ déficit por artigo)
      await paridadeAoVivo(cx, a);
    });
  });
});
