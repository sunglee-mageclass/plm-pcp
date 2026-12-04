/**
 * MARKUP AVANCADO - Task 3 (banco): RPC de LEITURA markup_matriz (migration 20261222120000).
 * BEGIN...ROLLBACK, SO na copia local (a migration e aplicada DENTRO da txn por `aplicarArquivo` - sem BEGIN/COMMIT, NUNCA \i).
 * Semeia alguns modelos numa colecao com dims/custo/preco e confere:
 *  - as combinacoes aparecem com a contagem (qtd) certa; reprovado NAO entra;
 *  - MACRO agrupa SEM sub_tecido (2 modelos de mesma linha/grupo/cat/cat_tecido mas sub_tecido diferente = 1 combinacao, qtd 2);
 *    MICRO separa por sub_tecido (2 combinacoes, qtd 1 cada);
 *  - precos (preco_venda>0) e nomes das dims vem preenchidos;
 *  - a arquitetura salva (via markup_arquitetura_salvar da T2) aparece casada na combinacao certa (markup/min/max/alvo/ocasiao);
 *  - faixas = valores do markup_faixas do escopo, ordenados;
 *  - multi-tenant: a loja B nao ve os modelos de A (escopo por tenant_id);
 *  - gates: sem login = 42501; modulo criacao desligado = 42501;
 *  - anti-drift ACL: _core sem EXECUTE p/ anon/authenticated/PUBLIC; wrapper so authenticated/service_role; rollback limpa.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG_T2 = "supabase/migrations/20261222110000_markup_arquitetura.sql";
const MIG = "supabase/migrations/20261222120000_markup_matriz.sql";
const DOWN = "supabase/rollback/20261222120000_markup_matriz_down.sql";
const WRAP = "public.markup_matriz(text,uuid,uuid,uuid,uuid,boolean)";
const CORE = "public._markup_matriz_core(uuid,text,uuid,uuid,uuid,uuid,boolean)";

/** Aplica a T2 (se faltar) e a T3 na txn. */
async function aplica(c: Client): Promise<void> {
  // na copia local a T2 pode ja existir; a migration e idempotente (CREATE OR REPLACE / IF NOT EXISTS).
  const t2 = await um<{ n: string }>(c, "SELECT to_regclass('public.markup_arquitetura')::text AS n");
  if (!t2.n) await aplicarArquivo(c, MIG_T2);
  await aplicarArquivo(c, MIG);
}

/** Chama o wrapper DENTRO de um SAVEPOINT. */
async function matriz(
  c: Client,
  a: { nivel?: string; colecao_id?: string | null; subcolecao_id?: string | null; mes_id?: string | null; ano_id?: string | null; micro?: boolean },
): Promise<{ ok?: any; erro?: string }> {
  await c.query("SAVEPOINT mm_call");
  try {
    const r = await c.query(`SELECT public.markup_matriz($1,$2,$3,$4,$5,$6) AS r`, [
      a.nivel ?? "colecao",
      a.colecao_id ?? null,
      a.subcolecao_id ?? null,
      a.mes_id ?? null,
      a.ano_id ?? null,
      a.micro ?? false,
    ]);
    await c.query("RELEASE SAVEPOINT mm_call");
    return { ok: r.rows[0].r };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT mm_call");
    return { erro: `${e.code} ${e.message}` };
  }
}

// ids fixos da fixture (semeados como postgres, sem JWT)
const COL = "c0000000-0000-4000-8000-000000000001";
const GRUPO = "c0000000-0000-4000-8000-0000000000a1";
const CAT = "c0000000-0000-4000-8000-0000000000a2";
const LINHA = "c0000000-0000-4000-8000-0000000000a3";
const CT = "c0000000-0000-4000-8000-0000000000b1"; // categoria tecido
const ST1 = "c0000000-0000-4000-8000-0000000000b2"; // subcategoria tecido 1
const ST2 = "c0000000-0000-4000-8000-0000000000b3"; // subcategoria tecido 2
const ART1 = "c0000000-0000-4000-8000-0000000000c1";
const ART2 = "c0000000-0000-4000-8000-0000000000c2";

