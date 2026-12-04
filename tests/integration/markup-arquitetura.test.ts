/**
 * MARKUP AVANCADO - Task 2 (banco): tabelas markup_arquitetura + markup_faixas + RPC markup_arquitetura_salvar
 * (migration 20261222110000). BEGIN...ROLLBACK, SO na copia local (a migration e aplicada DENTRO da txn pelo
 * harness `aplicarArquivo` - sem BEGIN/COMMIT, NUNCA \i). Pinos:
 *  - salvar uma arquitetura (faixas + 2 combinacoes) num escopo 'colecao', reler (SELECT direto), conferir;
 *  - estado COMPLETO: resalvar com MENOS faixas/combinacoes remove as que sairam do escopo;
 *  - multi-tenant: a loja B nao ve nem sobrescreve a arquitetura da loja A (escopos isolados por tenant_id);
 *  - recusa P0001: escopo invalido (nivel x ids incoerentes) e preco_max < preco_min; nada grava;
 *  - gates: sem a pagina cadastro_markup = 42501 sem_permissao_pagina; modulo criacao desligado = 42501; sem login = 42501;
 *  - anti-drift ACL: _core/helper sem EXECUTE para anon/authenticated/PUBLIC; wrapper so authenticated/service_role;
 *    tabelas: cliente so SELECT, anon nada; rollback remove as 3 funcoes e as 2 tabelas.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261222110000_markup_arquitetura.sql";
const DOWN = "supabase/rollback/20261222110000_markup_arquitetura_down.sql";
const U_COMUM = "ab110000-0000-4000-8000-0000000000c1";
const WRAP = "public.markup_arquitetura_salvar(text,uuid,uuid,uuid,uuid,numeric[],jsonb)";
const CORE = "public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)";
const HELPER = "public._markup_valida_escopo(text,uuid,uuid,uuid,uuid)";

async function aplica(c: Client): Promise<void> {
  await aplicarArquivo(c, MIG);
}

interface Args {
  nivel?: string;
  colecao_id?: string | null;
  subcolecao_id?: string | null;
  mes_id?: string | null;
  ano_id?: string | null;
  faixas?: number[] | null;
  combinacoes?: unknown[] | null;
}

/** Chama o wrapper DENTRO de um SAVEPOINT (um RAISE aborta so o savepoint, nao a txn do teste). */
async function salva(c: Client, a: Args): Promise<{ ok?: any; erro?: string }> {
  await c.query("SAVEPOINT ma_call");
  try {
    const r = await c.query(
      `SELECT public.markup_arquitetura_salvar($1,$2,$3,$4,$5,$6,$7::jsonb) AS r`,
      [
        a.nivel ?? "colecao",
        a.colecao_id ?? null,
        a.subcolecao_id ?? null,
        a.mes_id ?? null,
        a.ano_id ?? null,
        a.faixas ?? null,
        a.combinacoes == null ? null : JSON.stringify(a.combinacoes),
      ],
    );
    await c.query("RELEASE SAVEPOINT ma_call");
    return { ok: r.rows[0].r };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT ma_call");
    return { erro: `${e.code} ${e.message}` };
  }
}

