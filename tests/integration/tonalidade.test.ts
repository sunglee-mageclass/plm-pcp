// Deploy C Item 2 — Tonalidade da Cor apelido (`20261231820000` + `20261231830000`):
// testes de integração transacionais (withTx, 100% revertido) cobrindo:
//   1. Constraint CHECK + gatilho `trg_cores_apelido_tonalidade` (INSERT obrigatório, legado NULL preservado no UPDATE,
//      impede limpar para NULL, valor inválido = 23514, auditoria e ACL).
//   2. Exportar dados: Produto (3 origens, níveis 1/2/3), Tecido e Aviamento devolvendo `tonalidade` formatada
//      ('Claro' / 'Médio' / 'Escuro' / null).
//   3. Relatórios: `relatorio_opcoes`, agrupamento por eixo `tonalidade` (inclusive `— (sem tonalidade)` e produto multi-cor
//      sem inflar o Total geral) e filtro `filtros.tonalidades` (incluindo `'__sem__'`).
//
// Roda na cópia/clone local com a cadeia `800000 -> 810000 -> 820000 -> 830000` aplicada; se a cópia ainda não tem
// `cores_apelido.tonalidade`, o teste pula graciosamente (mantendo `postgres` local intocado).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE, USER_TESTE } from "./db";

const LOCAL = ehBancoLocal();
const T = TENANT_TESTE;
const U = USER_TESTE;