/** Semeia o cadastro (dims) + 3 modelos no escopo colecao. 2 na MESMA combinacao macro (sub_tecido diferente) + 1 reprovado. */
async function seed(c: Client, tenant: string): Promise<{ m1: string; m2: string; mReprov: string }> {
  const m1 = "d0000000-0000-4000-8000-000000000001";
  const m2 = "d0000000-0000-4000-8000-000000000002";
  const mReprov = "d0000000-0000-4000-8000-000000000003";
  await semJwt(c, async () => {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao":true}'::jsonb WHERE tenant_id = $1`, [tenant]);
    await c.query(`INSERT INTO public.colecoes (id, tenant_id, nome) VALUES ($1,$2,'Col Markup T3') ON CONFLICT (id) DO NOTHING`, [COL, tenant]);
    await c.query(`INSERT INTO public.grupos_produto (id, tenant_id, nome) VALUES ($1,$2,'Grupo MK') ON CONFLICT (id) DO NOTHING`, [GRUPO, tenant]);
    await c.query(`INSERT INTO public.categorias_produto (id, tenant_id, nome, grupo_id) VALUES ($1,$2,'Cat MK',$3) ON CONFLICT (id) DO NOTHING`, [CAT, tenant, GRUPO]);
    await c.query(`INSERT INTO public.linhas (id, tenant_id, nome) VALUES ($1,$2,'Linha MK') ON CONFLICT (id) DO NOTHING`, [LINHA, tenant]);
    await c.query(`INSERT INTO public.categorias_tecido (id, tenant_id, nome) VALUES ($1,$2,'CatTec MK') ON CONFLICT (id) DO NOTHING`, [CT, tenant]);
    await c.query(`INSERT INTO public.subcategorias_tecido (id, tenant_id, nome, categoria_tecido_id) VALUES ($1,$2,'SubTec A',$4),($3,$2,'SubTec B',$4) ON CONFLICT (id) DO NOTHING`, [ST1, tenant, ST2, CT]);
    // artigos (mesma categoria de tecido, subcategorias diferentes) — categoria_tecido_id setado = usado direto pelo core
    await c.query(`INSERT INTO public.artigos (id, tenant_id, nome, categoria_tecido_id) VALUES ($1,$2,'Artigo A',$4),($3,$2,'Artigo B',$4) ON CONFLICT (id) DO NOTHING`, [ART1, tenant, ART2, CT]);
    await c.query(
      `INSERT INTO public.artigo_categorias_tecido (artigo_id, categoria_tecido_id, subcategoria_tecido_id) VALUES ($1,$3,$4),($2,$3,$5)`,
      [ART1, ART2, CT, ST1, ST2],
    );
    // 3 modelos: m1/m2 mesma linha/grupo/cat/cat_tecido; sub_tecido difere (A vs B). mReprov = reprovado.
    for (const [id, art, preco] of [[m1, ART1, 100], [m2, ART2, 200]] as [string, string, number][]) {
      await c.query(
        `INSERT INTO public.modelos (id, tenant_id, nome, colecao_id, categoria_principal_id, subcategoria1_id, linha_id, preco_venda)
         VALUES ($1,$2,$3,$4,$5,NULL,$6,$7)`,
        [id, tenant, `Modelo ${art.slice(-2)}`, COL, CAT, LINHA, preco],
      );
      await c.query(`INSERT INTO public.modelo_tecidos (id, modelo_id, artigo_id, tipo, numero) VALUES (gen_random_uuid(),$1,$2,'tecido',1)`, [id, art]);
    }
    await c.query(
      `INSERT INTO public.modelos (id, tenant_id, nome, colecao_id, categoria_principal_id, linha_id, preco_venda, status_planejamento)
       VALUES ($1,$2,'Reprovado',$3,$4,$5,999,'reprovado')`,
      [mReprov, tenant, COL, CAT, LINHA],
    );
  });
  return { m1, m2, mReprov };
}

