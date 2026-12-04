// Fechamento de custo/preco — Task 11.2 (SENSIVEL): trava ESTRUTURAL da composicao, CATALOGO (migration 20261221140000: so FUNCOES; os
// gatilhos sao da Task 11.3, arquivo 141000). Decisao do dono: modelo A (criterio = auth.uid(), que atravessa RPC DEFINER).
//
// Escopo desta task (11.2) — o que este arquivo prova SEM gatilho vivo:
//  (a) as 2 funcoes de gatilho novas existem, sao DEFINER, search_path=public, sem EXECUTE para PUBLIC/anon/authenticated; a migration
//      NAO cria gatilho (so catalogo);
//  (b) fn_seg_fechamento_direto (gatilho JA vivo em modelos desde a Task 3) ganhou o ramo custos_adicionais/origem (C2b);
//  (c) _custo_enfileirar nao enfileira card de custo fechado (incondicional) — inclusive o "reverter corte";
//  (d) _plan_tecido_fazer_pedido_core pula card de custo fechado em silencio (nao aborta o pedido);
//  (e) ciclo ida -> _down -> ida (md5 antes -> depois -> antes -> depois) + guarda de entrada do _down;
//  (f) mapa de escritores das 7 tabelas CONGELADO (varredura de pg_proc.prosrc);
//  (g) COMPORTAMENTO das 2 funcoes de gatilho novas, provado com gatilhos PROVISORIOS criados DENTRO da txn do teste (nome
//      trg_aab_t112_tmp, revertidos no ROLLBACK; so na copia local). Isto NAO e a 11.3: o CREATE TRIGGER definitivo (e o teste dos
//      gatilhos reais, da trava de lock e da ordem alfabetica) fica na Task 11.3.
//
// ==== PENDENTE PARA A 11.3 (precisam do gatilho REAL `trg_aab_custo_fechado` vivo; reaproveitar este arquivo) ====
//  - C2: INSERT/UPDATE/DELETE direto em modelo_etiquetas por authenticated com os gatilhos reais (aqui so com gatilho provisorio).
//  - C3: aplicar_plan_tecido_grade, plan_tecido_aplicar_ao_modelo(slot,'[]',true), plan_tecido_reescrever_vinculo_oc,
//        aplicar_produto_ao_modelo, aprovar_servico_mo -> custo_fechado pelas RPCs reais com os gatilhos reais.
//  - Ensaio de lock do CREATE TRIGGER (pg_locks), idempotencia do 141000 e ordem alfabetica dos gatilhos.
// ===============================================================================================================
// Roda so na copia local (DDL na txn). NUNCA \i dentro de BEGIN...ROLLBACK: aplicarArquivo tira o BEGIN/COMMIT do arquivo.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261221140000_fechamento_trava_composicao.sql";
const DOWN = "supabase/rollback/20261221140000_fechamento_trava_composicao_down.sql";

const SEG = "public.fn_seg_fechamento_direto()";
const ENF = "public._custo_enfileirar(uuid[],boolean)";
const FP = "public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])";
const C1 = "public.fn_custo_fechado_composicao()";
const C2 = "public.fn_custo_fechado_composicao_tecido()";

// md5 do vivo ANTES da 140000 (= pos Task 3 / 11.1) e DEPOIS dela (pg_get_functiondef).
const ANTES: Record<string, string> = {
  [SEG]: "8e102958ebfb5969585b94e044c04d8b",
  [ENF]: "fea7a6e0fec2690c2c48e9fe06f1bab9",
  [FP]: "be2e6be41a6e1cdf064d4b99d5e1531a",
};
const DEPOIS: Record<string, string> = {
  [SEG]: "b57226b3dea6a5d223b9a21e6dac0842",
  [ENF]: "6fc98e0bcbc3d6d5792d36bf60afd0c6",
  [FP]: "273ac83855fb291247738e4db20e1bfe",
};
const NOVAS: Record<string, string> = {
  [C1]: "5d80697bda225148b814d4953810801d",
  [C2]: "0379f54bd24950a619aefa83dfcb4208",
};
// corpo NEUTRO que o _down deixa nas 2 funcoes novas
const NEUTRAS: Record<string, string> = {
  [C1]: "e4a21455a13c88c1fda255440a377f8f",
  [C2]: "ddc7badef4ef3df924eae0152227a683",
};

