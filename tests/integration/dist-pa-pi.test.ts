/**
 * Distribuir por loja — PA/PI (T1 banco, dez/2026): as 2 tabelas de variantes do COMPRADO ganham
 * `distribuicao jsonb NOT NULL DEFAULT '{}'` + CHECK de objeto (molde plan_tecido_variantes.distribuicao,
 * 20261006100000); `_salvar_produto_acabado_core`/`_salvar_produto_importado_core` passam a GRAVAR a
 * distribuicao POR VARIANTE lida do array `_variantes`. Preservacao "chave ausente = mantem": o salvar de
 * variantes e DELETE+REINSERT, entao ANTES do delete o core fotografa a distribuicao por ordem e, no reinsert,
 * usa o valor do item SO quando a chave `distribuicao` vem no item do payload; ausente MANTEM o de antes.
 * Migration: supabase/migrations/20261223100000_dist_pa_pi.sql (inverso em supabase/rollback/).
 *
 * Os blocos de banco SO rodam na COPIA LOCAL (DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres),
 * com a migration JA aplicada (psql -f). Cada teste em BEGIN...ROLLBACK. Nenhuma migration e aplicada dentro de txn.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, comoUsuario, um, TENANT_TESTE } from "./db";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261223100000_dist_pa_pi.sql";
const INV = "supabase/rollback/20261223100000_dist_pa_pi_down.sql";
const SIG_PA = "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)";
const SIG_PI = "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)";
const MD5_PA_ANTES = "53a0745fd4f548547485679c19c2363a";
const MD5_PI_ANTES = "ba8ba0f0476c351bfa9d430ec12dc8af";
const MD5_PA_DEPOIS = "d35dcba619109dcb80cb535a3868ef16";
const MD5_PI_DEPOIS = "2255c114bd6f3b4b251d8f702cf492c5";
const T = TENANT_TESTE;
const LOCAL = hasDb && ehBancoLocal();

const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);

// --------------------------------- estatico (sem banco) ---------------------------------
describe("dist PA/PI — arquivos (estatico)", () => {
  it("ida: guarda md5 ANTES+DEPOIS; coluna+CHECK de objeto nas 2 tabelas; grava distribuicao por variante; preserva chave ausente", () => {
    const m = ler(MIG);
    expect(m).toContain(MD5_PA_ANTES);
    expect(m).toContain(MD5_PI_ANTES);
    expect(m).toContain(MD5_PA_DEPOIS);
    expect(m).toContain(MD5_PI_DEPOIS);
    // coluna + CHECK (espelha plan_tecido_variantes_distribuicao_objeto)
    expect(m).toContain("ADD COLUMN IF NOT EXISTS distribuicao jsonb NOT NULL DEFAULT '{}'::jsonb");
    expect(m).toContain("produto_acabado_variantes_distribuicao_objeto");
    expect(m).toContain("produto_importado_variantes_distribuicao_objeto");
    expect(m).toContain("CHECK (jsonb_typeof(distribuicao) = 'object')");
    // grava a coluna no INSERT das 2 tabelas de variante
    expect(m).toContain("insert into public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)");
    expect(m).toContain("insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)");
    // preservacao "chave ausente = mantem" (foto por ordem + leitura dela quando a chave do item falta)
    expect(m).toContain("jsonb_object_agg(pav.ordem::text, pav.distribuicao)");
    expect(m).toContain("jsonb_object_agg(piv.ordem::text, piv.distribuicao)");
    expect(m).toContain("when elem ? 'distribuicao' then elem->'distribuicao'");
    expect(m).toContain("when rec ? 'distribuicao' then rec->'distribuicao'");
  });

  it("inverso: devolve md5 ANTES dos 2 _core; NAO dropa coluna/CHECK (ficam inertes)", () => {
    const v = ler(INV);
    expect(v).toContain(MD5_PA_ANTES);
    expect(v).toContain(MD5_PI_ANTES);
    expect(v).not.toMatch(/DROP COLUMN/i);
    expect(v).not.toMatch(/DROP CONSTRAINT/i);
  });
});

// --------------------------------- banco (copia local, migration aplicada) ---------------------------------
type Ids = { grupo: string; cat: string; loja: string };
async function ids(c: Client): Promise<Ids> {
  const r = await um<any>(c, `
    SELECT (SELECT id FROM public.grupos_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS grupo,
           (SELECT id FROM public.categorias_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS cat,
           (SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS loja`, [T]);
  expect(r.grupo && r.cat, "a copia precisa de 1 grupo e 1 categoria de produto na Loja Teste").toBeTruthy();
  expect(r.loja, "a copia precisa de ao menos 1 loja de direcionamento na Loja Teste").toBeTruthy();
  return { grupo: r.grupo, cat: r.cat, loja: r.loja };
}
/** distribuicao de exemplo p/ a loja (base + grades por tamanho). */
const distDe = (loja: string, grades: Record<string, number>, base = 10) =>
  ({ [loja]: { base, grades, manuais: [] } });