async function temItem2(c: Client): Promise<boolean> {
  const r = await um<{ ok: boolean }>(
    c,
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade'
     ) AND position('tonalidade' IN pg_get_functiondef('public._relatorio_catalogo()'::regprocedure)) > 0 AS ok`,
  );
  return r.ok;
}

async function erroSql(c: Client, sql: string, params: unknown[] = []): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT ton_err");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT ton_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT ton_err");
    return { code: e.code, message: String(e.message) };
  }
}

const novoId = async (c: Client, sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;

describe.skipIf(!hasDb || !LOCAL)("Deploy C Item 2 — Cor apelido: Tonalidade (banco)", () => {
  it("cores_apelido: INSERT exige tonalidade, aceita claro/medio/escuro, recusa invalido (23514); UPDATE preserva legado NULL mas impede limpar quem ja tem; auditoria e ACL", async () => {
    await withTx(async (c) => {
      if (!(await temItem2(c))) return;
      await comoUsuario(c, U);

      const corId = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'ZZ-TON Azul') RETURNING id", [T]);

      // INSERT sem tonalidade / NULL / vazio / espacos -> P0001 tonalidade_obrigatoria
      for (const val of [null, "", "   "]) {
        const e = await erroSql(
          c,
          "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-TON Sem', $2, $3)",
          [T, corId, val],
        );
        expect(e, `val=${String(val)}`).toMatchObject({ code: "P0001" });
        expect(e!.message).toMatch(/^tonalidade_obrigatoria:/);
      }
      const eOmit = await erroSql(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id) VALUES ($1, 'ZZ-TON Omit', $2)",
        [T, corId],
      );
      expect(eOmit).toMatchObject({ code: "P0001" });
      expect(eOmit!.message).toMatch(/^tonalidade_obrigatoria:/);

      // INSERT com valor invalido -> 23514 (CHECK)
      const eInv = await erroSql(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-TON Inv', $2, 'pastel')",
        [T, corId],
      );
      expect(eInv).toMatchObject({ code: "23514" });

      // INSERT valido: claro, medio, escuro (inclusive com espacos nas pontas)
      const apClaro = await novoId(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-TON Bebe', $2, ' claro ') RETURNING id",
        [T, corId],
      );
      const apMedio = await novoId(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-TON Royal', $2, 'medio') RETURNING id",
        [T, corId],
      );
      const apEscuro = await novoId(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-TON Marinho', $2, 'escuro') RETURNING id",
        [T, corId],
      );
      expect((await um<{ tonalidade: string }>(c, "SELECT tonalidade FROM public.cores_apelido WHERE id = $1", [apClaro])).tonalidade).toBe("claro");
      expect((await um<{ tonalidade: string }>(c, "SELECT tonalidade FROM public.cores_apelido WHERE id = $1", [apMedio])).tonalidade).toBe("medio");
      expect((await um<{ tonalidade: string }>(c, "SELECT tonalidade FROM public.cores_apelido WHERE id = $1", [apEscuro])).tonalidade).toBe("escuro");

      // UPDATE em registro com tonalidade: trocar valor passa; limpar para NULL ou '' falha (P0001)
      await c.query("UPDATE public.cores_apelido SET tonalidade = 'escuro' WHERE id = $1", [apClaro]);
      expect((await um<{ tonalidade: string }>(c, "SELECT tonalidade FROM public.cores_apelido WHERE id = $1", [apClaro])).tonalidade).toBe("escuro");

      for (const limpar of [null, "", "  "]) {
        const eLimpar = await erroSql(c, "UPDATE public.cores_apelido SET tonalidade = $1 WHERE id = $2", [limpar, apClaro]);
        expect(eLimpar, `limpar=${String(limpar)}`).toMatchObject({ code: "P0001" });
        expect(eLimpar!.message).toMatch(/^tonalidade_obrigatoria:.*limpar/);
      }

      // UPDATE em registro ANTIGO com tonalidade NULL: pode atualizar nome/sigla_sku mantendo NULL, ou preencher tonalidade
      const legado = await c.query<{ id: string }>(
        "SELECT id FROM public.cores_apelido WHERE tonalidade IS NULL LIMIT 1",
      );
      expect(legado.rows.length, "copia local precisa ter ao menos 1 cor_apelido legada com tonalidade NULL").toBeGreaterThan(0);
      const legId = legado.rows[0].id;
      await c.query("UPDATE public.cores_apelido SET sigla_sku = 'LG1' WHERE id = $1", [legId]);
      expect((await um<{ tonalidade: string | null; sigla_sku: string }>(c, "SELECT tonalidade, sigla_sku FROM public.cores_apelido WHERE id = $1", [legId]))).toEqual({
        tonalidade: null,
        sigla_sku: "LG1",
      });
      await c.query("UPDATE public.cores_apelido SET tonalidade = 'medio' WHERE id = $1", [legId]);
      expect((await um<{ tonalidade: string }>(c, "SELECT tonalidade FROM public.cores_apelido WHERE id = $1", [legId])).tonalidade).toBe("medio");
      // Depois de preenchido, nao volta mais para NULL
      const eLimparLeg = await erroSql(c, "UPDATE public.cores_apelido SET tonalidade = NULL WHERE id = $1", [legId]);
      expect(eLimparLeg).toMatchObject({ code: "P0001" });

      // Auditoria: audit_log registrou a mudanca de tonalidade no UPDATE de apClaro (claro -> escuro)
      const aud = await c.query<{ acao: string; dados: Record<string, any> }>(
        "SELECT acao, dados FROM public.audit_log WHERE tabela = 'cores_apelido' AND registro_id = $1 AND acao = 'editar' ORDER BY created_at DESC LIMIT 1",
        [apClaro],
      );
      expect(aud.rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(aud.rows[0].dados)).toContain("claro");
      expect(JSON.stringify(aud.rows[0].dados)).toContain("escuro");

      // ACL: fn_cores_apelido_tonalidade e os 7 cores fechados para anon/authenticated/PUBLIC
      // (_exportar_tecidos_core: aceita 5 args pré-Deploy D ou 6 args pós-Deploy D 900000)
      const sigTecidoCore = (await um<{ sig: string }>(
        c,
        `SELECT coalesce(
                  to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)'),
                  to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')
                )::text AS sig`,
      )).sig;
      for (const sig of [
        "public.fn_cores_apelido_tonalidade()",
        "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)",
        sigTecidoCore,
        "public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)",
        "public._relatorio_catalogo()",
        "public._relatorio_dim_sql(text)",
        "public._relatorio_executar_core(uuid,jsonb)",
        "public._relatorio_opcoes_core(uuid)",
      ]) {
        const acl = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
          [sig],
        );
        expect(acl, sig).toEqual({ anon: false, auth: false, svc: true });
      }
    });
  });

  it("Exportar dados (Produto, Tecido e Aviamento): retorna tonalidade formatada (Claro/Médio/Escuro/null) no nivel variante", async () => {
    await withTx(async (c) => {
      if (!(await temItem2(c))) return;
      await comoUsuario(c, U);

      const corId = await novoId(c, "INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, 'ZZ-ET Verde', 'VD') RETURNING id", [T]);
      const apClaro = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'ZZ-ET Menta', $2, 'MN', 'claro') RETURNING id", [T, corId]);
      const apMedio = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'ZZ-ET Bandeira', $2, 'BD', 'medio') RETURNING id", [T, corId]);
      const apEscuro = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'ZZ-ET Musgo', $2, 'MS', 'escuro') RETURNING id", [T, corId]);
      // legado NULL na Loja Teste (se existir)
      const legRes = await c.query<{ id: string; cor_base_id: string }>(
        "SELECT id, cor_base_id FROM public.cores_apelido WHERE tenant_id = $1 AND tonalidade IS NULL LIMIT 1",
        [T],
      );
      const apLeg = legRes.rows[0] ?? null;

      // 1) TECIDO com variantes Claro, Médio, Escuro e sem apelido
      const artId = await novoId(c, "INSERT INTO public.artigos (tenant_id, nome, unidade_medida) VALUES ($1, 'ZZ-ET Linho', 'metro') RETURNING id", [T]);
      const vt1 = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apClaro]);
      const vt2 = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apMedio]);
      const vt3 = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apEscuro]);
      const vt4 = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, NULL) RETURNING id", [T, artId, corId]);

      const expTec = (await um<{ j: any }>(
        c,
        `SELECT public._exportar_tecidos_core($1, NULL, ARRAY['nome','cor_base','cor_apelido','tonalidade'], ARRAY['1','2'], NULL) AS j`,
        [T],
      )).j;
      const tecN1 = expTec.niveis["1"].find((l: any) => l.nome === "ZZ-ET Linho");
      expect(tecN1.tonalidade).toBeNull();
      const tecN2 = expTec.niveis["2"].filter((l: any) => l.nome === "ZZ-ET Linho");
      expect(tecN2.map((l: any) => [l.cor_apelido, l.tonalidade])).toEqual(
        expect.arrayContaining([
          [null, null], // linha pai
          ["ZZ-ET Menta", "Claro"],
          ["ZZ-ET Bandeira", "Médio"],
          ["ZZ-ET Musgo", "Escuro"],
        ]),
      );
      // variante sem apelido tem cor_base preenchida e tonalidade null
      expect(tecN2.some((l: any) => l.cor_base === "ZZ-ET Verde" && l.cor_apelido === null && l.tonalidade === null)).toBe(true);

      // 2) AVIAMENTO com variantes Claro e Escuro
      const aviId = await novoId(c, "INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, 'ZZ-ET Botao') RETURNING id", [T]);
      await c.query("INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4)", [T, aviId, corId, apClaro]);
      await c.query("INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4)", [T, aviId, corId, apEscuro]);
      await c.query("INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, NULL)", [T, aviId, corId]);

      const expAvi = (await um<{ j: any }>(
        c,
        `SELECT public._exportar_aviamentos_core($1, NULL, NULL, ARRAY['nome','cor_base','cor_apelido','tonalidade'], ARRAY['1','2'], NULL) AS j`,
        [T],
      )).j;
      const aviN1 = expAvi.niveis["1"].find((l: any) => l.nome === "ZZ-ET Botao");
      expect(aviN1.tonalidade).toBeNull();
      const aviN2 = expAvi.niveis["2"].filter((l: any) => l.nome === "ZZ-ET Botao");
      expect(aviN2.map((l: any) => [l.cor_apelido, l.tonalidade])).toEqual(
        expect.arrayContaining([
          ["ZZ-ET Menta", "Claro"],
          ["ZZ-ET Musgo", "Escuro"],
        ]),
      );
      expect(aviN2.some((l: any) => l.cor_base === "ZZ-ET Verde" && l.cor_apelido === null && l.tonalidade === null)).toBe(true);

      // 3) PRODUTO (interno + revenda + importado) numa colecao exclusiva
      const COL = "ZZ-COL-TON-EXP";
      // interno com 4 variantes (Claro, Médio, Escuro, sem apelido)
      const modInt = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem) VALUES ($1, 'ZZ-ET Vestido Int', 'RTON1', $2, 'interno') RETURNING id", [T, COL]);
      const mt = await novoId(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, tipo, numero) VALUES ($1, $2, 'tecido', 1) RETURNING id", [modInt, artId]);
      for (const [idx, vt] of [vt1, vt2, vt3, vt4].entries()) {
        await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, $3)", [mt, vt, idx + 1]);
        await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, 2)", [modInt, idx + 1, JSON.stringify({ "38|P": 2 })]);
      }

      // revenda com Claro (+ legado NULL se existir na Loja Teste)
      const modRev = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem) VALUES ($1, 'ZZ-ET Bolsa Rev', 'RTON2', $2, 'revenda') RETURNING id", [T, COL]);
      const pa = await novoId(c, "INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ZZ-ET Bolsa Rev') RETURNING id", [T, modRev]);
      await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, cor_id, cor_apelido_id, ordem) VALUES ($1, $2, $3, $4, 1)", [T, pa, corId, apClaro]);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 3)", [modRev, JSON.stringify({ "38|P": 3 })]);
      if (apLeg) {
        await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, cor_id, cor_apelido_id, ordem) VALUES ($1, $2, $3, $4, 2)", [T, pa, apLeg.cor_base_id, apLeg.id]);
        await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, $2::jsonb, 1)", [modRev, JSON.stringify({ "38|P": 1 })]);
      }

      // importado com Escuro
      const modImp = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem) VALUES ($1, 'ZZ-ET Oculos Imp', 'RTON3', $2, 'importado') RETURNING id", [T, COL]);
      const pi = await novoId(c, "INSERT INTO public.produtos_importados (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ZZ-ET Oculos Imp') RETURNING id", [T, modImp]);
      await c.query("INSERT INTO public.produto_importado_variantes (tenant_id, produto_importado_id, cor_id, cor_apelido_id, ordem) VALUES ($1, $2, $3, $4, 1)", [T, pi, corId, apEscuro]);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 4)", [modImp, JSON.stringify({ "38|P": 4 })]);

      const expProd = (await um<{ j: any }>(
        c,
        `SELECT public._exportar_produtos_core($1, $2, NULL, ARRAY['nome','cor_base','cor_apelido','tonalidade','tamanho'], ARRAY['1','2','3'], NULL, 0) AS j`,
        [T, COL],
      )).j;
      expect(expProd.colunas).toEqual(["nome", "cor_base", "cor_apelido", "tonalidade", "tamanho"]);
      // Nivel 1: sempre null
      for (const l of expProd.niveis["1"]) expect(l.tonalidade).toBeNull();
      // Nivel 2: linhas filhas com tonalidade formatada
      const intN2 = expProd.niveis["2"].filter((l: any) => l.nome === "ZZ-ET Vestido Int" && l.cor_base !== null);
      expect(intN2.map((l: any) => [l.cor_apelido, l.tonalidade])).toEqual([
        ["ZZ-ET Menta", "Claro"],
        ["ZZ-ET Bandeira", "Médio"],
        ["ZZ-ET Musgo", "Escuro"],
        [null, null],
      ]);
      const revN2 = expProd.niveis["2"].filter((l: any) => l.nome === "ZZ-ET Bolsa Rev" && l.cor_base !== null);
      expect(revN2[0].tonalidade).toBe("Claro");
      if (apLeg) expect(revN2[1].tonalidade).toBeNull();
      const impN2 = expProd.niveis["2"].filter((l: any) => l.nome === "ZZ-ET Oculos Imp" && l.cor_base !== null);
      expect(impN2[0].tonalidade).toBe("Escuro");
      // Nivel 3 tambem leva tonalidade
      const impN3 = expProd.niveis["3"].filter((l: any) => l.nome === "ZZ-ET Oculos Imp" && l.cor_base !== null);
      expect(impN3[0].tonalidade).toBe("Escuro");
    });
  });

  it("Relatorios: eixo `tonalidade` agrupa (Claro/Médio/Escuro/— (sem tonalidade)) sem inflar total e filtro `tonalidades` (incluindo __sem__) filtra corretamente", async () => {
    await withTx(async (c) => {
      if (!(await temItem2(c))) return;
      await comoUsuario(c, U);

      const COL = "ZZ-COL-TON-REL";
      const corId = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'ZZ-RT Azul') RETURNING id", [T]);
      const apClaro = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-RT Ceu', $2, 'claro') RETURNING id", [T, corId]);
      const apMedio = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-RT Bic', $2, 'medio') RETURNING id", [T, corId]);
      const apEscuro = await novoId(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'ZZ-RT Noite', $2, 'escuro') RETURNING id", [T, corId]);

      const artId = await novoId(c, "INSERT INTO public.artigos (tenant_id, nome, unidade_medida) VALUES ($1, 'ZZ-RT Seda', 'metro') RETURNING id", [T]);
      const vtClaro = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apClaro]);
      const vtMedio = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apMedio]);
      const vtEscuro = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3, $4) RETURNING id", [T, artId, corId, apEscuro]);

      // M1 (interno): tem Claro E Escuro (multi-tonalidade: conta 1 em Claro, 1 em Escuro, mas 1 no Total geral!)
      const m1 = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, colecao, origem) VALUES ($1, 'ZZ-RT M1', $2, 'interno') RETURNING id", [T, COL]);
      const mt1 = await novoId(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, tipo, numero) VALUES ($1, $2, 'tecido', 1) RETURNING id", [m1, artId]);
      await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1), ($1, $3, 2)", [mt1, vtClaro, vtEscuro]);

      // M2 (interno): so Medio
      const m2 = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, colecao, origem) VALUES ($1, 'ZZ-RT M2', $2, 'interno') RETURNING id", [T, COL]);
      const mt2 = await novoId(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, tipo, numero) VALUES ($1, $2, 'tecido', 1) RETURNING id", [m2, artId]);
      await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)", [mt2, vtMedio]);

      // M3 (revenda): sem apelido (cai em __sem__ = '— (sem tonalidade)')
      const m3 = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, colecao, origem) VALUES ($1, 'ZZ-RT M3', $2, 'revenda') RETURNING id", [T, COL]);
      const pa3 = await novoId(c, "INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ZZ-RT M3') RETURNING id", [T, m3]);
      await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, cor_id, cor_apelido_id, ordem) VALUES ($1, $2, $3, NULL, 1)", [T, pa3, corId]);

      // M4 (importado): sem variante nenhuma (tambem cai em __sem__)
      await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, colecao, origem) VALUES ($1, 'ZZ-RT M4', $2, 'importado') RETURNING id", [T, COL]);

      const rodar = async (cfg: Record<string, unknown>) =>
        (await um<{ j: any }>(c, "SELECT public.relatorio_executar($1::jsonb) AS j", [JSON.stringify(cfg)])).j;

      // 1) Agrupamento por eixo tonalidade (sem filtro de tonalidade)
      const rAll = await rodar({
        v: 1,
        eixos: ["tonalidade"],
        medidas: ["n_produtos"],
        filtros: { colecoes: [COL], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: true, desc: true },
      });
      expect(rAll.total_base).toBe(4);
      const porChave = new Map<string, { rotulo: string; n: number }>();
      let totalGeral = 0;
      for (const l of rAll.linhas) {
        if (l.chaves.length === 0) totalGeral = l.m.n_produtos;
        else porChave.set(l.chaves[0], { rotulo: l.rotulos[0], n: l.m.n_produtos });
      }
      expect(totalGeral).toBe(4); // M1 nao dobra o total geral!
      expect(porChave.get("claro")).toEqual({ rotulo: "Claro", n: 1 });
      expect(porChave.get("medio")).toEqual({ rotulo: "Médio", n: 1 });
      expect(porChave.get("escuro")).toEqual({ rotulo: "Escuro", n: 1 });
      expect(porChave.get("__sem__")).toEqual({ rotulo: "— (sem tonalidade)", n: 2 });

      // 2) Filtro tonalidades = ['claro'] -> apenas M1
      const rClaro = await rodar({
        v: 1,
        eixos: ["tonalidade"],
        medidas: ["n_produtos"],
        filtros: { colecoes: [COL], tonalidades: ["claro"], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      });
      expect(rClaro.total_base).toBe(1);

      // 3) Filtro tonalidades = ['medio', 'escuro'] -> M1 + M2 = 2
      const rME = await rodar({
        v: 1,
        eixos: [],
        medidas: ["n_produtos"],
        filtros: { colecoes: [COL], tonalidades: ["medio", "escuro"], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      });
      expect(rME.total_base).toBe(2);

      // 4) Filtro tonalidades = ['__sem__'] -> M3 (variante sem apelido) + M4 (sem variante) = 2
      const rSem = await rodar({
        v: 1,
        eixos: [],
        medidas: ["n_produtos"],
        filtros: { colecoes: [COL], tonalidades: ["__sem__"], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      });
      expect(rSem.total_base).toBe(2);
    });
  });
});