// Mapa de escritores das 7 tabelas de composicao (plano secao 1): 29 funcoes de public cujo prosrc faz DML nelas.
// Surgiu funcao nova com DML nessas tabelas = classificar (USUARIO sob modelo A, SISTEMA com GUC/sem JWT, NOVO CARD) e acrescentar aqui.
const ESCRITORES_CONGELADOS = [
  "_aplicar_plan_tecido_grade_core(uuid,jsonb)",
  "_aplicar_produto_ao_modelo_core(uuid)",
  "_aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)",
  "_aprovar_servico_mo_core(uuid,uuid,boolean,text)",
  "_criar_card_produto_acabado_core(uuid)",
  "_criar_card_produto_importado_core(uuid)",
  "_custo_recalcular_modelos(uuid,uuid[])",
  "_grade_programada_backfill_rodar()",
  "_insumos_padrao_aplicar(uuid)",
  "_plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)",
  "_plan_tecido_gravar_bom_core(uuid,jsonb)",
  "_plan_tecido_reescrever_vinculo_oc_core(uuid,uuid,uuid[])",
  "_plan_tecido_vincular_oc_nova_core(uuid,uuid,uuid)",
  "_poda_variantes_cad(uuid,uuid)",
  "_replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)",
  "_replicar_produtos_acabados_core(uuid,uuid,uuid,uuid[])",
  "_replicar_produtos_importados_core(uuid,uuid,uuid,uuid[])",
  "_salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)",
  "_salvar_etiquetas_modelo_core(uuid,jsonb)",
  "_salvar_grade_programada_core(uuid,jsonb)",
  "_salvar_grade_revenda_core(uuid,jsonb,integer)",
  "_salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)",
  "_salvar_modelo_servico_mo_core(uuid,jsonb)",
  "_salvar_produto_acabado_core(uuid,jsonb,jsonb)",
  "_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)",
  "_wipe_tenant_core(uuid,boolean)",
  "fn_modelo_grade_programada()",
  "importar_modelo_linha(jsonb,jsonb,uuid,boolean)",
  "salvar_insumos_iniciais(uuid,jsonb)",
];

// usuario comum da Loja Teste (Planejamento + Desenvolvimento + aprovacao de MO + chaves de fechamento)
const U = "0c0c0c0c-0000-4000-8000-0000000f0112";

async function semeiaUsuario(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Fechador 11.2','user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U, T, `${U}@teste`],
    );
    for (const p of [
      "criacao_planejamento",
      "criacao_desenvolvimento",
      "producao_servico_aprovacao",
      "criacao_planejamento:custos",
      "criacao_planejamento:fechar_custo",
    ])
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true, pode_editar=true`,
        [U, T, p],
      );
  });
}

async function md5De(c: Client, fn: string): Promise<string> {
  return (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
}

/** Garante a 140000 APLICADA (a copia pode ja ter, persistida; senao aplica DENTRO da txn). */
async function aplica(c: Client): Promise<void> {
  if ((await md5De(c, SEG)) !== DEPOIS[SEG]) await aplicarArquivo(c, MIG);
  await semeiaUsuario(c);
}

/** Garante o estado de ANTES da 140000 (se a copia ja a tem, roda o _down dentro da txn). */
async function estadoAntes(c: Client): Promise<void> {
  if ((await md5De(c, SEG)) !== ANTES[SEG]) await aplicarArquivo(c, DOWN);
}

/** Cria na txn a funcao DEFINER que executa SQL com o JWT do usuario (= RPC DEFINER de usuario: auth.uid() presente, current_user=postgres). */
async function criaExecDefiner(c: Client): Promise<void> {
  await c.query(`CREATE OR REPLACE FUNCTION public._t112_exec(_sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
    AS $f$ BEGIN EXECUTE _sql; END; $f$`);
  await c.query(`GRANT EXECUTE ON FUNCTION public._t112_exec(text) TO authenticated`);
}

/** Gatilhos PROVISORIOS (so na txn do teste) com as 2 funcoes novas, nas 7 tabelas — mesmo desenho que a 11.3 vai criar de verdade. */
async function gatilhosProvisorios(c: Client): Promise<void> {
  const ev = "BEFORE INSERT OR UPDATE OR DELETE";
  for (const t of ["modelo_tecidos", "modelo_tecido_oc_links", "modelo_aviamentos", "modelo_etiquetas", "modelo_servico_mo"])
    await c.query(`CREATE TRIGGER trg_aab_t112_tmp ${ev} ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao()`);
  await c.query(`CREATE TRIGGER trg_aab_t112_tmp ${ev} ON public.modelo_grades FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao('grades_programada')`);
  await c.query(`CREATE TRIGGER trg_aab_t112_tmp ${ev} ON public.modelo_tecido_variantes FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao_tecido()`);
}

async function cardNovo(c: Client, nome = "T112 card"): Promise<string> {
  return semJwt(c, async () => {
    const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,$2,'interno') RETURNING id`, [T, nome])).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [id]);
    return id;
  });
}