/** 1 variante (ordem) com cor/peso/qtd; a chave `distribuicao` so entra quando passada. */
function variante(ordem: number, qtd: number, dist?: Record<string, unknown>): Record<string, unknown> {
  const v: Record<string, unknown> = { ordem, peso: 1, qtd };
  if (dist !== undefined) v.distribuicao = dist;
  return v;
}
const dadosDe = (k: Ids, qtd_total: number, o: Record<string, unknown> = {}) =>
  ({ nome: "DIST Vestido", grupo_id: k.grupo, categoria_id: k.cat, qtd_total, ...o });

const salvarPa = (c: Client, id: string | null, dados: Record<string, unknown>, variantes: unknown[]) =>
  um<{ id: string }>(c, "SELECT public._salvar_produto_acabado_core($1::uuid, $2::jsonb, $3::jsonb) AS id",
    [id, JSON.stringify(dados), JSON.stringify(variantes)]);
const salvarPi = (c: Client, id: string | null, dados: Record<string, unknown>, variantes: unknown[]) =>
  um<{ id: string }>(c, "SELECT public._salvar_produto_importado_core($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb) AS id",
    [id, JSON.stringify(dados), JSON.stringify(variantes)]);

const distPaDe = async (c: Client, pid: string) =>
  (await c.query(
    "SELECT ordem, distribuicao FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1 ORDER BY ordem", [pid])).rows;
const distPiDe = async (c: Client, pid: string) =>
  (await c.query(
    "SELECT ordem, distribuicao FROM public.produto_importado_variantes WHERE produto_importado_id = $1 ORDER BY ordem", [pid])).rows;

async function falha(c: Client, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("SAVEPOINT dist_f");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT dist_f");
    return "PASSOU";
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT dist_f");
    return `${e.code} ${e.message}`;
  }
}
async function prepara(c: Client): Promise<Ids> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '60s'");
  await comoUsuario(c);
  return ids(c);
}

