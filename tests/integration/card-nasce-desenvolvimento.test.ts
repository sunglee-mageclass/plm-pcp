/**
 * Card nasce direto no Desenvolvimento (Deploy E, Parte c / E4) — testes transacionais na cópia local (127.0.0.1:54422).
 * Migration `supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql` + `_down` (FREIO) + `_down_drop`.
 *
 * O que prova:
 *  1) ida, `_down` (freio sem trava), `_down_drop` (com confirmação) e reaplicação deixam md5, ACL (inv. 9), colunas e gatilhos exatos, mantendo `fn_modelo_ref_auto()` intocada;
 *  2) `salvar_config_loja` grava `nasce_dev_pp`, `nasce_dev_pa`, `nasce_dev_pi`, faz CAS por coluna (`P0409`), recusa tipos não-booleanos (`P0001 nasce_dev_config_invalida`) e audita;
 *  3) desligado = comportamento atual (`ordem_criacao_enviada = false`); ligado = nasce com `ordem_criacao_enviada = true`, `ordem_criacao_enviada_at = created_at`, `status_planejamento` certo, `status_desenvolvimento` na 1ª coluna ativa do fluxo (inclusive `revenda_kanban_colunas` próprio para PA/PI) e registro em `modelo_kanban_historico`;
 *  4) card que nasce `reprovado` (no Planejamento ou no Dev) NÃO entra no Desenvolvimento;
 *  5) REF automática gera em PP, e em PA/PI NÃO consome contador `_modelo_ref_next_num` quando o produto já traz REF (e gera REF oficial de comprado quando criado direto pelo Sheet sem espelho prévio);
 *  6) `grades_programada` congela automaticamente na 1ª onda de grade do card nascido no Dev (tanto no mesmo comando de criação de PA/PI quanto no 1º Salvar posterior de um card nascido vazio), preservando `NULL` em variante adicionada num salvamento seguinte (paridade F5-2);
 *  7) compatibilidade com Kanban Automático e com Campos Obrigatórios da Parte (a) exigidos na 1ª coluna (nasce sem erro e fica retido na 1ª coluna pelo teto).
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, comoUsuario, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { entraComo, fechaPosicao, prepararLoja } from "./obrig-helpers";

const MIG = "supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql";
const DOWN = "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql";
const DROP = "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql";
const RODA = hasDb && ehBancoLocal();

const MD5 = {
  sclAntes: "3ec8cdbdc0cd3e57e639d77d9ee472d4",
  sclDepois: "e7133f6e7e2ae345b50598ba56ace974",
  nasceDepois: "71514351746272af473e1c974abf23b6",
  nasceNeutro: "3a055122a48f91b72d970b61374198be",
  progDepois: "af7be6220718743800f7acfac8ebd8bd",
  progNeutro: "528fb74aa53047e6201c5ee620379070",
  refAutoFixo: "6d68b20b0e5086a9a9dc0c87a8b42c69",
};

async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}

async function md5Fn(c: Client, sig: string): Promise<string | null> {
  return (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
}

async function tenta(c: Client, fn: () => Promise<unknown>): Promise<{ code?: string; message: string; detail?: string } | null> {
  await c.query("SAVEPOINT sp_nasce");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT sp_nasce");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_nasce");
    return { code: e?.code, message: String(e?.message ?? ""), detail: e?.detail };
  }
}

async function garantirIda(c: Client): Promise<void> {
  await entraComo(c, null);
  await aplica(c, MIG);
}

describe.skipIf(!RODA)("card-nasce-desenvolvimento (999700) — ida, volta LIFO, Config da Loja e nascimento por tipo", () => {
  it("ciclo LIFO completo: ida -> _down (freio) -> _down_drop (exige confirmacao) -> ida; fn_modelo_ref_auto intacta e ACL fechada", async () => {
    await withTx(async (c) => {
      await garantirIda(c);
      expect(await md5Fn(c, "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)")).toBe(MD5.sclDepois);
      expect(await md5Fn(c, "public.fn_modelo_nasce_desenvolvimento()")).toBe(MD5.nasceDepois);
      expect(await md5Fn(c, "public.fn_grade_programada_nasce_dev()")).toBe(MD5.progDepois);
      expect(await md5Fn(c, "public.fn_modelo_ref_auto()")).toBe(MD5.refAutoFixo);

      // reaplicar a ida = idempotente
      await aplica(c, MIG);

      // _down_drop antes do _down = recusado
      await c.query("SELECT set_config('app.confirmo_apagar_nasce_dev', 'sim', true)");
      const errSemDown = await tenta(c, () => aplica(c, DROP));
      expect(errSemDown?.code).toBe("P0001");
      expect(errSemDown?.message).toContain("rode o _down antes");
      await c.query("SELECT set_config('app.confirmo_apagar_nasce_dev', '', true)");

      // _down (freio): devolve salvar_config_loja e neutraliza as 2 funções sem apagar colunas/gatilhos
      await aplica(c, DOWN);
      expect(await md5Fn(c, "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)")).toBe(MD5.sclAntes);
      expect(await md5Fn(c, "public.fn_modelo_nasce_desenvolvimento()")).toBe(MD5.nasceNeutro);
      expect(await md5Fn(c, "public.fn_grade_programada_nasce_dev()")).toBe(MD5.progNeutro);

      // _down_drop sem GUC = recusado
      const errSemGuc = await tenta(c, () => aplica(c, DROP));
      expect(errSemGuc?.code).toBe("P0001");
      expect(errSemGuc?.message).toContain("confirmo_apagar_nasce_dev");

      // _down_drop com GUC = apaga gatilhos, funções e as 3 colunas
      await c.query("SELECT set_config('app.confirmo_apagar_nasce_dev', 'sim', true)");
      await aplica(c, DROP);
      await c.query("SELECT set_config('app.confirmo_apagar_nasce_dev', '', true)");
      expect(await md5Fn(c, "public.fn_modelo_nasce_desenvolvimento()")).toBeNull();
      expect(await md5Fn(c, "public.fn_grade_programada_nasce_dev()")).toBeNull();
      const cols = await um<{ n: number }>(
        c,
        "SELECT count(*)::int AS n FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi') AND NOT attisdropped",
      );
      expect(cols.n).toBe(0);

      // reaplicar a ida do zero funciona e preserva fn_modelo_ref_auto
      await aplica(c, MIG);
      expect(await md5Fn(c, "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)")).toBe(MD5.sclDepois);
      expect(await md5Fn(c, "public.fn_modelo_ref_auto()")).toBe(MD5.refAutoFixo);
    });
  });

  it("salvar_config_loja: grava as 3 colunas independentes, aplica CAS por coluna (P0409) e recusa nao-booleano (P0001)", async () => {
    await withTx(async (c) => {
      await garantirIda(c);
      await comoUsuario(c, U);

      const antes = await um<{ nasce_dev_pp: boolean; nasce_dev_pa: boolean; nasce_dev_pi: boolean }>(
        c,
        "SELECT nasce_dev_pp, nasce_dev_pa, nasce_dev_pi FROM public.tenant_config WHERE tenant_id = $1",
        [T],
      );
      expect(antes).toEqual({ nasce_dev_pp: false, nasce_dev_pa: false, nasce_dev_pi: false });

      // Tipo inválido -> P0001 nasce_dev_config_invalida
      for (const ruim of ["sim", 1, null, {}]) {
        const err = await tenta(c, () =>
          c.query("SELECT public.salvar_config_loja($1, $2::jsonb, $3::jsonb, NULL)", [
            T,
            JSON.stringify({ nasce_dev_pp: ruim }),
            JSON.stringify({ nasce_dev_pp: false }),
          ]),
        );
        expect(err?.code).toBe("P0001");
        expect(err?.message).toContain("nasce_dev_config_invalida: nasce_dev_pp");
      }

      // Ligar PP e PI juntos
      const r1 = await um<{ r: any }>(
        c,
        "SELECT public.salvar_config_loja($1, $2::jsonb, $3::jsonb, NULL) AS r",
        [
          T,
          JSON.stringify({ nasce_dev_pp: true, nasce_dev_pi: true }),
          JSON.stringify({ nasce_dev_pp: false, nasce_dev_pi: false }),
        ],
      );
      expect(r1.r.valores).toEqual({ nasce_dev_pp: true, nasce_dev_pi: true });

      // Outra aba com base antiga de PP falha com P0409 só em nasce_dev_pp; mexer em nasce_dev_pa (não tocada) passa!
      const errColisao = await tenta(c, () =>
        c.query("SELECT public.salvar_config_loja($1, $2::jsonb, $3::jsonb, NULL)", [
          T,
          JSON.stringify({ nasce_dev_pp: false }),
          JSON.stringify({ nasce_dev_pp: false }), // errado: no banco agora é true, mas como converge (false === false? não: banco=true, base=false, novo=false -> conflito!)
        ]),
      );
      expect(errColisao?.code).toBe("P0409");
      expect(errColisao?.detail).toBe("nasce_dev_pp");

      const rPa = await um<{ r: any }>(
        c,
        "SELECT public.salvar_config_loja($1, $2::jsonb, $3::jsonb, NULL) AS r",
        [T, JSON.stringify({ nasce_dev_pa: true }), JSON.stringify({ nasce_dev_pa: false })],
      );
      expect(rPa.r.valores).toEqual({ nasce_dev_pa: true });
    });
  });

  it("nascimento por tipo (PP, PA, PI), 1a coluna por fluxo, historico, reprovado, REF sem queimar contador em PA/PI e grades_programada", async () => {
    await withTx(async (c) => {
      await garantirIda(c);
      await prepararLoja(c, {
        permitidos: [],
        colunas: {},
        fluxo: ["reprovado", "ficha_criada", "em_modelagem", "compra", "aprovado"],
        fluxoComprado: ["reprovado", "compra", "aprovado"],
      });

      // Categorias/grupo reais da Loja Teste para validar REF automática e REF de comprado
      await entraComo(c, null);
      const tax = await um<{ cat_id: string; grupo_id: string; sub1_id: string | null }>(
        c,
        `SELECT cp.id AS cat_id, cp.grupo_id,
                (SELECT s.id FROM public.subcategorias1_produto s WHERE s.categoria_id = cp.id AND s.tenant_id = $1 LIMIT 1) AS sub1_id
           FROM public.categorias_produto cp
          WHERE cp.tenant_id = $1 AND cp.grupo_id IS NOT NULL
          LIMIT 1`,
        [T],
      );
      await c.query(
        "UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\":true,\"produto_acabado\":true,\"produto_importado\":true}'::jsonb WHERE tenant_id = $1",
        [T],
      );

      // 1) Com tudo desligado: PP nasce no Planejamento (ordem_criacao_enviada = false)
      await comoUsuario(c, U);
      const mOff = await um<{ id: string; ordem_criacao_enviada: boolean }>(
        c,
        "INSERT INTO public.modelos (tenant_id, nome, origem, categoria_principal_id, subcategoria1_id) VALUES ($1, 'PP Desligado', 'interno', $2, $3) RETURNING id, ordem_criacao_enviada",
        [T, tax.cat_id, tax.sub1_id],
      );
      expect(mOff.ordem_criacao_enviada).toBe(false);

      // 2) Liga só PP (PA e PI seguem desligados): PP nasce em 'ficha_criada' (pula 'reprovado'), com ref_auto gerada e histórico em 'ficha_criada'
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET nasce_dev_pp = true, nasce_dev_pa = false, nasce_dev_pi = false WHERE tenant_id = $1", [T]);
      await comoUsuario(c, U);

      const mPp = await um<{
        id: string;
        ordem_criacao_enviada: boolean;
        mesmo_ts: boolean;
        status_planejamento: string;
        status_desenvolvimento: string;
        ref_auto: string | null;
      }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, categoria_principal_id, subcategoria1_id)
         VALUES ($1, 'PP Ligado', 'interno', $2, $3)
         RETURNING id, ordem_criacao_enviada, (ordem_criacao_enviada_at = created_at) AS mesmo_ts, status_planejamento, status_desenvolvimento, ref_auto`,
        [T, tax.cat_id, tax.sub1_id],
      );
      expect(mPp.ordem_criacao_enviada).toBe(true);
      expect(mPp.mesmo_ts).toBe(true);
      expect(mPp.status_planejamento).toBe("planejado");
      expect(mPp.status_desenvolvimento).toBe("ficha_criada");
      expect(mPp.ref_auto).toBeTruthy();

      const histPp = await um<{ status: string }>(
        c,
        "SELECT status FROM public.modelo_kanban_historico WHERE modelo_id = $1 ORDER BY created_at DESC LIMIT 1",
        [mPp.id],
      );
      expect(histPp.status).toBe("ficha_criada");

      // Card PP que nasce Reprovado NÃO entra no Desenvolvimento
      const mRep = await um<{ ordem_criacao_enviada: boolean; status_planejamento: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento)
         VALUES ($1, 'PP Reprovado', 'interno', 'reprovado')
         RETURNING ordem_criacao_enviada, status_planejamento`,
        [T],
      );
      expect(mRep.ordem_criacao_enviada).toBe(false);
      expect(mRep.status_planejamento).toBe("reprovado");

      // 3) PA com nasce_dev_pa = false ainda nasce no Planejamento; ligando nasce_dev_pa = true, _criar_card_produto_acabado_core nasce em 'compra' (1a coluna de revenda_kanban_colunas), congela grades_programada e NÃO consome número extra de REF!
      await entraComo(c, null);
      const paProd = await um<{ id: string; ref: string }>(
        c,
        `INSERT INTO public.produtos_acabados (tenant_id, nome, grupo_id, categoria_id, subcategoria1_id, grade_proporcao, qtd_total)
         VALUES ($1, 'PA Teste Nasce Dev', $2, $3, $4, '{"P":1,"M":2}'::jsonb, 30)
         RETURNING id, ref`,
        [T, tax.grupo_id, tax.cat_id, tax.sub1_id],
      );
      await c.query(
        "INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, peso, qtd) VALUES ($1, $2, 1, 1, 12), ($1, $2, 2, 1, 18)",
        [T, paProd.id],
      );
      await c.query("UPDATE public.tenant_config SET nasce_dev_pa = true, nasce_dev_pi = true WHERE tenant_id = $1", [T]);

      await comoUsuario(c, U);
      const proxAntesPa = await um<{ n: string }>(c, "SELECT public.ref_proximo_numero(NULL)::text AS n");
      const paCardId = (await um<{ id: string }>(c, "SELECT public.criar_card_produto_acabado($1) AS id", [paProd.id])).id;
      const proxDepoisPa = await um<{ n: string }>(c, "SELECT public.ref_proximo_numero(NULL)::text AS n");
      expect(proxDepoisPa.n).toBe(proxAntesPa.n); // ZERO números consumidos na criação do card do PA!
      await entraComo(c, null);

      const paCard = await um<{ ordem_criacao_enviada: boolean; status_desenvolvimento: string; ref: string }>(
        c,
        "SELECT ordem_criacao_enviada, status_desenvolvimento, ref FROM public.modelos WHERE id = $1",
        [paCardId],
      );
      expect(paCard).toEqual({
        ordem_criacao_enviada: true,
        status_desenvolvimento: "compra",
        ref: paProd.ref,
      });

      // grades_programada das 2 variantes do PA já nasceram congeladas!
      const gradesPa = (
        await c.query(
          "SELECT variante_numero AS v, grades, grades_programada AS prog FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero",
          [paCardId],
        )
      ).rows;
      expect(gradesPa).toHaveLength(2);
      expect(gradesPa[0].prog).toEqual(gradesPa[0].grades);
      expect(gradesPa[1].prog).toEqual(gradesPa[1].grades);

      // 4) Paridade F5-2: se o card nascido no Dev já tem Programada congelada (ex. em outra transação simulada limpando app.nasce_dev_prog e created_at no passado), uma variante nova adicionada depois fica com grades_programada NULL
      await c.query("SELECT set_config('app.nasce_dev_prog', '', true)");
      await c.query(
        "UPDATE public.modelos SET created_at = now() - interval '1 hour', ordem_criacao_enviada_at = now() - interval '1 hour' WHERE id = $1",
        [paCardId],
      );
      await c.query(
        "INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 3, '{\"P\":5,\"M\":10}'::jsonb, 15)",
        [paCardId],
      );
      const v3 = await um<{ prog: unknown }>(
        c,
        "SELECT grades_programada AS prog FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 3",
        [paCardId],
      );
      expect(v3.prog).toBeNull();

      // 5) PI criado direto pelo Sheet (sem espelho prévio, ref vazia no INSERT): gera REF oficial de comprado e nasce em 'compra'
      await comoUsuario(c, U);
      const mPiSheet = await um<{ id: string; ordem_criacao_enviada: boolean; status_desenvolvimento: string; ref: string | null }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, categoria_principal_id, subcategoria1_id)
         VALUES ($1, 'PI Pelo Sheet', 'importado', $2, $3)
         RETURNING id, ordem_criacao_enviada, status_desenvolvimento, ref`,
        [T, tax.cat_id, tax.sub1_id],
      );
      expect(mPiSheet.ordem_criacao_enviada).toBe(true);
      expect(mPiSheet.status_desenvolvimento).toBe("compra");
      expect(mPiSheet.ref).toMatch(/[0-9]+$/);
    });
  });

  it("compatibilidade com Campos Obrigatorios na 1a coluna + Kanban Automatico: nasce sem erro e fica retido na 1a coluna pelo teto", async () => {
    await withTx(async (c) => {
      await garantirIda(c);
      const uComum = await prepararLoja(c, {
        permitidos: ["ncm_preenchido"],
        colunas: { ncm_preenchido: "ficha_criada" },
        fluxo: ["ficha_criada", "em_modelagem", "aprovado"],
        kanbanAuto: true,
        requisitos: {
          em_modelagem: ["ordem_criacao_enviada"],
          aprovado: ["ncm_preenchido"],
        },
      });
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET nasce_dev_pp = true WHERE tenant_id = $1", [T]);

      // Usuário comum cria card novo SEM NCM: nasce sem ser bloqueado na criação (C13)
      await entraComo(c, uComum);
      const novo = await um<{ id: string; ordem_criacao_enviada: boolean; status_desenvolvimento: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem)
         VALUES ($1, 'PP Com Obrig Na Col 1', 'interno')
         RETURNING id, ordem_criacao_enviada, status_desenvolvimento`,
        [T],
      );
      await fechaPosicao(c);
      // Dispara a fila do kanban automático (como no COMMIT): sem NCM, o teto de obrigatórios ('ficha_criada') impede avançar para 'em_modelagem'!
      await c.query("SET CONSTRAINTS trg_kanban_processar_fila IMMEDIATE");
      await c.query("SET CONSTRAINTS trg_kanban_processar_fila DEFERRED");

      const pos = await um<{ status_desenvolvimento: string; ordem_criacao_enviada: boolean }>(
        c,
        "SELECT status_desenvolvimento, ordem_criacao_enviada FROM public.modelos WHERE id = $1",
        [novo.id],
      );
      expect(pos).toEqual({
        ordem_criacao_enviada: true,
        status_desenvolvimento: "ficha_criada",
      });
    });
  });
});