async function usuarioComum(c: Client): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Markup comum', 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [U_COMUM, T, `${U_COMUM}@teste`],
  );
}
async function perm(c: Client, pagina: string, editar: boolean): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, $4)`,
      [U_COMUM, T, pagina, editar],
    );
  });
}

const COL_A = "a1a1a1a1-1111-4111-8111-111111111111";
const LINHA_1 = "b2b2b2b2-2222-4222-8222-222222222222";

async function faixas(c: Client, nivel: string, colecao: string | null, tenant = T): Promise<number[]> {
  const r = await c.query(
    `SELECT valor FROM public.markup_faixas WHERE tenant_id = $1 AND nivel = $2
       AND coalesce(colecao_id,'00000000-0000-0000-0000-000000000000'::uuid) = coalesce($3::uuid,'00000000-0000-0000-0000-000000000000'::uuid)
     ORDER BY valor`,
    [tenant, nivel, colecao],
  );
  return r.rows.map((x) => Number(x.valor));
}
async function combs(c: Client, nivel: string, colecao: string | null, tenant = T): Promise<any[]> {
  const r = await c.query(
    `SELECT linha_id, markup, preco_min, preco_max, modelos_alvo, ocasiao
       FROM public.markup_arquitetura WHERE tenant_id = $1 AND nivel = $2
       AND coalesce(colecao_id,'00000000-0000-0000-0000-000000000000'::uuid) = coalesce($3::uuid,'00000000-0000-0000-0000-000000000000'::uuid)
     ORDER BY linha_id NULLS LAST`,
    [tenant, nivel, colecao],
  );
  return r.rows;
}

describe.skipIf(!RODA)("Markup Avancado T2 - markup_arquitetura_salvar", () => {
  it("salva faixas + combinacoes num escopo colecao e rele; estado completo ao resalvar com menos", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await comoUsuario(c);
      const r1 = await salva(c, {
        nivel: "colecao",
        colecao_id: COL_A,
        faixas: [58, 68, 98],
        combinacoes: [
          { linha_id: LINHA_1, markup: 5.3, preco_min: 58, preco_max: 98, modelos_alvo: 10, ocasiao: "casual" },
          { markup: 4.0 },
        ],
      });
      expect(r1.erro).toBeUndefined();
      expect(r1.ok).toMatchObject({ nivel: "colecao", faixas: 3, combinacoes: 2 });

      expect(await faixas(c, "colecao", COL_A)).toEqual([58, 68, 98]);
      const cs = await combs(c, "colecao", COL_A);
      expect(cs).toHaveLength(2);
      expect(cs[0]).toMatchObject({
        linha_id: LINHA_1,
        markup: "5.3",
        preco_min: "58",
        preco_max: "98",
        modelos_alvo: 10,
        ocasiao: "casual",
      });
      expect(cs[1].linha_id).toBeNull();
      expect(Number(cs[1].markup)).toBe(4);

      // estado completo: resalvar o MESMO escopo com menos -> as que sairam somem
      const r2 = await salva(c, { nivel: "colecao", colecao_id: COL_A, faixas: [58], combinacoes: [{ markup: 3 }] });
      expect(r2.ok).toMatchObject({ faixas: 1, combinacoes: 1 });
      expect(await faixas(c, "colecao", COL_A)).toEqual([58]);
      expect(await combs(c, "colecao", COL_A)).toHaveLength(1);

      // resalvar vazio esvazia o escopo
      await salva(c, { nivel: "colecao", colecao_id: COL_A, faixas: null, combinacoes: null });
      expect(await faixas(c, "colecao", COL_A)).toEqual([]);
      expect(await combs(c, "colecao", COL_A)).toHaveLength(0);
    });
  });

  it("multi-tenant: loja B nao ve nem sobrescreve a arquitetura da loja A (mesmo escopo, tenants diferentes)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const outro = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1", [T])).id;
      // garante o modulo criacao ligado na loja B (o gancho do gate exige)
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
          [outro],
        ),
      );
      // loja A grava
      await comoUsuario(c);
      await salva(c, { nivel: "colecao", colecao_id: COL_A, faixas: [58, 68], combinacoes: [{ markup: 5 }] });
      // loja B: usuario comum da loja B, com a pagina
      await usuarioComum(c);
      await semJwt(c, () => c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [outro, U_COMUM]));
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
        await c.query(
          `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'cadastro_markup', true, true)`,
          [U_COMUM, outro],
        );
      });
      await comoUsuario(c, U_COMUM);
      await salva(c, {
        nivel: "colecao",
        colecao_id: COL_A,
        faixas: [100, 200, 300],
        combinacoes: [{ markup: 9 }, { linha_id: LINHA_1, markup: 8 }],
      });

      // cada loja tem seu proprio conjunto; A intacta
      expect(await faixas(c, "colecao", COL_A, T)).toEqual([58, 68]);
      expect(await combs(c, "colecao", COL_A, T)).toHaveLength(1);
      expect(await faixas(c, "colecao", COL_A, outro)).toEqual([100, 200, 300]);
      expect(await combs(c, "colecao", COL_A, outro)).toHaveLength(2);
    });
  });

  it("recusa P0001 escopo invalido e preco_max<preco_min; nada grava", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await comoUsuario(c);
      // colecao sem colecao_id
      expect((await salva(c, { nivel: "colecao", colecao_id: null, faixas: [10], combinacoes: [] })).erro).toMatch(
        /^P0001 escopo_invalido: colecao/,
      );
      // colsub sem subcolecao_id
      expect((await salva(c, { nivel: "colsub", colecao_id: COL_A, subcolecao_id: null })).erro).toMatch(
        /^P0001 escopo_invalido: colsub/,
      );
      // mesano sem mes/ano
      expect((await salva(c, { nivel: "mesano", mes_id: COL_A, ano_id: null })).erro).toMatch(/^P0001 escopo_invalido: mesano/);
      // preco_max < preco_min
      expect(
        (await salva(c, { nivel: "colecao", colecao_id: COL_A, combinacoes: [{ preco_min: 100, preco_max: 50 }] })).erro,
      ).toMatch(/^P0001 preco_min_maior:/);
      // markup negativo
      expect((await salva(c, { nivel: "colecao", colecao_id: COL_A, combinacoes: [{ markup: -1 }] })).erro).toMatch(
        /^P0001 markup_invalido:/,
      );
      // combinacao duplicada (duas linhas com os MESMOS dims colidem na chave unica)
      expect(
        (await salva(c, { nivel: "colecao", colecao_id: COL_A, combinacoes: [{ markup: 1 }, { markup: 2 }] })).erro,
      ).toMatch(/^P0001 combinacao_duplicada:/);
      // nada gravado
      expect(await faixas(c, "colecao", COL_A)).toEqual([]);
      expect(await combs(c, "colecao", COL_A)).toHaveLength(0);
    });
  });

  it("gates: sem a pagina / so VER / outra pagina = 42501; com a pagina passa; admin/super passam; sem login e modulo desligado = 42501", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await usuarioComum(c);
      await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, U_COMUM]);
      const SEM = "42501 sem_permissao_pagina: cadastro_markup";
      await comoUsuario(c, U_COMUM);
      await semJwt(c, () => c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]));
      expect((await salva(c, { colecao_id: COL_A })).erro).toContain(SEM);
      await perm(c, "cadastro_markup", false);
      expect((await salva(c, { colecao_id: COL_A })).erro).toContain(SEM);
      await perm(c, "criacao_planejamento", true);
      expect((await salva(c, { colecao_id: COL_A })).erro).toContain(SEM);
      await perm(c, "cadastro_markup", true);
      expect((await salva(c, { colecao_id: COL_A, faixas: [10] })).erro).toBeUndefined();

      // modulo criacao desligado
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao": false}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );
      expect((await salva(c, { colecao_id: COL_A })).erro).toMatch(/42501.*modulo_desligado: criacao/);
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );

      // admin da loja e super admin passam
      await semJwt(c, () => c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]));
      await semJwt(c, () => c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING`, [U_COMUM]));
      expect((await salva(c, { colecao_id: COL_A })).erro).toBeUndefined();
      await comoUsuario(c); // super admin
      expect((await salva(c, { colecao_id: COL_A })).erro).toBeUndefined();

      // sem login
      await semUsuario(c);
      expect((await salva(c, { colecao_id: COL_A })).erro).toMatch(/42501.*nao_autenticado/);
    });
  });

  it("anti-drift ACL: _core/helper sem EXECUTE p/ anon/authenticated/PUBLIC; wrapper so authenticated/service_role; tabelas cliente so SELECT; rollback limpa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const ok = async (role: string, fn: string, esperado: boolean) =>
        expect((await um<{ b: boolean }>(c, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS b`, [role, fn])).b).toBe(esperado);
      await ok("authenticated", WRAP, true);
      await ok("service_role", WRAP, true);
      await ok("anon", WRAP, false);
      await ok("authenticated", CORE, false);
      await ok("anon", CORE, false);
      await ok("authenticated", HELPER, false);
      await ok("anon", HELPER, false);

      const tbl = async (role: string, t: string, priv: string, esperado: boolean) =>
        expect((await um<{ b: boolean }>(c, `SELECT has_table_privilege($1, $2, $3) AS b`, [role, t, priv])).b).toBe(esperado);
      for (const t of ["public.markup_arquitetura", "public.markup_faixas"]) {
        await tbl("authenticated", t, "SELECT", true);
        await tbl("authenticated", t, "INSERT", false);
        await tbl("authenticated", t, "UPDATE", false);
        await tbl("authenticated", t, "DELETE", false);
        await tbl("anon", t, "SELECT", false);
      }

      // rollback remove as 3 funcoes e as 2 tabelas
      await c.query(`SET LOCAL app.confirmo_apagar_markup_arquitetura = 'sim'`);
      await aplicarArquivo(c, DOWN);
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE proname IN ('markup_arquitetura_salvar','_markup_arquitetura_salvar_core','_markup_valida_escopo')`)).n).toBe("0");
      expect((await um<{ a: string | null; f: string | null }>(c, `SELECT to_regclass('public.markup_arquitetura')::text AS a, to_regclass('public.markup_faixas')::text AS f`))).toMatchObject({ a: null, f: null });
    });
  });
});
