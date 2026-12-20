// Opções dos filtros do Relatório personalizável (Task 4) — relatorio_opcoes / _relatorio_opcoes_core.
// Migration 20261125100000_relatorio_personalizavel.sql. SÓ na cópia local (Docker 54422), txn revertida (withTx).
// Se a cópia ainda não tem a função, a migration é aplicada DENTRO da txn pelo harness (mig-txn, nunca \i).
// Cobre: as 8 listas, cada item {id,nome}; o id é o valor que o filtro do MOTOR aceita; isolamento por loja; ACL; portão.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import {
  hasDb,
  withTx,
  comoUsuario,
  semUsuario,
  um,
  ehBancoLocal,
  TENANT_TESTE,
} from "./db";
import { aplicarArquivo } from "./mig-txn";

const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261125100000_relatorio_personalizavel.sql";
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // Ave Rara (só p/ provar isolamento)
const LISTAS = [
  "colecoes",
  "subcolecoes",
  "linhas",
  "grupos",
  "categorias",
  "estilistas",
  "etapas",
  "origens",
  "tonalidades",
] as const;

async function viva(c: Client): Promise<void> {
  const tem = (
    await um<{ ok: boolean }>(
      c,
      "SELECT to_regprocedure('public.relatorio_opcoes()') IS NOT NULL AS ok",
    )
  ).ok;
  if (!tem) {
    try {
      await aplicarArquivo(c, MIG);
    } finally {
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
    }
  }
}

async function opcoes(c: Client): Promise<any> {
  return (await um(c, "select public.relatorio_opcoes() j")).j;
}

async function erro(c: Client, sql: string): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT rel_err");
  try {
    await c.query(sql);
    await c.query("RELEASE SAVEPOINT rel_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT rel_err");
    return { code: e.code, message: String(e.message) };
  }
}