async function fechaCusto(c: Client, id: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [id]);
  });
}

type Sem = { tecido: string; variante: string; aviamento: string; etiqueta: string; grade: string; mo: string; link?: string };

/** Semeia 1 linha em cada tabela de composicao (como postgres, sem JWT). `link` so se houver artigo/variante na loja. */
async function semeia(c: Client, modelo: string): Promise<Sem> {
  return semJwt(c, async () => {
    const tecido = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo, consumo, loss_percent, custo_previsto) VALUES ($1,1,'tecido',1,0,999) RETURNING id`, [modelo])).id;
    const variante = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, ordem, multiplicador) VALUES ($1,1,1) RETURNING id`, [tecido])).id;
    const aviamento = (await um<{ id: string }>(c, `INSERT INTO public.modelo_aviamentos (modelo_id, numero, consumo, loss_percent) VALUES ($1,1,1,0) RETURNING id`, [modelo])).id;
    const etiqueta = (await um<{ id: string }>(c, `INSERT INTO public.modelo_etiquetas (modelo_id, tenant_id, numero, consumo, loss_percent) VALUES ($1,$2,1,1,0) RETURNING id`, [modelo, T])).id;
    const grade = (await um<{ id: string }>(c, `INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1,1,'{"M":5}'::jsonb,5) RETURNING id`, [modelo])).id;
    const mo = (await um<{ id: string }>(c, `INSERT INTO public.modelo_servico_mo (modelo_id, tenant_id, valor) VALUES ($1,$2,10) RETURNING id`, [modelo, T])).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    return { tecido, variante, aviamento, etiqueta, grade, mo };
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o PAPEL authenticated com o JWT do usuario `user` (ou sem JWT se null) e DESFAZ o efeito (savepoint). */
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = [], gucSistema = false): Promise<Res> {
  await c.query("SAVEPOINT t112_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    if (gucSistema) await c.query("SELECT set_config('app.custo_sistema','on',true)");
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT t112_chama");
    await c.query("RELEASE SAVEPOINT t112_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT t112_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT t112_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("SELECT set_config('app.custo_sistema','',true)");
  }
}
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}
const CF = ["42501", "custo_fechado"];
const via = (sql: string): [string, unknown[]] => [`SELECT public._t112_exec($1)`, [sql]];

