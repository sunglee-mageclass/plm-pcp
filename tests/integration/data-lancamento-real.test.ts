// Deploy C Item 4 — Data de lançamento REAL (`20261231840000` + `20261231850000`):
// testes de integração transacionais (withTx, 100% revertido) cobrindo:
//   1. `lancar_modelo`: exige e grava `data_lancamento_real` sem tocar `data_lancamento` planejada;
//      cancelar lançamento (`_send = false`) mantém ambas intactas; auditoria registra mudanças e verbos.
//   2. `salvar_card_planejamento`: grava e limpa `data_lancamento` e `data_lancamento_real` no `_header`.
//   3. `_avaliar_condicoes_kanban_core` + `_corvo_mapa_permissao`: avalia `data_lancamento_preenchida` e
//      `data_lancamento_real_preenchida` independentemente (4 combinações) e mapeia permissão no Corvo.
//   4. `_exportar_produtos_core`: exporta ambas colunas (`data_lancamento` e `data_lancamento_real`) em DD/MM/YYYY.
//   5. `_relatorio_executar_core`: filtra período por `base = 'data_lancamento_real'` e `base = 'data_lancamento'`.
//   6. ACLs + ciclo completo ida → idempotência → guarda LIFO → volta LIFO (`850000_down` → `840000_down` → `840000_down_drop`
//      com recusa sem SET e sucesso com SET) → re-ida.
//
// Roda na cópia/clone local com a cadeia `800000 -> 810000 -> 820000 -> 830000 -> 840000 -> 850000` aplicada;
// se a cópia ainda não tem `modelos.data_lancamento_real`, pula graciosamente (deixando `postgres` local intocado).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const LOCAL = ehBancoLocal();
const T = TENANT_TESTE;
const U = USER_TESTE;

const MIG_84 = "supabase/migrations/20261231840000_modelos_data_lancamento_real.sql";
const MIG_85 = "supabase/migrations/20261231850000_data_lancamento_real_exportar_relatorio.sql";
const DOWN_85 = "supabase/rollback/20261231850000_data_lancamento_real_exportar_relatorio_down.sql";
const DOWN_84 = "supabase/rollback/20261231840000_modelos_data_lancamento_real_down.sql";
const DROP_84 = "supabase/rollback/20261231840000_modelos_data_lancamento_real_down_drop.sql";

async function temItem4(c: Client): Promise<boolean> {
  const r = await um<{ ok: boolean }>(
    c,
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_lancamento_real'
     ) AND position('data_lancamento_real' IN pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'::regprocedure)) > 0 AS ok`,
  );
  return r.ok;
}

async function erroSql(c: Client, sql: string, params: unknown[] = []): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT dlr_err");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT dlr_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT dlr_err");
    return { code: e.code, message: String(e.message) };
  }
}