describe.skipIf(!RODA)("Markup Avancado T3 - markup_matriz", () => {
  it("combinacoes/qtd; reprovado nao entra; MACRO agrupa sem sub_tecido, MICRO separa; precos+nomes; arquitetura casada", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await seed(c, T);
      await comoUsuario(c);

      // MACRO: m1+m2 caem na MESMA combinacao (sub_tecido NULL no macro); reprovado fora -> 1 combinacao, qtd 2
      const macro = (await matriz(c, { colecao_id: COL, micro: false })).ok;
      expect(macro.nivel).toBe("colecao");
      expect(Array.isArray(macro.combinacoes)).toBe(true);
      expect(macro.combinacoes).toHaveLength(1);
      const comb = macro.combinacoes[0];
      expect(comb.qtd).toBe(2);
      expect(comb.grupo_nome).toBe("Grupo MK");
      expect(comb.categoria_nome).toBe("Cat MK");
      expect(comb.linha_nome).toBe("Linha MK");
      expect(comb.categoria_tecido_nome).toBe("CatTec MK");
      expect(comb.subcategoria_tecido_id).toBeNull();
      expect(comb.precos.map(Number).sort((a: number, b: number) => a - b)).toEqual([100, 200]);
      expect(comb.custos).toHaveLength(2); // 2 modelos com entrada no custo
      // sem arquitetura salva ainda
      expect(comb.markup).toBeNull();
      expect(comb.preco_min).toBeNull();

      // MICRO: separa por sub_tecido -> 2 combinacoes, qtd 1 cada
      const micro = (await matriz(c, { colecao_id: COL, micro: true })).ok;
      expect(micro.combinacoes).toHaveLength(2);
      expect(micro.combinacoes.map((x: any) => x.qtd).sort()).toEqual([1, 1]);
      const subNomes = micro.combinacoes.map((x: any) => x.subcategoria_tecido_nome).sort();
      expect(subNomes).toEqual(["SubTec A", "SubTec B"]);

      // salva a arquitetura (T2) para a combinacao macro (linha+grupo+cat+cat_tecido, sub_tecido null)
      await c.query(`SELECT public.markup_arquitetura_salvar($1,$2,NULL,NULL,NULL,$3,$4::jsonb)`, [
        "colecao",
        COL,
        [58, 98, 198],
        JSON.stringify([
          {
            linha_id: LINHA,
            grupo_id: GRUPO,
            categoria_id: CAT,
            categoria_tecido_id: CT,
            markup: 5.3,
            preco_min: 98,
            preco_max: 198,
            modelos_alvo: 7,
            ocasiao: "festa",
          },
        ]),
      ]);

      const macro2 = (await matriz(c, { colecao_id: COL, micro: false })).ok;
      expect(macro2.faixas.map(Number)).toEqual([58, 98, 198]);
      const c2 = macro2.combinacoes[0];
      expect(Number(c2.markup)).toBe(5.3);
      expect(Number(c2.preco_min)).toBe(98);
      expect(Number(c2.preco_max)).toBe(198);
      expect(c2.modelos_alvo).toBe(7);
      expect(c2.ocasiao).toBe("festa");
      expect(c2.qtd).toBe(2); // a derivada continua certa
    });
  });

  it("multi-tenant: a loja B nao ve os modelos (nem a arquitetura) da loja A", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await seed(c, T);
      const outro = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1", [T])).id;
      await semJwt(c, () =>
        c.query(`UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao":true}'::jsonb WHERE tenant_id = $1`, [outro]),
      );
      // usuario da loja B
      await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = 'f1378ea4-5f6a-47ed-8ac4-95accd03326e'`, [outro]);
      await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: "f1378ea4-5f6a-47ed-8ac4-95accd03326e", role: "authenticated" })]);
      const r = (await matriz(c, { colecao_id: COL, micro: false })).ok;
      expect(r.combinacoes).toHaveLength(0); // escopo e por tenant_id: a loja B nao ve a colecao/modelos de A
    });
  });

  it("gates: sem login = 42501; modulo criacao desligado = 42501 (usuario comum; super admin fura o modulo)", async () => {
    const U_COMUM = "ab120000-0000-4000-8000-0000000000c1";
    await withTx(async (c) => {
      await aplica(c);
      await seed(c, T);
      await semUsuario(c);
      expect((await matriz(c, { colecao_id: COL })).erro).toMatch(/42501.*nao_autenticado/);

      // usuario COMUM da loja (super admin fura tenant_module_enabled, por isso nao serve p/ testar o gate de modulo)
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Markup comum','user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
        [U_COMUM, T, `${U_COMUM}@teste`],
      );
      await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U_COMUM, role: "authenticated" })]);
      await semJwt(c, () =>
        c.query(`UPDATE public.tenant_config SET modules = coalesce(modules,'{}'::jsonb) || '{"criacao":false}'::jsonb WHERE tenant_id = $1`, [T]),
      );
      expect((await matriz(c, { colecao_id: COL })).erro).toMatch(/42501.*modulo_desligado: criacao/);
    });
  });

  it("SEGURANCA (P-230, achado HIGH): usuario SEM permissao de custos recebe custos: [] (mascara igual ao wrapper)", async () => {
    const U_COMUM = "ab120000-0000-4000-8000-0000000000c2";
    await withTx(async (c) => {
      await aplica(c);
      await seed(c, T);
      // super admin (comoUsuario) VE custos — caminho positivo (prova que a matriz traz custo quando pode)
      await comoUsuario(c);
      const comAdmin = (await matriz(c, { colecao_id: COL, micro: false })).ok;
      expect(comAdmin.combinacoes[0].custos.length).toBeGreaterThan(0);

      // usuario COMUM da loja, SEM nenhuma permissao de custos -> _pode_ver_custos()=false -> custos: []
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Markup sem custo','user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, role = 'user'`,
        [U_COMUM, T, `${U_COMUM}@teste`],
      );
      // da SO a permissao de VER a pagina (p/ passar o modulo criacao), NUNCA as de custo
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
         VALUES ($1,$2,'criacao_planejamento',true,false)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true`,
        [U_COMUM, T],
      );
      await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U_COMUM, role: "authenticated" })]);

      const semCusto = (await matriz(c, { colecao_id: COL, micro: false })).ok;
      expect(Array.isArray(semCusto.combinacoes)).toBe(true);
      // a matriz ainda vem (qtd/precos/dims), mas custos vazio em TODA combinacao
      for (const comb of semCusto.combinacoes) {
        expect(comb.custos).toEqual([]);
      }
      // precos (preco_venda, nao e custo) continuam vindo — nao sao mascarados
      expect(semCusto.combinacoes.some((x: any) => x.precos.length > 0)).toBe(true);
    });
  });

  it("anti-drift ACL: _core sem EXECUTE p/ anon/authenticated/PUBLIC; wrapper so authenticated/service_role; rollback limpa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const ok = async (role: string, fn: string, esperado: boolean) =>
        expect((await um<{ b: boolean }>(c, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS b`, [role, fn])).b).toBe(esperado);
      await ok("authenticated", WRAP, true);
      await ok("service_role", WRAP, true);
      await ok("anon", WRAP, false);
      await ok("authenticated", CORE, false);
      await ok("anon", CORE, false);

      await aplicarArquivo(c, DOWN);
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE proname IN ('markup_matriz','_markup_matriz_core')`)).n).toBe("0");
    });
  });
});