async function filaCount(c: Client, ids: string[]): Promise<number> {
  return (await um<{ n: number }>(c, `SELECT count(*)::int n FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [ids])).n;
}

describe.skipIf(!RODA)("fechamento 11.2 — (a) catalogo: funcoes de gatilho novas, sem gatilho na migration", () => {
  it("as 2 funcoes de gatilho existem, sao DEFINER (search_path=public) e nao tem EXECUTE para PUBLIC/anon/authenticated", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const f of [C1, C2]) {
        const r = await um<{ secdef: boolean; ret: string; cfg: string[] | null; auth: boolean; anon: boolean; pub: boolean }>(
          c,
          `SELECT p.prosecdef secdef, pg_get_function_result(p.oid) ret, p.proconfig cfg,
                  has_function_privilege('authenticated', p.oid, 'EXECUTE') auth,
                  has_function_privilege('anon', p.oid, 'EXECUTE') anon,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type='EXECUTE') pub
             FROM pg_proc p WHERE p.oid = $1::regprocedure`,
          [f],
        );
        expect(r.secdef, f).toBe(true);
        expect(r.ret, f).toBe("trigger");
        expect(r.cfg, f).toContain("search_path=public");
        expect([r.auth, r.anon, r.pub], f).toEqual([false, false, false]);
        expect(await md5De(c, f), f).toBe(NOVAS[f]);
      }
    });
  });

  it("a migration e SO catalogo: nenhum CREATE/DROP TRIGGER, exatamente 1 BEGIN e 1 COMMIT, RAISE so ASCII", () => {
    const sql = readFileSync(ROOT + MIG, "utf8");
    const semComentarios = sql.replace(/--[^\n]*/g, "");
    expect(semComentarios).not.toMatch(/\bCREATE\s+(CONSTRAINT\s+)?TRIGGER\b/i);
    expect(semComentarios).not.toMatch(/\bDROP\s+TRIGGER\b/i);
    expect((sql.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((sql.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    for (const l of sql.split("\n").filter((x) => /RAISE/.test(x))) expect(l, l).toMatch(/^[\x20-\x7e]*$/);
    const down = readFileSync(ROOT + DOWN, "utf8");
    expect(down.replace(/--[^\n]*/g, "")).not.toMatch(/\bDROP\s+(TRIGGER|FUNCTION)\b/i);
    for (const l of down.split("\n").filter((x) => /RAISE/.test(x))) expect(l, l).toMatch(/^[\x20-\x7e]*$/);
  });

  it("md5 reencadeado: as 3 funcoes alteradas mudaram (!= antes) e batem com o pino de depois", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      for (const f of Object.keys(ANTES)) expect(await md5De(c, f), `antes ${f}`).toBe(ANTES[f]);
      await aplicarArquivo(c, MIG);
      for (const f of Object.keys(ANTES)) {
        const m = await md5De(c, f);
        expect(m, f).not.toBe(ANTES[f]);
        expect(m, f).toBe(DEPOIS[f]);
      }
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.2 — (b) fn_seg_fechamento_direto: custos_adicionais/origem de card com custo fechado", () => {
  it("authenticated: UPDATE de custos_adicionais ou origem em card FECHADO = 42501 custo_fechado (ASCII); nome passa; card ABERTO passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      await fechaCusto(c, fechado);
      const aberto = await cardNovo(c);
      for (const [col, val] of [["custos_adicionais", `'[{"nome":"x","valor":1}]'::jsonb`], ["origem", `'revenda'`]] as const) {
        const e = erro(await chama(c, U, `UPDATE public.modelos SET ${col}=${val} WHERE id=$1`, [fechado]));
        expect([e.code, e.msg], col).toEqual(CF);
        expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
        sucesso(await chama(c, U, `UPDATE public.modelos SET ${col}=${val} WHERE id=$1`, [aberto]));
      }
      sucesso(await chama(c, U, `UPDATE public.modelos SET nome='so o nome' WHERE id=$1`, [fechado]));
    });
  });

  it("atravessa DEFINER (auth.uid, nao current_user): RPC de usuario que mexe em custos_adicionais de card fechado = custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      await fechaCusto(c, fechado);
      const [q, p] = via(`UPDATE public.modelos SET custos_adicionais='[{"nome":"y","valor":2}]'::jsonb WHERE id='${fechado}'`);
      const e = erro(await chama(c, U, q, p));
      expect([e.code, e.msg]).toEqual(CF);
    });
  });

  it("sistema passa: GUC app.custo_sistema='on', sem JWT (migration/psql) e as RPCs fechar_custo/reabrir_custo", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      await fechaCusto(c, fechado);
      const [q, p] = via(`UPDATE public.modelos SET custos_adicionais='[{"nome":"z","valor":3}]'::jsonb, origem='interno' WHERE id='${fechado}'`);
      sucesso(await chama(c, U, q, p, true)); // GUC ligada
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custos_adicionais='[{"nome":"w","valor":4}]'::jsonb WHERE id=$1`, [fechado]); // sem JWT
      });
      // fechar/reabrir nao mexem em custos_adicionais/origem: passam pelo ramo novo
      const id = await cardNovo(c);
      sucesso(await chama(c, U, `SELECT public.fechar_custo($1::uuid)`, [id]));
      await semJwt(c, async () => c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='x' WHERE id=$1`, [id]));
      sucesso(await chama(c, U, `SELECT public.reabrir_custo($1::uuid)`, [id]));
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.2 — (c) _custo_enfileirar: custo fechado nunca entra na fila", () => {
  it("INCONDICIONAL: com respeitar_congelado true OU false, card fechado nao enfileira; aberto enfileira", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      await fechaCusto(c, fechado);
      await semJwt(c, async () => {
        for (const respeitar of [true, false]) {
          await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
          await c.query(`SELECT public._custo_enfileirar($1::uuid[], $2)`, [[fechado, aberto], respeitar]);
          const ids = (await c.query(`SELECT modelo_id FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]])).rows.map(
            (x: { modelo_id: string }) => x.modelo_id,
          );
          expect(ids, `respeitar=${respeitar}`).toEqual([aberto]);
        }
      });
    });
  });

  it("reverter corte (cad.enviado_corte true->false) NAO enfileira card fechado; card aberto continua enfileirando", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      await semJwt(c, async () => {
        for (const m of [fechado, aberto]) await c.query(`INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1,$2,true)`, [T, m]);
      });
      await fechaCusto(c, fechado);
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
        await c.query(`UPDATE public.cad SET enviado_corte=false WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
      });
      expect(await filaCount(c, [fechado])).toBe(0);
      expect(await filaCount(c, [aberto])).toBe(1);
    });
  });
});

type Fix = { col: string; art: string; v1: string; emp: string; m1: string; m2: string; s1: string; s2: string };
async function ligarModulos(c: Client) {
  await semJwt(c, async () => {
    await c.query(
      `insert into tenant_config (tenant_id, modules) values ($1, '{"criacao":true,"otb":true}'::jsonb)
       on conflict (tenant_id) do update set modules = tenant_config.modules || '{"criacao":true,"otb":true}'::jsonb`,
      [T],
    );
  });
}
/** Colecao com 2 modelos (M1, M2) no MESMO tecido, cada um com seu slot (mesmo desenho de plan-tecido-pedido-vinculo.test.ts). */
async function fixturePedido(c: Client): Promise<Fix | undefined> {
  const av = await um<{ art: string; v1: string } | undefined>(
    c,
    `select a.id art, (array_agg(v.id order by v.id))[1] v1 from artigos a join variantes_tecido v on v.artigo_id=a.id
      where a.tenant_id=$1 group by a.id having count(v.id)>=1 limit 1`,
    [T],
  );
  const emp = await um<{ id: string } | undefined>(c, `select id from empresas where tenant_id=$1 limit 1`, [T]);
  if (!av || !emp) return undefined;
  await c.query(`update artigos set unidade_medida='m' where id=$1`, [av.art]);
  const col = await um<{ id: string }>(c, `insert into colecoes (nome, status) values ('C-T112','rascunho') returning id`, []);
  const mk = async (nome: string) => {
    const mod = await um<{ id: string }>(c, `insert into modelos (tenant_id, colecao_id, nome) values ($1,$2,$3) returning id`, [T, col.id, nome]);
    const mt = await um<{ id: string }>(
      c, `insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) values ($1,$2,1,'tecido',1,0) returning id`, [mod.id, av.art],
    );
    await c.query(`insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) values ($1,$2,1,1)`, [mt.id, av.v1]);
    await c.query(`insert into modelo_grades (modelo_id, variante_numero, grades, grade_total) values ($1,1,'{"M":5}'::jsonb,5)`, [mod.id]);
    return mod.id;
  };
  const m1 = await mk("M-T112-1");
  const m2 = await mk("M-T112-2");
  const s1 = randomUUID();
  const s2 = randomUUID();
  const slot = (id: string, modeloId: string, idx: number) => ({
    id, modelo_id: modeloId, slot_index: idx, custos_adicionais: [],
    materiais: [{ artigo_id: av.art, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0,
      variantes: [{ variante_tecido_id: av.v1, ordem: 1, multiplicador: 1, grades: { M: 5 }, grade_total: 5 }] }],
  });
  const arvore = { subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [slot(s1, m1, 0), slot(s2, m2, 1)] }] }] };
  await um(c, `select public.salvar_plan_tecido($1,$2::jsonb) id`, [col.id, JSON.stringify(arvore)]);
  return { col: col.id, ...av, emp: emp.id, m1, m2, s1, s2 };
}
async function fazerPedido(c: Client, f: Fix): Promise<string> {
  const ped = JSON.stringify([{ empresa_id: f.emp, itens: [{ artigo_id: f.art, variante_tecido_id: f.v1, quantidade_pedida: 100, preco: 10 }] }]);
  const r = await um<{ j: { criadas: number; ocs: string[] } }>(c, `select public._plan_tecido_fazer_pedido_core($1,$2,$3::jsonb,null) as j`, [T, f.col, ped]);
  expect(r.j.criadas).toBe(1);
  return r.j.ocs[0];
}
async function nLinks(c: Client, modeloId: string): Promise<number> {
  return (await um<{ n: number }>(c, `select count(*)::int n from modelo_tecido_oc_links where modelo_id=$1`, [modeloId])).n;
}

describe.skipIf(!RODA)("fechamento 11.2 — (d) _plan_tecido_fazer_pedido_core: card de custo fechado e pulado em silencio", () => {
  it("pedido da colecao com 1 card FECHADO + 1 aberto: nao aborta, o aberto vincula, o fechado nao", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await comoUsuario(c);
      await ligarModulos(c);
      const f = await fixturePedido(c);
      if (!f) return;
      await fechaCusto(c, f.m1);
      await fazerPedido(c, f);
      expect(await nLinks(c, f.m1)).toBe(0);
      expect(await nLinks(c, f.m2)).toBe(1);
    });
  });

  it("com o gatilho (provisorio) vivo o pedido AINDA nao aborta (e vincular direto no card fechado e que daria custo_fechado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await comoUsuario(c);
      await ligarModulos(c);
      const f = await fixturePedido(c);
      if (!f) return;
      await gatilhosProvisorios(c);
      await fechaCusto(c, f.m1);
      const oc = await fazerPedido(c, f); // nao lanca: M1 e pulado no cursor
      expect(await nLinks(c, f.m1)).toBe(0);
      expect(await nLinks(c, f.m2)).toBe(1);
      // contraprova: sem o skip, vincular a OC nova ao card fechado aborta pelo gatilho
      await c.query("SAVEPOINT t112_vinc");
      let msg = "";
      try {
        await c.query(`select public._plan_tecido_vincular_oc_nova_core($1,$2,$3)`, [T, f.m1, oc]);
      } catch (e) {
        msg = String((e as Error).message);
      }
      await c.query("ROLLBACK TO SAVEPOINT t112_vinc");
      expect(msg).toBe("custo_fechado");
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.2 — (e) ciclo ida / _down / ida e guarda de entrada do _down", () => {
  it("ida -> _down -> ida: md5 antes -> depois -> antes -> depois; _down NEUTRALIZA as 2 funcoes novas (nao dropa) e e idempotente", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      for (const f of Object.keys(ANTES)) expect(await md5De(c, f)).toBe(ANTES[f]);
      await aplicarArquivo(c, MIG);
      for (const f of Object.keys(DEPOIS)) expect(await md5De(c, f)).toBe(DEPOIS[f]);

      await aplicarArquivo(c, DOWN);
      for (const f of Object.keys(ANTES)) expect(await md5De(c, f), `volta ${f}`).toBe(ANTES[f]);
      for (const f of [C1, C2]) {
        expect(await md5De(c, f), `neutra ${f}`).toBe(NEUTRAS[f]); // existe (nao foi dropada) e esta neutra
        const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) d`, [f])).d;
        expect(def).not.toMatch(/_custo_fechado_barra/); // neutra nao cita o helper (nao trava o _down_drop da 11.1)
        expect(def).toMatch(/RETURN coalesce\(NEW, OLD\)/);
        expect(await um(c, `SELECT has_function_privilege('authenticated',$1::regprocedure,'EXECUTE') p`, [f])).toMatchObject({ p: false });
      }
      await aplicarArquivo(c, DOWN); // idempotente
      for (const f of Object.keys(ANTES)) expect(await md5De(c, f)).toBe(ANTES[f]);

      await aplicarArquivo(c, MIG); // ida de novo (reaplica sobre as neutras)
      for (const f of Object.keys(DEPOIS)) expect(await md5De(c, f)).toBe(DEPOIS[f]);
      for (const f of [C1, C2]) expect(await md5De(c, f), `re-ida ${f}`).toBe(NOVAS[f]);
    });
  });

  it("guarda de entrada do _down: md5 divergente (alguem mexeu depois) = recusa P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await aplicarArquivo(c, MIG);
      // simula migration posterior que redefiniu _custo_enfileirar
      await c.query(`CREATE OR REPLACE FUNCTION public._custo_enfileirar(_ids uuid[], _respeitar_congelado boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
        AS $f$ BEGIN RETURN; END; $f$`);
      await c.query("SAVEPOINT t112_down");
      let code = "";
      let msg = "";
      try {
        await aplicarArquivo(c, DOWN);
      } catch (e) {
        code = String((e as { code?: string }).code);
        msg = String((e as Error).message);
      }
      await c.query("ROLLBACK TO SAVEPOINT t112_down");
      expect(code).toBe("P0001");
      expect(msg).toMatch(/md5 do vivo divergente/);
      // as outras 2 seguem no corpo de depois (o _down nao aplicou nada)
      expect(await md5De(c, SEG)).toBe(DEPOIS[SEG]);
      expect(await md5De(c, FP)).toBe(DEPOIS[FP]);
    });
  });

  it("guarda de entrada da IDA: vivo com md5 diferente do esperado = recusa (nao sobrescreve migration posterior)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query(`CREATE OR REPLACE FUNCTION public._custo_enfileirar(_ids uuid[], _respeitar_congelado boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
        AS $f$ BEGIN RETURN; END; $f$`);
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/md5 do vivo divergente/);
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.2 — (f) mapa de escritores das 7 tabelas de composicao CONGELADO", () => {
  it("as funcoes de public com DML nas 7 tabelas sao EXATAMENTE as 29 classificadas no plano (secao 1)", async () => {
    await withTx(async (c) => {
      const { rows } = await c.query(
        `SELECT p.oid::regprocedure::text AS f
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.prokind = 'f'
            AND lower(p.prosrc) ~ '(insert\\s+into|update|delete\\s+from|merge\\s+into|truncate(\\s+table)?)\\s+(only\\s+)?(public\\.)?(modelo_tecidos|modelo_tecido_variantes|modelo_tecido_oc_links|modelo_aviamentos|modelo_etiquetas|modelo_grades|modelo_servico_mo)\\y'
          ORDER BY 1`,
      );
      const vivos = rows.map((r: { f: string }) => r.f);
      const novos = vivos.filter((f) => !ESCRITORES_CONGELADOS.includes(f));
      const sumidos = ESCRITORES_CONGELADOS.filter((f) => !vivos.includes(f));
      // novo escritor = classificar (usuario sob modelo A / sistema / novo card) e acrescentar na lista; sumido = atualizar a lista.
      expect({ novos, sumidos }).toEqual({ novos: [], sumidos: [] });
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.2 — (g) comportamento das 2 funcoes de gatilho (gatilhos PROVISORIOS na txn; os reais sao da 11.3)", () => {
  it("(C2) modelo_etiquetas por authenticated direto: I/U/D em card FECHADO = custo_fechado; card aberto passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      const sf = await semeia(c, fechado);
      const sa = await semeia(c, aberto);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      expect(erro(await chama(c, U, `INSERT INTO public.modelo_etiquetas (modelo_id, numero, consumo) VALUES ($1,2,1)`, [fechado])).msg).toBe("custo_fechado");
      expect(erro(await chama(c, U, `UPDATE public.modelo_etiquetas SET consumo=9 WHERE id=$1`, [sf.etiqueta])).msg).toBe("custo_fechado");
      expect(erro(await chama(c, U, `DELETE FROM public.modelo_etiquetas WHERE id=$1`, [sf.etiqueta])).msg).toBe("custo_fechado");
      sucesso(await chama(c, U, `INSERT INTO public.modelo_etiquetas (modelo_id, numero, consumo) VALUES ($1,2,1)`, [aberto]));
      sucesso(await chama(c, U, `UPDATE public.modelo_etiquetas SET consumo=9 WHERE id=$1`, [sa.etiqueta]));
      sucesso(await chama(c, U, `DELETE FROM public.modelo_etiquetas WHERE id=$1`, [sa.etiqueta]));
    });
  });

  it("(C3) escrita de usuario via RPC DEFINER nas 7 tabelas de card FECHADO = custo_fechado (inclusive variantes pelo pai e aprovar M.O.); aberto passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      const sf = await semeia(c, fechado);
      const sa = await semeia(c, aberto);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      const casos = (s: Sem, m: string): string[] => [
        `INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo) VALUES ('${m}',2,'tecido')`,
        `UPDATE public.modelo_tecidos SET consumo=7 WHERE id='${s.tecido}'`,
        `DELETE FROM public.modelo_tecidos WHERE id='${s.tecido}'`,
        `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, ordem, multiplicador) VALUES ('${s.tecido}',2,1)`,
        `UPDATE public.modelo_tecido_variantes SET multiplicador=2 WHERE id='${s.variante}'`,
        `DELETE FROM public.modelo_tecido_variantes WHERE id='${s.variante}'`,
        `UPDATE public.modelo_aviamentos SET consumo=7 WHERE id='${s.aviamento}'`,
        `INSERT INTO public.modelo_aviamentos (modelo_id, numero) VALUES ('${m}',2)`,
        `DELETE FROM public.modelo_aviamentos WHERE id='${s.aviamento}'`,
        `UPDATE public.modelo_grades SET grade_total=9 WHERE id='${s.grade}'`,
        `UPDATE public.modelo_grades SET grades='{"G":1}'::jsonb WHERE id='${s.grade}'`,
        `INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades) VALUES ('${m}',2,'{}'::jsonb)`,
        `DELETE FROM public.modelo_grades WHERE id='${s.grade}'`,
        `UPDATE public.modelo_servico_mo SET aprovado=true WHERE id='${s.mo}'`, // aprovar M.O. (Minor aprovar_servico_mo)
        `UPDATE public.modelo_servico_mo SET valor=99 WHERE id='${s.mo}'`,
        `DELETE FROM public.modelo_servico_mo WHERE id='${s.mo}'`,
      ];
      for (const sql of casos(sf, fechado)) {
        const [q, p] = via(sql);
        const e = erro(await chama(c, U, q, p));
        expect([e.code, e.msg], sql).toEqual(CF);
      }
      for (const sql of casos(sa, aberto)) {
        const [q, p] = via(sql);
        sucesso(await chama(c, U, q, p));
      }
    });
  });

  it("(C3) vinculo de OC (modelo_tecido_oc_links) de card fechado = custo_fechado; aberto passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const av = await um<{ art: string; v1: string } | undefined>(
        c, `select a.id art, (array_agg(v.id order by v.id))[1] v1 from artigos a join variantes_tecido v on v.artigo_id=a.id where a.tenant_id=$1 group by a.id limit 1`, [T],
      );
      if (!av) return;
      const item = await semJwt(c, async () => {
        const oc = (await um<{ id: string }>(c, `insert into ocs_tecido (tenant_id, numero_pedido, status) values ($1,'T112-OC','encomendado') returning id`, [T])).id;
        return (await um<{ id: string }>(c, `insert into ocs_tecido_itens (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida) values ($1,$2,1,$3,10) returning id`, [oc, av.art, av.v1])).id;
      });
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      const ins = (m: string) =>
        `INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id) VALUES ('${T}','${m}','tecido',1,1,'${av.v1}','${item}')`;
      const [qf, pf] = via(ins(fechado));
      const e = erro(await chama(c, U, qf, pf));
      expect([e.code, e.msg]).toEqual(CF);
      const [qa, pa] = via(ins(aberto));
      sucesso(await chama(c, U, qa, pa));
    });
  });

  it("UPDATE que muda so a coluna NEUTRA (modelo_grades.grades_programada) passa em card fechado; mudar grade_total junto barra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      const sf = await semeia(c, fechado);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      const [q1, p1] = via(`UPDATE public.modelo_grades SET grades_programada='{"M":3}'::jsonb WHERE id='${sf.grade}'`);
      sucesso(await chama(c, U, q1, p1));
      const [q2, p2] = via(`UPDATE public.modelo_grades SET grades_programada='{"M":3}'::jsonb, grade_total=11 WHERE id='${sf.grade}'`);
      expect(erro(await chama(c, U, q2, p2)).msg).toBe("custo_fechado");
    });
  });

  it("mover linha de um card ABERTO para um FECHADO (UPDATE de modelo_id) barra pelo destino; o inverso barra pela origem", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      const sa = await semeia(c, aberto);
      const sf = await semeia(c, fechado);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      const [q1, p1] = via(`UPDATE public.modelo_aviamentos SET modelo_id='${fechado}' WHERE id='${sa.aviamento}'`);
      expect(erro(await chama(c, U, q1, p1)).msg).toBe("custo_fechado");
      const [q2, p2] = via(`UPDATE public.modelo_aviamentos SET modelo_id='${aberto}' WHERE id='${sf.aviamento}'`);
      expect(erro(await chama(c, U, q2, p2)).msg).toBe("custo_fechado");
    });
  });

  it("SISTEMA passa: sem JWT, GUC app.custo_sistema='on', card NOVO (aberto), cascata de DELETE do modelo e wipe (replica)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await criaExecDefiner(c);
      const fechado = await cardNovo(c);
      const sf = await semeia(c, fechado);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      // sem JWT (migration/psql/cron): passa
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelo_aviamentos SET consumo=5 WHERE id=$1`, [sf.aviamento]);
      });
      // GUC ligada com JWT de usuario (aplicador de custo): passa
      const [q, p] = via(`UPDATE public.modelo_tecidos SET custo_previsto=1 WHERE id='${sf.tecido}'`);
      sucesso(await chama(c, U, q, p, true));
      // sem GUC o mesmo UPDATE barra
      expect(erro(await chama(c, U, q, p)).msg).toBe("custo_fechado");
      // card NOVO criado e povoado na mesma txn por usuario: aberto = passa
      const novo = await cardNovo(c);
      const [qn, pn] = via(`INSERT INTO public.modelo_aviamentos (modelo_id, numero) VALUES ('${novo}',1)`);
      sucesso(await chama(c, U, qn, pn));
      // cascata: DELETE do modelo (JWT de usuario presente) leva a composicao sem erro (pai some antes do gatilho do filho)
      await comoUsuario(c, U);
      await c.query(`DELETE FROM public.modelos WHERE id=$1`, [fechado]);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM public.modelo_aviamentos WHERE modelo_id=$1`, [fechado])).n).toBe(0);
    });
  });

  it("wipe com session_replication_role=replica nao dispara o gatilho; _custo_recalcular_modelos com JWT passa e recalcula o card fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      const sf = await semeia(c, fechado);
      await fechaCusto(c, fechado);
      await gatilhosProvisorios(c);
      // recompute de sistema COM JWT do usuario (como o gatilho adiado do COMMIT): GUC ligada por dentro, nao barra
      await comoUsuario(c, U);
      await c.query(`SELECT public._custo_recalcular_modelos($1, ARRAY[$2]::uuid[])`, [T, fechado]);
      expect((await um<{ guc: string | null }>(c, `SELECT current_setting('app.custo_sistema', true) guc`)).guc ?? "").not.toBe("on"); // restaurou
      // wipe: replica => gatilho nao dispara, mesmo com JWT e card fechado
      await c.query(`SET LOCAL session_replication_role = replica`);
      await c.query(`DELETE FROM public.modelo_servico_mo WHERE id=$1`, [sf.mo]);
      await c.query(`RESET session_replication_role`);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM public.modelo_servico_mo WHERE id=$1`, [sf.mo])).n).toBe(0);
    });
  });
});