const novoId = async (c: Client, sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;

describe.skipIf(!hasDb || !LOCAL)("Deploy C Item 4 — Data de lançamento REAL (banco)", () => {
  it("lancar_modelo exige e grava data_lancamento_real sem tocar data_lancamento; cancelar mantém ambas; auditoria registra", async () => {
    await withTx(async (c) => {
      if (!(await temItem4(c))) return;
      await comoUsuario(c, U);

      const modId = await novoId(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, data_lancamento, custo_terceirizados_aprovado)
         VALUES ($1, 'ZZ-DLR Modelo Lancar', 'interno', '2027-01-10', true) RETURNING id`,
        [T],
      );
      const cadId = await novoId(
        c,
        `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`,
        [T, modId],
      );
      await c.query(
        `INSERT INTO public.controle_qualidade (tenant_id, cad_id, status) VALUES ($1, $2, 'confirmado')`,
        [T, cadId],
      );

      // Nasce vazia (nunca preenchida automaticamente)
      const inicial = await um<{ lancado: boolean; plan: string | null; real: string | null }>(
        c,
        `SELECT lancado, data_lancamento::text AS plan, data_lancamento_real::text AS real FROM public.modelos WHERE id = $1`,
        [modId],
      );
      expect(inicial).toEqual({ lancado: false, plan: "2027-01-10", real: null });

      // Lançar sem data real -> recusa 42501 mesmo com data_lancamento planejada preenchida
      const eSemData = await erroSql(c, `SELECT public.lancar_modelo($1, NULL::date, true)`, [modId]);
      expect(eSemData).toEqual({ code: "42501", message: "Informe a Data de Lançamento Real." });

      // Lançar com data real -> grava data_lancamento_real e NUNCA altera data_lancamento planejada
      await c.query(`SELECT public.lancar_modelo($1, '2027-01-22'::date, true)`, [modId]);
      const posLancar = await um<{ lancado: boolean; plan: string | null; real: string | null }>(
        c,
        `SELECT lancado, data_lancamento::text AS plan, data_lancamento_real::text AS real FROM public.modelos WHERE id = $1`,
        [modId],
      );
      expect(posLancar).toEqual({ lancado: true, plan: "2027-01-10", real: "2027-01-22" });

      // Cancelar lançamento -> lancado = false e preserva AMBAS as datas
      await c.query(`SELECT public.lancar_modelo($1, NULL::date, false)`, [modId]);
      const posCancelar = await um<{ lancado: boolean; plan: string | null; real: string | null }>(
        c,
        `SELECT lancado, data_lancamento::text AS plan, data_lancamento_real::text AS real FROM public.modelos WHERE id = $1`,
        [modId],
      );
      expect(posCancelar).toEqual({ lancado: false, plan: "2027-01-10", real: "2027-01-22" });

      // Auditoria: registrou lançamento (com data_lancamento_real) e cancelamento
      const aud = await c.query<{ verbo: string; dados: Record<string, any> }>(
        `SELECT verbo, dados FROM public.audit_log
          WHERE tabela = 'modelos' AND registro_id = $1 AND acao = 'editar'
          ORDER BY created_at ASC, id ASC`,
        [modId],
      );
      const lanc = aud.rows.find((r) => r.verbo === "lancou");
      expect(lanc).toBeDefined();
      expect(lanc!.dados.data_lancamento_real).toEqual({ de: null, para: "2027-01-22" });
      expect(lanc!.dados.data_lancamento).toBeUndefined();
      expect(aud.rows.some((r) => r.verbo === "desfez_lancamento")).toBe(true);
    });
  });

  it("salvar_card_planejamento grava e limpa data_lancamento e data_lancamento_real + auditoria", async () => {
    await withTx(async (c) => {
      if (!(await temItem4(c))) return;
      await comoUsuario(c, U);

      const mod = await um<{ id: string; rev: number }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'ZZ-DLR Save', 'interno') RETURNING id, rev`,
        [T],
      );

      const res1 = await um<{ r: { rev: number } }>(
        c,
        `SELECT public.salvar_card_planejamento($1, $2::jsonb, $3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL) AS r`,
        [mod.id, JSON.stringify({ data_lancamento: "2027-02-05", data_lancamento_real: "2027-02-18" }), mod.rev],
      );
      expect(
        await um<{ plan: string | null; real: string | null }>(
          c,
          `SELECT data_lancamento::text AS plan, data_lancamento_real::text AS real FROM public.modelos WHERE id = $1`,
          [mod.id],
        ),
      ).toEqual({ plan: "2027-02-05", real: "2027-02-18" });

      // Limpar apenas a real mantém a planejada
      await c.query(
        `SELECT public.salvar_card_planejamento($1, $2::jsonb, $3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
        [mod.id, JSON.stringify({ data_lancamento_real: null }), res1.r.rev],
      );
      expect(
        await um<{ plan: string | null; real: string | null }>(
          c,
          `SELECT data_lancamento::text AS plan, data_lancamento_real::text AS real FROM public.modelos WHERE id = $1`,
          [mod.id],
        ),
      ).toEqual({ plan: "2027-02-05", real: null });

      // Auditoria registrou ambos os updates de data_lancamento_real
      const aud = await c.query<{ dados: Record<string, any> }>(
        `SELECT dados FROM public.audit_log
          WHERE tabela = 'modelos' AND registro_id = $1 AND acao = 'editar' AND dados ? 'data_lancamento_real'
          ORDER BY created_at ASC, id ASC`,
        [mod.id],
      );
      const diffs = aud.rows.map((r) => r.dados.data_lancamento_real);
      expect(diffs).toHaveLength(2);
      expect(diffs).toContainEqual({ de: null, para: "2027-02-18" });
      expect(diffs).toContainEqual({ de: "2027-02-18", para: null });
    });
  });

  it("Kanban + Corvo: _avaliar_condicoes_kanban_core avalia planejada e real independentemente; _corvo_mapa_permissao mapeia real", async () => {
    await withTx(async (c) => {
      if (!(await temItem4(c))) return;
      await comoUsuario(c, U);

      const m00 = await novoId(c, `INSERT INTO public.modelos (tenant_id, nome) VALUES ($1, 'ZZ-DLR K00') RETURNING id`, [T]);
      const m10 = await novoId(c, `INSERT INTO public.modelos (tenant_id, nome, data_lancamento) VALUES ($1, 'ZZ-DLR K10', '2027-03-01') RETURNING id`, [T]);
      const m01 = await novoId(c, `INSERT INTO public.modelos (tenant_id, nome, data_lancamento_real) VALUES ($1, 'ZZ-DLR K01', '2027-03-10') RETURNING id`, [T]);
      const m11 = await novoId(c, `INSERT INTO public.modelos (tenant_id, nome, data_lancamento, data_lancamento_real) VALUES ($1, 'ZZ-DLR K11', '2027-03-01', '2027-03-10') RETURNING id`, [T]);

      const { mapa } = await um<{ mapa: Record<string, Record<string, boolean>> }>(
        c,
        `SELECT public._avaliar_condicoes_kanban_core($1, $2::uuid[]) AS mapa`,
        [T, [m00, m10, m01, m11]],
      );
      expect(mapa[m00]).toMatchObject({ data_lancamento_preenchida: false, data_lancamento_real_preenchida: false });
      expect(mapa[m10]).toMatchObject({ data_lancamento_preenchida: true, data_lancamento_real_preenchida: false });
      expect(mapa[m01]).toMatchObject({ data_lancamento_preenchida: false, data_lancamento_real_preenchida: true });
      expect(mapa[m11]).toMatchObject({ data_lancamento_preenchida: true, data_lancamento_real_preenchida: true });

      const corvo = await c.query<{ pagina: string; perna: string }>(
        `SELECT pagina, perna FROM public._corvo_mapa_permissao() WHERE condicao = 'data_lancamento_real_preenchida'`,
      );
      expect(corvo.rows).toEqual([{ pagina: "criacao_planejamento", perna: "qualquer" }]);
    });
  });

  it("Exportar + Relatórios: _exportar_produtos_core devolve as 2 datas (DD/MM/YYYY); _relatorio_executar_core filtra por data_lancamento_real e data_lancamento", async () => {
    await withTx(async (c) => {
      if (!(await temItem4(c))) return;
      await comoUsuario(c, U);

      const colNome = "ZZ-DLR-COL";
      await c.query(
        `INSERT INTO public.modelos (tenant_id, nome, colecao, origem, data_lancamento, data_lancamento_real)
         VALUES ($1, 'ZZ-DLR Exp1', $2, 'interno', '2092-04-05', '2092-05-15'),
                ($1, 'ZZ-DLR Exp2', $2, 'interno', '2092-05-10', NULL)`,
        [T, colNome],
      );

      // Exportar dados: ambas colunas
      const { res: exp } = await um<{ res: { colunas: string[]; niveis: { "1": Array<Record<string, unknown>> } } }>(
        c,
        `SELECT public._exportar_produtos_core($1, $2, NULL, ARRAY['nome', 'data_lancamento', 'data_lancamento_real'], ARRAY['1'], 50, 0) AS res`,
        [T, colNome],
      );
      expect(exp.colunas).toEqual(["nome", "data_lancamento", "data_lancamento_real"]);
      const l1 = exp.niveis["1"];
      expect(l1).toHaveLength(2);
      expect(l1.find((r) => r.nome === "ZZ-DLR Exp1")).toMatchObject({
        data_lancamento: "05/04/2092",
        data_lancamento_real: "15/05/2092",
      });
      expect(l1.find((r) => r.nome === "ZZ-DLR Exp2")).toMatchObject({
        data_lancamento: "10/05/2092",
        data_lancamento_real: null,
      });

      // Relatórios: filtro por periodo.base = 'data_lancamento_real' vs 'data_lancamento'
      const rodar = async (base: string, de: string, ate: string) => {
        const { out } = await um<{ out: { total_base: number } }>(
          c,
          `SELECT public._relatorio_executar_core($1, $2::jsonb) AS out`,
          [
            T,
            JSON.stringify({
              v: 1,
              eixos: ["origem"],
              medidas: ["n_produtos"],
              filtros: { colecoes: [colNome], incluir_reprovados: true },
              periodo: { base, de, ate },
              grafico: { tipo: "tabela" },
              opcoes: {},
            }),
          ],
        );
        return out.total_base;
      };

      // Maio/2092 pela planejada = só Exp2 (10/05/2092); pela real = só Exp1 (15/05/2092)
      expect(await rodar("data_lancamento", "2092-05-01", "2092-05-31")).toBe(1);
      expect(await rodar("data_lancamento_real", "2092-05-01", "2092-05-31")).toBe(1);
      // Abril/2092 pela planejada = Exp1 (05/04/2092); pela real = 0
      expect(await rodar("data_lancamento", "2092-04-01", "2092-04-30")).toBe(1);
      expect(await rodar("data_lancamento_real", "2092-04-01", "2092-04-30")).toBe(0);
    });
  });

  it("ACLs + ciclo completo idempotência → guarda LIFO → volta LIFO → down_drop (recusa com dado sem SET / passa com SET) → re-ida", async () => {
    await withTx(async (c) => {
      if (!(await temItem4(c))) return;

      // ACLs das 6 funções
      for (const [sig, authOk] of [
        ["public.lancar_modelo(uuid,date,boolean)", true],
        ["public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)", true],
        ["public._avaliar_condicoes_kanban_core(uuid,uuid[])", false],
        ["public._corvo_mapa_permissao()", false],
        ["public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)", false],
        ["public._relatorio_executar_core(uuid,jsonb)", false],
      ] as const) {
        const acl = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
          [sig],
        );
        expect(acl, sig).toEqual({ anon: false, auth: authOk, svc: true });
      }

      // Se Deploy D (910000/930000) já está aplicado por cima de 840000/850000, as guardas LIFO de 840000_down e 850000_down
      // DEVEM recusar enquanto Deploy D estiver vivo (não dá para rodar o ciclo de volta de 84/85 sem voltar 91/93 antes).
      const ponta84_85 = await um<{ ok: boolean }>(
        c,
        `SELECT md5(pg_get_functiondef('public._avaliar_condicoes_kanban_core(uuid,uuid[])'::regprocedure)) = '0d9a1655f67375ef3a87f3577cf0eb9c'
            AND md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'::regprocedure)) = 'eece1ea5b84634b667fde1db46251379' AS ok`,
      );
      if (!ponta84_85.ok) {
        for (const [arq, marcador] of [[DOWN_85, "dlr_exp850_down"], [DOWN_84, "dlr840_down"]] as const) {
          await c.query("SAVEPOINT dlr_pos_d");
          let recusou = false;
          try {
            await aplicarArquivo(c, arq);
          } catch (e: any) {
            recusou = String(e.message).includes(marcador);
            await c.query("ROLLBACK TO SAVEPOINT dlr_pos_d");
          }
          await c.query("RELEASE SAVEPOINT dlr_pos_d");
          expect(recusou, arq).toBe(true);
        }
        return;
      }

      // Idempotência da ida (840000 -> 850000)
      await aplicarArquivo(c, MIG_84);
      await aplicarArquivo(c, MIG_85);

      // Guarda LIFO: 840000_down DEVE recusar enquanto 850000 estiver viva
      await c.query("SAVEPOINT lifo_guard");
      let recusouLifo = false;
      try {
        await aplicarArquivo(c, DOWN_84);
      } catch (e: any) {
        recusouLifo = String(e.message).includes("dlr840_down");
        await c.query("ROLLBACK TO SAVEPOINT lifo_guard");
      }
      await c.query("RELEASE SAVEPOINT lifo_guard");
      expect(recusouLifo).toBe(true);

      // Grava um modelo com data_lancamento_real para testar a trava de proteção de dados do _down_drop
      await c.query(
        `INSERT INTO public.modelos (tenant_id, nome, data_lancamento_real) VALUES ($1, 'ZZ-DLR DropGuard', '2027-06-01')`,
        [T],
      );

      // Volta LIFO: 850000_down -> 840000_down (e idempotência)
      await aplicarArquivo(c, DOWN_85);
      await aplicarArquivo(c, DOWN_84);
      await aplicarArquivo(c, DOWN_85);
      await aplicarArquivo(c, DOWN_84);

      // _down_drop SEM SET de confirmação recusa por haver dado gravado
      await c.query("SAVEPOINT drop_guard");
      let recusouDrop = false;
      try {
        await aplicarArquivo(c, DROP_84);
      } catch (e: any) {
        recusouDrop = String(e.message).includes("confirmo_apagar_data_lancamento_real");
        await c.query("ROLLBACK TO SAVEPOINT drop_guard");
      }
      await c.query("RELEASE SAVEPOINT drop_guard");
      expect(recusouDrop).toBe(true);

      // _down_drop COM SET passa e remove coluna e gatilho (e é idempotente)
      await c.query(`SELECT set_config('app.confirmo_apagar_data_lancamento_real', 'sim', true)`);
      await aplicarArquivo(c, DROP_84);
      await aplicarArquivo(c, DROP_84);

      const sobrou = await um<{ ok: boolean }>(
        c,
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_lancamento_real'
         ) AS ok`,
      );
      expect(sobrou.ok).toBe(false);

      // Re-ida completa: 840000 -> 850000
      await aplicarArquivo(c, MIG_84);
      await aplicarArquivo(c, MIG_85);
      expect(await temItem4(c)).toBe(true);
    });
  });
});