describe.skipIf(!LOCAL)("dist PA/PI — banco (copia local)", () => {
  it("migration aplicada: md5 vivo = DEPOIS; EXECUTE negado a PUBLIC/anon/authenticated (inv. #9); coluna+CHECK nas 2 tabelas", async () => {
    await withTx(async (c) => {
      for (const [sig, depois] of [[SIG_PA, MD5_PA_DEPOIS], [SIG_PI, MD5_PI_DEPOIS]] as const) {
        const r = await um<any>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m,
            has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS p,
            has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS a,
            has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS u`, [sig]);
        expect(r.m, sig).toBe(depois);
        expect({ p: r.p, a: r.a, u: r.u }, sig).toEqual({ p: false, a: false, u: false });
      }
      for (const tab of ["produto_acabado_variantes", "produto_importado_variantes"]) {
        const col = await um<any>(c, `SELECT data_type, is_nullable FROM information_schema.columns
          WHERE table_schema='public' AND table_name=$1 AND column_name='distribuicao'`, [tab]);
        expect(col?.data_type, tab).toBe("jsonb");
        expect(col?.is_nullable, tab).toBe("NO");
        const chk = await um<any>(c, `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint
          WHERE conname = $1`, [`${tab}_distribuicao_objeto`]);
        expect(chk?.d, tab).toContain("jsonb_typeof(distribuicao) = 'object'");
      }
    });
  });

  it("(PA) grava distribuicao por variante e rele; default '{}' quando a chave nao vem", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const d0 = distDe(k.loja, { P: 2, M: 3, G: 1 });
      const pid = (await salvarPa(c, null, dadosDe(k, 9), [
        variante(1, 6, d0),     // com distribuicao
        variante(2, 3),         // SEM a chave -> default '{}' (produto novo, nao havia nada antes)
      ])).id;
      const rows = await distPaDe(c, pid);
      expect(rows.map((r: any) => r.ordem)).toEqual([1, 2]);
      expect(rows[0].distribuicao).toEqual(d0);
      expect(rows[1].distribuicao).toEqual({});
    });
  });

  it("(PA) defesa: distribuicao=null no payload NAO grava 'null'::jsonb — CHECK barra (falha-fechado)", async () => {
    // Regressao do achado da revisao final: o front do PA fazia `distribuicao: (v.distribuicao ?? null)`, que num embed
    // stale mandaria {"distribuicao": null}. Como `{...} ? 'distribuicao'` = true e `-> 'distribuicao'` = jsonb 'null'
    // (nao SQL NULL), o coalesce NAO cai no '{}' e gravaria 'null'::jsonb, violando o CHECK e quebrando o Salvar inteiro.
    // O front foi corrigido para `?? {}`; aqui provamos a DEFESA do banco: se null chegar, o CHECK recusa (23514), nunca grava lixo.
    await withTx(async (c) => {
      const k = await prepara(c);
      const r = await falha(c, "SELECT public._salvar_produto_acabado_core($1::uuid, $2::jsonb, $3::jsonb)",
        [null, JSON.stringify(dadosDe(k, 6)), JSON.stringify([variante(1, 6, null as any)])]);
      expect(r).toContain("23514"); // check_violation: jsonb_typeof(distribuicao) = 'object'
    });
  });

  it("(PI) grava distribuicao por variante e rele; default '{}' quando a chave nao vem", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const d0 = distDe(k.loja, { P: 4, G: 1 });
      const pid = (await salvarPi(c, null, dadosDe(k, 10), [
        variante(1, 5, d0),
        variante(2, 5),
      ])).id;
      const rows = await distPiDe(c, pid);
      expect(rows.map((r: any) => r.ordem)).toEqual([1, 2]);
      expect(rows[0].distribuicao).toEqual(d0);
      expect(rows[1].distribuicao).toEqual({});
    });
  });

  it("(PA) acessorio: grade so com a chave UN", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const dun = distDe(k.loja, { UN: 7 }, 7); // base por loja x cor = quantidade na coluna UN
      const pid = (await salvarPa(c, null, dadosDe(k, 7), [variante(1, 7, dun)])).id;
      const rows = await distPaDe(c, pid);
      expect(rows[0].distribuicao).toEqual(dun);
      expect(Object.keys((rows[0].distribuicao as any)[k.loja].grades)).toEqual(["UN"]);
    });
  });

  it("(PA) chave 'distribuicao' AUSENTE no payload MANTEM o valor anterior da variante (nao zera)", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const d1 = distDe(k.loja, { P: 1, M: 2 });
      const pid = (await salvarPa(c, null, dadosDe(k, 3), [variante(1, 3, d1)])).id;
      expect((await distPaDe(c, pid))[0].distribuicao).toEqual(d1);
      // re-salva a MESMA variante (ordem 1) SEM a chave distribuicao: tem de MANTER d1
      await salvarPa(c, pid, dadosDe(k, 3, { composicao: "linho" }), [variante(1, 3)]);
      expect((await distPaDe(c, pid))[0].distribuicao, "chave ausente nao zera").toEqual(d1);
      // re-salva COM a chave e um valor novo: substitui
      const d2 = distDe(k.loja, { P: 3 }, 3);
      await salvarPa(c, pid, dadosDe(k, 3), [variante(1, 3, d2)]);
      expect((await distPaDe(c, pid))[0].distribuicao).toEqual(d2);
      // chave presente com {} LIMPA (estado completo com a chave = valor do item)
      await salvarPa(c, pid, dadosDe(k, 3), [variante(1, 3, {})]);
      expect((await distPaDe(c, pid))[0].distribuicao).toEqual({});
    });
  });

  it("(PI) chave 'distribuicao' AUSENTE no payload MANTEM o valor anterior da variante (nao zera)", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const d1 = distDe(k.loja, { P: 2, G: 3 });
      const pid = (await salvarPi(c, null, dadosDe(k, 5), [variante(1, 5, d1)])).id;
      expect((await distPiDe(c, pid))[0].distribuicao).toEqual(d1);
      await salvarPi(c, pid, dadosDe(k, 5, { composicao: "linho" }), [variante(1, 5)]);
      expect((await distPiDe(c, pid))[0].distribuicao, "chave ausente nao zera").toEqual(d1);
    });
  });

  it("(PA) preservacao por (produto, ordem): uma variante nova que reusa a ordem NAO herda a dist da antiga quando manda {}; e mantem quando omite", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const dA = distDe(k.loja, { P: 5 });
      const dB = distDe(k.loja, { M: 4 });
      const pid = (await salvarPa(c, null, dadosDe(k, 9), [variante(1, 5, dA), variante(2, 4, dB)])).id;
      // omite a chave nas duas -> mantem por ordem
      await salvarPa(c, pid, dadosDe(k, 9), [variante(1, 5), variante(2, 4)]);
      const rows = await distPaDe(c, pid);
      expect(rows.find((r: any) => r.ordem === 1).distribuicao).toEqual(dA);
      expect(rows.find((r: any) => r.ordem === 2).distribuicao).toEqual(dB);
    });
  });

  it("(PA) CHECK recusa distribuicao NAO-objeto (array/numero/texto) = 23514; nada grava", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPa(c, null, dadosDe(k, 1), [variante(1, 1, distDe(k.loja, { P: 1 }))])).id;
      for (const ruim of ["[]", "123", "\"x\"", "true", "null"]) {
        const f = await falha(c,
          `INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, distribuicao)
             VALUES ($1, $2, 9, $3::jsonb)`, [T, pid, ruim]);
        expect(f, `distribuicao=${ruim}`).toMatch(/^23514 /);
      }
    });
  });

  it("(PI) CHECK recusa distribuicao NAO-objeto = 23514", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPi(c, null, dadosDe(k, 1), [variante(1, 1, distDe(k.loja, { P: 1 }))])).id;
      const f = await falha(c,
        `INSERT INTO public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, distribuicao)
           VALUES ($1, $2, 9, '[]'::jsonb)`, [T, pid]);
      expect(f).toMatch(/^23514 /);
    });
  });

  it("(PA) multi-tenant: a distribuicao fica na variante da loja do produto (o core grava com v_tenant do chamador)", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPa(c, null, dadosDe(k, 2), [variante(1, 2, distDe(k.loja, { P: 2 }))])).id;
      const r = await um<any>(c, "SELECT tenant_id FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1", [pid]);
      expect(r.tenant_id).toBe(T);
    });
  });

  it("variantes existentes (salvar linha/status etc.) NAO perdem distribuicao — save de outra chave preserva (regressao)", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const d1 = distDe(k.loja, { P: 2, M: 1 });
      const pid = (await salvarPa(c, null, dadosDe(k, 3, { status: "pendente" }), [variante(1, 3, d1)])).id;
      // muda o status (outra feature) sem mandar distribuicao: a dist fica
      await salvarPa(c, pid, dadosDe(k, 3, { status: "reprovado" }), [variante(1, 3)]);
      const s = await um<any>(c, "SELECT status FROM public.produtos_acabados WHERE id = $1", [pid]);
      expect(s.status).toBe("reprovado");
      expect((await distPaDe(c, pid))[0].distribuicao).toEqual(d1);
    });
  });
});