describe.skipIf(!hasDb || !LOCAL)("relatorio_opcoes (Task 4)", () => {
  it("devolve as 8 listas, cada item {id,nome}; o id é o valor aceito pelo filtro do motor; sem vazar outra loja", async () => {
    await withTx(async (c) => {
      await viva(c);
      const T = TENANT_TESTE;
      const id = async (sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;
      const grupo = await id(
        "insert into grupos_produto(tenant_id,nome) values ($1,'ZZ-OPC Grupo') returning id",
        [T],
      );
      const cat = await id(
        "insert into categorias_produto(tenant_id,nome,grupo_id) values ($1,'ZZ-OPC Cat',$2) returning id",
        [T, grupo],
      );
      const linha = await id("insert into linhas(tenant_id,nome) values ($1,'ZZ-OPC Linha') returning id", [T]);
      const est = await id(
        "insert into colaboradores(tenant_id,nome,tipo) values ($1,'ZZ-OPC Estilista','estilista') returning id",
        [T],
      );
      const mod = await id(
        "insert into colaboradores(tenant_id,nome,tipo) values ($1,'ZZ-OPC Modelista','modelista') returning id",
        [T],
      );
      // loja alheia: nada disto pode aparecer nas opções da Loja Teste
      await c.query("insert into linhas(tenant_id,nome) values ($1,'ZZ-OPC Linha ALHEIA')", [OUTRA_LOJA]);
      await c.query("insert into grupos_produto(tenant_id,nome) values ($1,'ZZ-OPC Grupo ALHEIO')", [OUTRA_LOJA]);
      await c.query(
        "insert into modelos(tenant_id,nome,colecao,subcolecao) values ($1,'ZZ-OPC Mod','ZZ-OPC Colecao','ZZ-OPC Sub')",
        [T],
      );

      await comoUsuario(c);
      const j = await opcoes(c);
      expect(Object.keys(j).sort()).toEqual([...LISTAS].sort());
      for (const k of LISTAS) {
        expect(Array.isArray(j[k]), k).toBe(true);
        for (const it of j[k]) {
          expect(Object.keys(it).sort(), k).toEqual(["id", "nome"]);
          expect(typeof it.id, k).toBe("string");
          expect(typeof it.nome, k).toBe("string");
        }
      }
      // cadastros da loja: id = uuid
      expect(j.linhas).toContainEqual({ id: linha, nome: "ZZ-OPC Linha" });
      expect(j.grupos).toContainEqual({ id: grupo, nome: "ZZ-OPC Grupo" });
      expect(j.categorias).toContainEqual({ id: cat, nome: "ZZ-OPC Cat" });
      expect(j.estilistas).toContainEqual({ id: est, nome: "ZZ-OPC Estilista" });
      expect(j.estilistas.map((x: any) => x.id)).not.toContain(mod); // só tipo estilista
      // coleção/subcoleção: id = nome (é como o motor filtra)
      expect(j.colecoes).toContainEqual({ id: "ZZ-OPC Colecao", nome: "ZZ-OPC Colecao" });
      expect(j.subcolecoes).toContainEqual({ id: "ZZ-OPC Sub", nome: "ZZ-OPC Sub" });
      // isolamento
      expect(JSON.stringify(j)).not.toMatch(/ALHEI/);
      // origens: lista fixa, ids = valores de modelos.origem
      expect(j.origens).toEqual([
        { id: "interno", nome: "Interno" },
        { id: "revenda", nome: "Revenda" },
        { id: "importado", nome: "Importado" },
      ]);
      // tonalidades: lista fixa (Deploy C Item 2)
      expect(j.tonalidades).toEqual([
        { id: "claro", nome: "Claro" },
        { id: "medio", nome: "Médio" },
        { id: "escuro", nome: "Escuro" },
        { id: "__sem__", nome: "Sem tonalidade" },
      ]);
      // etapas = colunas do kanban da loja (key + rótulo), na ordem do board
      const kb = await c.query(
        "select key, lbl from public._kanban_status_rows($1) order by ord",
        [TENANT_TESTE],
      );
      expect(kb.rows.length).toBeGreaterThan(0);
      expect(j.etapas).toEqual(kb.rows.map((r) => ({ id: r.key, nome: r.lbl })));
      // o id devolvido FUNCIONA como filtro do motor (round-trip)
      const r = (
        await um(c, "select public.relatorio_executar($1::jsonb) j", [
          JSON.stringify({
            v: 1,
            eixos: [],
            medidas: ["n_produtos"],
            filtros: {
              colecoes: ["ZZ-OPC Colecao"],
              subcolecoes: ["ZZ-OPC Sub"],
              linhas: [linha],
              grupos: [grupo],
              categorias: [cat],
              estilistas: [est],
              etapas: [j.etapas[0].id],
              origens: ["interno"],
              incluir_reprovados: true,
            },
            periodo: { base: "mes_ano_card" },
            grafico: { tipo: "barras" },
            opcoes: { subtotais: false },
          }),
        ])
      ).j;
      expect(r.total_base).toBe(0); // aceito (sem erro de config) e nenhum card casa todos os filtros
    });
  });

  it("loja sem cadastros: listas vazias (nunca null), origens e etapas presentes", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const j = await opcoes(c);
      for (const k of LISTAS) expect(Array.isArray(j[k]), k).toBe(true);
      expect(j.origens).toHaveLength(3);
    });
  });

  it("ACL: _core fechado (anon/authenticated/public sem EXECUTE); só o wrapper é do authenticated; chamada real", async () => {
    await withTx(async (c) => {
      await viva(c);
      for (const role of ["anon", "authenticated", "public"]) {
        const ok = (
          await um<{ ok: boolean }>(
            c,
            `select has_function_privilege($1, 'public._relatorio_opcoes_core(uuid)', 'EXECUTE') ok`,
            [role],
          )
        ).ok;
        expect(ok, `${role} no core`).toBe(false);
      }
      expect(
        (
          await um<{ ok: boolean }>(
            c,
            `select has_function_privilege('anon','public.relatorio_opcoes()','EXECUTE') ok`,
          )
        ).ok,
      ).toBe(false);
      expect(
        (
          await um<{ ok: boolean }>(
            c,
            `select has_function_privilege('authenticated','public.relatorio_opcoes()','EXECUTE') ok`,
          )
        ).ok,
      ).toBe(true);
      // 1 assinatura de cada, DEFINER, search_path pinado
      const n = await c.query(
        `select proname, count(*) n, bool_and(prosecdef) def, bool_and(proconfig @> array['search_path=public']) sp
           from pg_proc where pronamespace='public'::regnamespace
            and proname in ('relatorio_opcoes','_relatorio_opcoes_core') group by 1 order by 1`,
      );
      expect(n.rows.map((r) => [r.proname, Number(r.n), r.def, r.sp])).toEqual([
        ["_relatorio_opcoes_core", 1, true, true],
        ["relatorio_opcoes", 1, true, true],
      ]);
      // como authenticated: o wrapper passa; o core é recusado; anon é recusado
      await comoUsuario(c);
      await c.query("SET LOCAL ROLE authenticated");
      try {
        expect(Array.isArray((await opcoes(c)).origens)).toBe(true);
        const e1 = await erro(c, `select public._relatorio_opcoes_core('${TENANT_TESTE}'::uuid)`);
        expect(e1).toMatchObject({ code: "42501" });
        await c.query("SET LOCAL ROLE anon");
        const e2 = await erro(c, "select public.relatorio_opcoes()");
        expect(e2).toMatchObject({ code: "42501" });
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("portão: sem usuário → 42501 relatorio_nao_autenticado", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semUsuario(c);
      const e = await erro(c, "select public.relatorio_opcoes()");
      expect(e).toMatchObject({ code: "42501" });
      expect(e!.message).toMatch(/relatorio_nao_autenticado/);
    });
  });
});
