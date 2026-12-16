// E1 — grade única do card, T5 (BANCO): migration 20261231170000_e1_correcao (+ inverso em supabase/rollback/) = a CORREÇÃO ÚNICA dos dados da grade com a lista aprovada pelo dono:
//   TABELA public._bkp_e1_grade (backup antes/depois, RLS sem policy) + 8 funções NOVAS (só service_role): _e1_correcao_foto · _e1_correcao_prog_foto · _e1_correcao_lista_core ·
//   _e1_correcao_lista · _e1_correcao_hash · _e1_correcao_card (o trabalhador de UM card) · _e1_correcao_rodar (a correção) · _e1_correcao_desfazer.
// A migration NÃO muda dado: a correção só roda quando o kit chama `_e1_correcao_rodar` com a lista aprovada (SET LOCAL app.confirmo_correcao_grade = 'sim'). SÓ na cópia local (ehBancoLocal),
// cada caso em txn revertida (withTx); a ida é aplicada DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i). Duas famílias de caso:
//   (a) os números da CÓPIA (recontagem do Passo 0, rodada inteira sobre os dados reais, desfazer byte a byte) — dependem da cópia de 15/dez;
//   (b) cards SINTÉTICOS na Loja Teste (cada grupo, cada motivo de não-elegível, mudou_desde_aprovacao, ja_corrigido, Programada por cor, órfã, CAD, forro).
// Decisões que o teste fixa (ver o cabeçalho da migration): só card INTERNO é corrigido (o resto aparece com `nao_interno`); cor do Tecido 1 SEM linha de grade SAI do card (SEM_PECAS, Ruling 40: D4 sem exceção + P3 = B); Programada por COR.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, semUsuario, comoUsuario, TENANT_TESTE } from "./db";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RODA = hasDb && ehBancoLocal();
// E1_TRAVA_TXN=1 (o gancho da 180000): a cópia entra na txn JÁ com a grade remendada (total = Σ, MARIENE corrigida) — o retrato CRU de 15/dez (44/44/31/86…, MARIENE, a rodada inteira) não existe mais POR
// CONSTRUÇÃO: os casos que dependem dele pulam neste gancho (valem sem ele; os sintéticos seguem rodando — `prepara` tira a 180000 para poderem semear grade incoerente de propósito).
const TRAVA = process.env.E1_TRAVA_TXN === "1";
const T = TENANT_TESTE;
const M170 = E1_MIGS[4];
const MIG = M170.mig;
const DOWN = M170.down;
const MARIENE = "187bada1-00bf-462b-8acd-11d745cf0e91";

const SIG_FOTO = "public._e1_correcao_foto(uuid)";
const SIG_PROG = "public._e1_correcao_prog_foto(uuid)";
const SIG_CORE = "public._e1_correcao_lista_core(uuid[])";
const SIG_LISTA = "public._e1_correcao_lista()";
const SIG_HASH = "public._e1_correcao_hash(jsonb)";
const SIG_CARD = "public._e1_correcao_card(uuid)";
const SIG_RODAR = "public._e1_correcao_rodar(jsonb,text,integer)";
const SIG_DESF = "public._e1_correcao_desfazer(uuid[])";
const NOVAS = [SIG_FOTO, SIG_PROG, SIG_CORE, SIG_LISTA, SIG_HASH, SIG_CARD, SIG_RODAR, SIG_DESF];
const FUSO_UTC = [SIG_FOTO, SIG_CORE, SIG_RODAR, SIG_DESF]; // Rodada de ajuste 1 (I1): timezone UTC no proconfig

const viva = (c: PgClient) => aplicaE1(c, "170000");
const reg = () => E1_MD5["170000"] ?? {};
const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const Q = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });

/** Prepara a txn: a ida viva (130000…170000), statement_timeout folgado e a grade de tamanhos da Loja Teste FIXA (a conta única lê tenant_config.tamanhos_grade). */
async function prepara(c: PgClient): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await voltaE1SePreciso(c, "170000"); // E1_TRAVA_TXN=1: os casos semeiam grade incoerente DE PROPOSITO (G1/G2/G3) - a 180000 (a trava) sai; sem o gancho e no-op
  await viva(c);
  await semUsuario(c); // a correção roda como o kit: postgres, SEM JWT (fica assim em todo o teste, salvo o caso de ACL)
  await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]);
}
const confirma = (c: PgClient) => c.query("SET LOCAL app.confirmo_correcao_grade = 'sim'");

type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1b5_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1b5_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1b5_t");
    await c.query("RELEASE SAVEPOINT e1b5_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

// ───────────────────────────────────────────── cards sintéticos (Loja Teste) ─────────────────────────────────────────────
type CardOpts = { origem?: string; oc?: boolean; prop?: unknown; enviadoCad?: boolean; lancado?: boolean; fechado?: boolean };
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b5_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo, enviado_cad, lancado, custo_fechado_em, custo_fechado_por_nome)
         VALUES ($1, $2, $3, $4, $5::jsonb, 'letra', $6, $7, $8, $9) RETURNING id`,
        [T, `ITEST-E1B5 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", o.oc ?? false, J(o.prop ?? PROP_1111), o.enviadoCad ?? false, o.lancado ?? false, o.fechado ? new Date().toISOString() : null, o.fechado ? "teste" : null],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1b5_card");
    return id;
  });
}
type Fx = { art: string; artF: string; cor: Record<string, string>; vt: Record<string, string>; nome: Record<string, string> };
/** artigos + cores + variantes de tecido; `variantes` = [nome, cor, papel] (papel: t1 | forro). */
async function fixture(c: PgClient, cores: string[], variantes: [string, string, ("t1" | "forro")?][]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = async (n: string) => id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1B5 ${n} ${Math.random().toString(36).slice(2, 6)}`]);
    const a = { t1: await art("t1"), forro: await art("forro") };
    const cor: Record<string, string> = {};
    for (const n of cores) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B5 cor ${n} ${Math.random().toString(36).slice(2, 6)}`]);
    const vt: Record<string, string> = {};
    const nome: Record<string, string> = {};
    for (const [n, corN, papel] of variantes) {
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, a[papel ?? "t1"], n, cor[corN]]);
      nome[vt[n]] = n;
    }
    return { art: a.t1, artF: a.forro, cor, vt, nome };
  });
}
async function bloco(c: PgClient, m: string, fx: Fx, tipo: string, numero: number, vars: [string, number, string[] | null][]): Promise<string> {
  return semJwt(c, async () => {
    const mt = (
      await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, $3, $4, 1, 0) RETURNING id`, [m, tipo === "forro" ? fx.artF : fx.art, numero, tipo])
    ).id;
    for (const [nome, ordem, lista] of vars) {
      await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids) VALUES ($1, $2, $3, 1, $4::uuid[])`, [mt, fx.vt[nome], ordem, lista ? `{${lista.map((n) => fx.vt[n]).join(",")}}` : null]);
    }
    return mt;
  });
}
type Lin = { v: number; g: Record<string, number>; t: number | null; prog?: Record<string, number> | null };
async function semeia(c: PgClient, m: string, linhas: Lin[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada) VALUES ($1, $2, $3::jsonb, $4, $5::jsonb)`, [m, l.v, J(l.g), l.t, J(l.prog ?? null)]);
  });
}
/** CAD ainda não enviado ao corte: Tecido 1 do CAD com as cores [nome, ordem] e as cad_grades [numero, total, grades]. */
async function cadDe(c: PgClient, m: string, fx: Fx, t1: [string, number][], grades: [number, number, Record<string, number>][], o: { corte?: boolean } = {}): Promise<string> {
  return semJwt(c, async () => {
    const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id, status_corte, enviado_corte) VALUES ($1, $2, 'pendente', $3) RETURNING id`, [T, m, o.corte ?? false])).id;
    const ct = (await um<{ id: string }>(c, `INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id`, [cad, fx.art])).id;
    for (const [n, ordem] of t1) await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, quantidade_folhas, metragem_planejada) VALUES ($1, $2, $3, 7, 12.5)`, [ct, fx.vt[n], ordem]);
    for (const [n, t, g] of grades) await c.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)`, [cad, n, J(g), t]);
    return cad;
  });
}
/** vaga com o card + derivação (a cópia do plano). */
async function vaga(c: PgClient, m: string): Promise<{ col: string; slot: string }> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b5_vaga");
    const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B5 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col])).id;
    const sub = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
    const lin = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
    const slot = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, 0, 'vaga E1B5', $3) RETURNING id`, [T, lin, m])).id;
    await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
    await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
    await c.query("RELEASE SAVEPOINT e1b5_vaga");
    return { col, slot };
  });
}
/** uma foto antiga do BOM (modelo_bom_snapshots): T1 = [vt, ordem] e as linhas de grade = [numero, total, programada]. */
async function snapshot(c: PgClient, m: string, fx: Fx, t1: [string, number][], grades: [number, number, Record<string, number> | null][], quando = "now()"): Promise<void> {
  await semJwt(c, async () => {
    const payload = {
      modelo_id: m,
      modelo_tecidos: [{ tipo: "tecido", numero: 1, variantes: t1.map(([n, o]) => ({ ordem: o, variante_tecido_id: fx.vt[n] })) }],
      modelo_grades: grades.map(([v, t, p]) => ({ variante_numero: v, grade_total: t, grades: {}, grades_programada: p })),
    };
    await c.query(`INSERT INTO public.modelo_bom_snapshots (tenant_id, modelo_id, origem, payload, created_at) VALUES ($1, $2, 'aplicar', $3::jsonb, ${quando})`, [T, m, J(payload)]);
  });
}
async function integra(c: PgClient, m: string, estado: string): Promise<void> {
  await semJwt(c, () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, $3)`, [T, m, estado]));
}

/** Kanban da Loja Teste: automatico (liga/desliga) e os requisitos por coluna; o card fica na coluna `col`. */
async function kanbanLoja(c: PgClient, auto: boolean, reqs?: unknown): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`SET LOCAL app.kanban_chave = 'rpc'`); // a chave do kanban automatico e protegida por gatilho (so a RPC do kanban a muda)
    await c.query(`UPDATE public.tenant_config SET kanban_automatico = $2 WHERE tenant_id = $1`, [T, auto]);
    if (reqs !== undefined) await c.query(`UPDATE public.tenant_config SET kanban_requisitos = $2::jsonb WHERE tenant_id = $1`, [T, J(reqs)]);
  });
}
const naColuna = (c: PgClient, m: string, col: string) => semJwt(c, () => c.query(`UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1`, [m, col]));

/** O que um Salvar do Plan. Tecido faz com a cópia do plano: apaga e regrava as linhas da vaga com o MESMO conteúdo e id NOVO. */
let churnN = 0;
async function churnPlano(c: PgClient, slot: string): Promise<void> {
  const n = (churnN += 1);
  await semJwt(c, async () => {
    await c.query(`CREATE TEMP TABLE _m_e1b5_${n} AS SELECT m.*, gen_random_uuid() AS novo FROM public.plan_tecido_materiais m WHERE m.slot_id = $1`, [slot]);
    await c.query(`CREATE TEMP TABLE _v_e1b5_${n} AS SELECT v.* FROM public.plan_tecido_variantes v WHERE v.material_id IN (SELECT id FROM _m_e1b5_${n})`);
    await c.query(`DELETE FROM public.plan_tecido_materiais WHERE slot_id = $1`, [slot]);
    await c.query(`INSERT INTO public.plan_tecido_materiais (id, tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
                   SELECT novo, tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem FROM _m_e1b5_${n}`);
    await c.query(`INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grades, grade_total, cor_id, cor_apelido_id, distribuicao, atende, oculta)
                   SELECT v.tenant_id, m.novo, v.variante_tecido_id, v.ordem, v.multiplicador, v.grades, v.grade_total, v.cor_id, v.cor_apelido_id, v.distribuicao, v.atende, v.oculta
                     FROM _v_e1b5_${n} v JOIN _m_e1b5_${n} m ON m.id = v.material_id`);
    await c.query(`DROP TABLE _m_e1b5_${n}`);
    await c.query(`DROP TABLE _v_e1b5_${n}`);
  });
}
const planoSemId = async (c: PgClient, slot: string) =>
  (await c.query(`SELECT pm.tipo, pm.numero, pv.variante_tecido_id AS vt, pv.ordem, pv.grade_total AS t, pv.grades AS g FROM public.plan_tecido_materiais pm JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id WHERE pm.slot_id = $1 ORDER BY pm.tipo, pm.numero, pv.ordem`, [slot])).rows;

// ───────────────────────────────────────────── leitura ─────────────────────────────────────────────
type Item = { tenant_id: string; modelo_id: string; nome: string; grupos: string[]; elegivel: boolean; motivo: string | null; antes_md5: string; efeitos: Record<string, any>; linha: string };
async function lista(c: PgClient, ids: string[] | null = null): Promise<Item[]> {
  return (await c.query(`SELECT tenant_id, modelo_id, nome, grupos, elegivel, motivo, antes_md5, efeitos, linha FROM public._e1_correcao_lista_core($1::uuid[]) ORDER BY modelo_id`, [ids])).rows as Item[];
}
const itemDe = async (c: PgClient, m: string): Promise<Item | undefined> => (await lista(c, [m]))[0];
type Res = { corrigidos: number; pulados: { modelo_id: string; motivo: string }[]; detalhes: Record<string, any>[]; hash: string; n: number };
async function roda(c: PgClient, linhas: string[], o: { hash?: string | null; n?: number } = {}): Promise<Res> {
  const hash = o.hash === undefined ? (await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J(linhas)])).h : o.hash;
  await confirma(c);
  return (await um<{ r: Res }>(c, `SELECT public._e1_correcao_rodar($1::jsonb, $2, $3) AS r`, [J(linhas), hash, o.n ?? linhas.length])).r;
}
async function desfaz(c: PgClient, ids: string[] | null): Promise<{ restaurados: number; pulados: { modelo_id: string; motivo: string }[] }> {
  await confirma(c);
  return (await um<{ r: { restaurados: number; pulados: { modelo_id: string; motivo: string }[] } }>(c, `SELECT public._e1_correcao_desfazer($1::uuid[]) AS r`, [ids])).r;
}
const fotoDe = async (c: PgClient, m: string) => (await um<{ f: unknown }>(c, `SELECT public._e1_correcao_foto($1::uuid) AS f`, [m])).f;
const gradeCard = async (c: PgClient, m: string): Promise<Record<number, { t: number | null; g: Record<string, number>; p: Record<string, number> | null }>> => {
  const r = await c.query(`SELECT variante_numero AS v, grade_total AS t, grades AS g, grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m]);
  return Object.fromEntries(r.rows.map((x) => [x.v, { t: x.t, g: Object.fromEntries(Object.entries(x.g as Record<string, number>).filter(([, n]) => n > 0)), p: x.p }]));
};
const t1Card = async (c: PgClient, m: string, fx: Fx): Promise<[string, number][]> =>
  (await c.query(`SELECT mtv.variante_tecido_id AS vt, mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mtv.ordem, mtv.id`, [m]))
    .rows.map((r) => [fx.nome[r.vt], r.ordem] as [string, number]);
const t1Cad = async (c: PgClient, m: string, fx: Fx): Promise<[string, number][]> =>
  (await c.query(`SELECT x.variante_tecido_id AS vt, x.ordem FROM public.cad cd JOIN public.cad_tecidos ct ON ct.cad_id = cd.id AND ct.tipo = 'tecido' AND ct.numero = 1 JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE cd.modelo_id = $1 ORDER BY x.ordem`, [m]))
    .rows.map((r) => [fx.nome[r.vt], r.ordem] as [string, number]);
const gradeCad = async (c: PgClient, m: string): Promise<Record<number, number>> =>
  Object.fromEntries((await c.query(`SELECT g.variante_numero AS v, g.grade_total_planejada AS t FROM public.cad cd JOIN public.cad_grades g ON g.cad_id = cd.id WHERE cd.modelo_id = $1 ORDER BY 1`, [m])).rows.map((r) => [r.v, r.t]));
const linhasOk = (its: Item[]) => its.filter((i) => i.elegivel).map((i) => i.linha);

describe.skipIf(!RODA)("E1 T5 — correção única da grade com lista aprovada (_e1_correcao_*), backup e desfazer", () => {
  // ───────────────────────────────────────────── 1) objetos, ACL, idempotência, volta ─────────────────────────────────────────────
  it("as 8 funções + a tabela de backup: md5 do registro, só service_role executa, hash IMMUTABLE, backup sem policy e sem acesso de authenticated/anon", async () => {
    await withTx(async (c) => {
      await prepara(c);
      for (const sig of NOVAS) {
        expect(await md5Fn(c, sig), sig).toBe(reg()[sig].depois);
        const p = await um<{ ds: boolean; anon: boolean; auth: boolean; svc: boolean; pub: boolean }>(
          c,
          `SELECT p.prosecdef AS ds, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(p, sig).toMatchObject({ anon: false, auth: false, svc: true, pub: false });
        expect(p.ds, sig).toBe(sig !== SIG_HASH);
        // as 4 que geram/comparam a FOTO (to_jsonb de timestamptz sai no fuso da sessao) fixam timezone UTC; as outras so o search_path
        const cfg = (await um<{ c: string[] }>(c, `SELECT proconfig AS c FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).c;
        expect(cfg, sig).toEqual(FUSO_UTC.includes(sig) ? ["search_path=public", "TimeZone=UTC"] : ["search_path=public"]);
      }
      expect((await um<{ v: string }>(c, `SELECT provolatile AS v FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_HASH])).v).toBe("i");
      const t = await um<{ rls: boolean; pol: number; sel: boolean; ins: boolean; seq: boolean }>(
        c,
        `SELECT c.relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policy WHERE polrelid = c.oid) AS pol,
                has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'SELECT') AS sel,
                has_table_privilege('authenticated', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'UPDATE') OR has_table_privilege('authenticated', c.oid, 'DELETE') AS ins,
                has_sequence_privilege('authenticated', 'public._bkp_e1_grade_id_seq', 'USAGE') AS seq
           FROM pg_class c WHERE c.oid = 'public._bkp_e1_grade'::regclass`,
      );
      expect(t).toEqual({ rls: true, pol: 0, sel: false, ins: false, seq: false });
      // authenticated não executa nada (chamada de verdade, com o papel)
      await comoUsuario(c, "f1378ea4-5f6a-47ed-8ac4-95accd03326e");
      await c.query("SET LOCAL ROLE authenticated");
      const f = await tenta(c, () => c.query(`SELECT * FROM public._e1_correcao_lista()`));
      await c.query("RESET ROLE");
      expect(f?.code).toBe("42501");
    });
  });

  it("reaplicar a ida é idempotente (a guarda aceita o DEPOIS) e o _down DROPa as 8 funções, MANTÉM a tabela de backup e a ida volta a funcionar", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, MIG);
      for (const sig of NOVAS) expect(await md5Fn(c, sig), sig).toBe(reg()[sig].depois);
      await semJwt(c, () => c.query(`INSERT INTO public._bkp_e1_grade (tenant_id, modelo_id, linha, antes) VALUES ($1, $1, 'x', '{}'::jsonb)`, [T]));
      await aplicarArquivo(c, DOWN);
      for (const sig of NOVAS) expect(await md5Fn(c, sig), sig).toBeNull();
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade`)).n).toBe(1);
      await aplicarArquivo(c, DOWN); // idempotente
      await aplicarArquivo(c, MIG);
      for (const sig of NOVAS) expect(await md5Fn(c, sig), sig).toBe(reg()[sig].depois);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade`)).n).toBe(1);
    });
  });

  it("a guarda recusa dependência com outro texto (e1b5_dep) e tabela de backup com outro formato", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN); // sem as 8: a ida roda de novo
      await semJwt(c, () => c.query(`CREATE OR REPLACE FUNCTION public._e1_atende_auto(_t1 jsonb, _bloco jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT '{}'::jsonb $$`));
      const f = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f?.msg).toMatch(/e1b5_dep: public\._e1_atende_auto/);
    });
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN);
      await semJwt(c, () => c.query(`ALTER TABLE public._bkp_e1_grade ADD COLUMN extra int`));
      const f = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f?.msg).toMatch(/e1b5_dep: public\._bkp_e1_grade ja existe com outro formato/);
    });
  });

  // ───────────────────────────────────────────── 2) a lista × o Passo 0 (cópia) ─────────────────────────────────────────────
  it.skipIf(TRAVA)("lista: recontagem = Passo 0 (G1 44, G2 44, G3 31, ZERO 86/30, FORRO 111, FORRO_SEM_PAR 44, BURACO 11, T1T2 3, PROG 156 + 4 que nascem do G3)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const its = (await c.query(`SELECT grupos, elegivel, efeitos FROM public._e1_correcao_lista()`)).rows as { grupos: string[]; elegivel: boolean; efeitos: Record<string, any> }[];
      const cards = (g: string) => its.filter((i) => i.grupos.includes(g)).length;
      const linhas = (g: string) => its.reduce((s, i) => s + Number(i.efeitos.linhas?.[g] ?? 0), 0);
      // contagem independente (as consultas do Passo 0, direto nas tabelas)
      const ind = await c.query(`
        WITH mg AS (SELECT g.modelo_id, coalesce(g.grade_total,0) AS tot,
                           coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value)='number'),0)::int AS soma
                      FROM public.modelo_grades g)
        SELECT count(*) FILTER (WHERE tot>0 AND soma>0 AND tot<>soma)::int g1, count(*) FILTER (WHERE tot=0 AND soma>0)::int g2, count(*) FILTER (WHERE tot>0 AND soma=0)::int g3,
               count(*) FILTER (WHERE tot=0 AND soma=0)::int zero, count(DISTINCT modelo_id) FILTER (WHERE tot=0 AND soma=0)::int zero_cards FROM mg`);
      expect(linhas("G1")).toBe(ind.rows[0].g1);
      expect(linhas("G2")).toBe(ind.rows[0].g2);
      expect(linhas("G3")).toBe(ind.rows[0].g3);
      expect(linhas("ZERO")).toBe(ind.rows[0].zero);
      expect(cards("ZERO")).toBe(ind.rows[0].zero_cards);
      // o retrato de 15/dez da cópia (os números do Passo 0)
      expect([linhas("G1"), linhas("G2"), linhas("G3"), linhas("ZERO"), cards("ZERO")]).toEqual([44, 44, 31, 86, 30]);
      expect([linhas("FORRO"), linhas("FORRO_SEM_PAR")]).toEqual([111, 44]);
      expect(cards("BURACO")).toBe(11);
      expect(cards("T1T2")).toBe(3);
      const prog = its.filter((i) => i.grupos.includes("PROG_RESTAURA") || i.grupos.includes("PROG_GRAVA"));
      const nasce = prog.filter((i) => i.efeitos.prog_nasce).length;
      expect(prog.length - nasce).toBe(156);
      expect(nasce).toBe(4);
      expect(its.filter((i) => i.efeitos.fica_sem_cores).length).toBe(9); // os 10 do Passo 0 incluem BRINCO LUMINA (revenda, linha 0/0, `nao_interno`; sem Tecido 1)
      expect(its.filter((i) => i.grupos.includes("SEM_CORES")).length).toBe(9);
      // SEM_PECAS (Ruling 40): cor do Tecido 1 SEM linha de grade nenhuma — contagem independente direto nas tabelas, e o retrato de 15/dez da cópia (13 cards, 18 cores, todos elegíveis)
      const sp = await c.query(`
        SELECT count(*)::int AS cores, count(DISTINCT mt.modelo_id)::int AS cards
          FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.modelos m ON m.id = mt.modelo_id
         WHERE mt.tipo = 'tecido' AND mt.numero = 1 AND coalesce(m.origem, 'interno') = 'interno'
           AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = mt.modelo_id AND g.variante_numero = mv.ordem)`);
      expect([cards("SEM_PECAS"), linhas("SEM_PECAS")]).toEqual([sp.rows[0].cards, sp.rows[0].cores]);
      expect([cards("SEM_PECAS"), linhas("SEM_PECAS")]).toEqual([13, 18]);
      expect(its.filter((i) => i.grupos.includes("SEM_PECAS") && !i.elegivel)).toEqual([]);
      // total da lista e cores que saem (todas as cores do Tecido 1 sem linha de total > 0: as de G2/ZERO e as SEM_PECAS)
      expect([its.length, its.filter((i) => i.elegivel).length]).toEqual([262, 185]);
      expect(its.filter((i) => i.elegivel).reduce((n, i) => n + Number(i.efeitos.cores_saem), 0)).toBe(147);
      // o Passo 0 conta BRINCO LUMINA (revenda) no ZERO: aparece na lista, fora da correção
      const lumi = (await lista(c)).filter((i) => i.motivo === "nao_interno" && i.grupos.includes("ZERO"));
      expect(lumi.length).toBe(1);
      expect(lumi[0].elegivel).toBe(false);
    });
  });

  it("o consulta supabase/consultas/e1_correcao_lista.sql é SÓ leitura, chama a função (não repete a conta) e o hash/n/array dele batem com _e1_correcao_hash", async () => {
    const sql = readFileSync(ROOT + "supabase/consultas/e1_correcao_lista.sql", "utf8");
    const semComentario = sql.split("\n").filter((l) => !l.trim().startsWith("--") && !l.trim().startsWith("\\")).join("\n");
    expect(semComentario).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|GRANT|REVOKE)\b/i);
    expect(semComentario).toContain("public._e1_correcao_lista()");
    expect(semComentario).not.toMatch(/modelo_grades|modelo_tecido/); // nenhuma conta própria: tudo vem da função
    await withTx(async (c) => {
      await prepara(c);
      const stmts = semComentario.split(";").map((x) => x.trim()).filter((x) => x && !/^(BEGIN READ ONLY|ROLLBACK)$/i.test(x));
      const saidas = [];
      for (const st of stmts) saidas.push(await c.query(st));
      const [hashR, arrayR] = [saidas[saidas.length - 2], saidas[saidas.length - 1]];
      const eleg = (await lista(c)).filter((i) => i.elegivel).map((i) => i.linha);
      const h = await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J(eleg)]);
      expect(hashR.rows[0]).toMatchObject({ hash_lista: h.h });
      expect(Number(hashR.rows[0].n)).toBe(eleg.length);
      const arr = JSON.parse(Object.values(arrayR.rows[0])[0] as string) as string[];
      expect([...arr].sort()).toEqual([...eleg].sort());
    });
  });

  it("a lista é determinística (2 chamadas = as mesmas linhas e o mesmo hash) e a linha = tenant|modelo|grupos|antes_md5", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const a = await lista(c);
      const b = await lista(c);
      expect(a.map((i) => i.linha)).toEqual(b.map((i) => i.linha));
      for (const i of a.slice(0, 20)) expect(i.linha).toBe(`${i.tenant_id}|${i.modelo_id}|${i.grupos.join(",")}|${i.antes_md5}`);
      const h = async (l: string[]) => (await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J(l)])).h;
      expect(await h(linhasOk(a))).toBe(await h([...linhasOk(b)].reverse())); // a ordem de chegada não muda o hash
      expect(await h(["a", "b"])).not.toBe(await h(["a", "c"]));
    });
  });

  it.skipIf(TRAVA)("BLUSA MARIENE não elegível: custo_fechado (D5) — e continua com os grupos que o Passo 0 viu", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const i = await itemDe(c, MARIENE);
      expect(i).toBeTruthy();
      expect(i!.elegivel).toBe(false);
      expect(i!.motivo).toBe("custo_fechado");
      expect(i!.grupos).toEqual(expect.arrayContaining(["G1", "T1T2"]));
    });
  });

  it.skipIf(TRAVA)("reprovados elegíveis com grupo REPROVADO (os 3 reprovados do G1+G2 do desenho entram na correção; o G3, novo, traz mais 3)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const its = await lista(c);
      const rep = (gs: string[]) => its.filter((i) => i.grupos.includes("REPROVADO") && i.elegivel && i.grupos.some((g) => gs.includes(g)));
      expect(rep(["G1", "G2"]).length).toBe(3);
      expect(rep(["G1", "G2", "G3"]).length).toBe(6);
      expect(its.filter((i) => i.grupos.length === 1 && i.grupos[0] === "REPROVADO")).toEqual([]); // reprovado sozinho não entra na lista
    });
  });

  it("motivos de não elegível (cada um sozinho): custo_fechado, lancado, enviado_cad, integrado (integravel ou integrado), nao_interno, renumerar_bloqueado (CAD cortado ou com CQ), BURACO_CAD_DIVERGE", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const mk = async (o: CardOpts, estado?: string) => {
        const m = await novoCard(c, o);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
        await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }]); // G1
        if (estado) await integra(c, m, estado);
        return m;
      };
      const casos: [string, string][] = [
        [await mk({ fechado: true }), "custo_fechado"],
        [await mk({ lancado: true }), "lancado"],
        [await mk({ enviadoCad: true }), "enviado_cad"],
        [await mk({}, "integrado"), "integrado"],
        [await mk({}, "integravel"), "integrado"],
        [await mk({ origem: "revenda" }), "nao_interno"],
      ];
      for (const [m, motivo] of casos) {
        const i = await itemDe(c, m);
        expect(i?.motivo, motivo).toBe(motivo);
        expect(i?.elegivel).toBe(false);
      }
      // card limpo: elegível
      const ok = await mk({});
      expect((await itemDe(c, ok))?.elegivel).toBe(true);
      // BURACO com o CAD já ENVIADO AO CORTE → renumerar_bloqueado; sem cortar → elegível
      const bur = await novoCard(c);
      await bloco(c, bur, fx, "tecido", 1, [["vA", 2, null], ["vV", 4, null]]);
      await semeia(c, bur, [{ v: 2, g: Q(5), t: 20 }, { v: 4, g: Q(5), t: 20 }]);
      await cadDe(c, bur, fx, [["vA", 2], ["vV", 4]], [[2, 20, Q(5)], [4, 20, Q(5)]], { corte: true });
      expect((await itemDe(c, bur))?.motivo).toBe("renumerar_bloqueado");
      // CAD com CQ (cq_variantes chaveado pelo número da cor) → renumerar_bloqueado
      const bur2 = await novoCard(c);
      await bloco(c, bur2, fx, "tecido", 1, [["vA", 2, null], ["vV", 4, null]]);
      await semeia(c, bur2, [{ v: 2, g: Q(5), t: 20 }, { v: 4, g: Q(5), t: 20 }]);
      const cad2 = await cadDe(c, bur2, fx, [["vA", 2], ["vV", 4]], [[2, 20, Q(5)], [4, 20, Q(5)]]);
      await semJwt(c, async () => {
        const cq = (await um<{ id: string }>(c, `INSERT INTO public.controle_qualidade (tenant_id, cad_id) VALUES ($1, $2) RETURNING id`, [T, cad2])).id;
        await c.query(`INSERT INTO public.cq_variantes (controle_qualidade_id, variante_numero, etapa, grades, grade_total) VALUES ($1, 2, 'pre', '{}'::jsonb, 20)`, [cq]);
      });
      expect((await itemDe(c, bur2))?.motivo).toBe("renumerar_bloqueado");
      // CAD sem Tecido 1 e o BOM com buraco → BURACO_CAD_DIVERGE (o CAD não tem por onde alinhar)
      const bur3 = await novoCard(c);
      await bloco(c, bur3, fx, "tecido", 1, [["vA", 2, null]]);
      await semeia(c, bur3, [{ v: 2, g: Q(5), t: 20 }]);
      await semJwt(c, () => c.query(`INSERT INTO public.cad (tenant_id, modelo_id, status_corte) VALUES ($1, $2, 'pendente')`, [T, bur3]));
      expect((await itemDe(c, bur3))?.motivo).toBe("BURACO_CAD_DIVERGE");
    });
  });

  // ───────────────────────────────────────────── 3) a correção em cards sintéticos ─────────────────────────────────────────────
  it("sem a GUC → confirmacao_ausente (rodar e desfazer); lista inválida e hash/n errados → lista_invalida / lista_mudou", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const sem = await tenta(c, () => c.query(`SELECT public._e1_correcao_rodar('[]'::jsonb, public._e1_correcao_hash('[]'::jsonb), 0)`));
      expect(sem?.msg).toMatch(/^confirmacao_ausente:/);
      const sem2 = await tenta(c, () => c.query(`SELECT public._e1_correcao_desfazer(NULL)`));
      expect(sem2?.msg).toMatch(/^confirmacao_ausente:/);
      await confirma(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }]);
      const i = (await itemDe(c, m))!;
      const antes = await fotoDe(c, m);
      const hh = (await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J([i.linha])])).h;
      expect((await tenta(c, () => roda(c, [i.linha], { hash: "0".repeat(32) })))?.msg).toMatch(/^lista_mudou:/);
      expect((await tenta(c, () => roda(c, [i.linha], { hash: hh, n: 2 })))?.msg).toMatch(/^lista_mudou:/);
      expect((await tenta(c, () => roda(c, [i.linha], { hash: null })))?.msg).toMatch(/^lista_mudou:/);
      expect((await tenta(c, () => roda(c, [i.linha, i.linha])))?.msg).toMatch(/^lista_invalida: linha repetida/);
      expect((await tenta(c, () => roda(c, ["lixo"])))?.msg).toMatch(/^lista_invalida: linha fora do formato/);
      expect((await tenta(c, () => roda(c, [i.linha, i.linha.replace(/\|[A-Z0-9_,]+\|/, "|G1,CAD|")])))?.msg).toMatch(/^lista_invalida: o mesmo card/);
      expect((await tenta(c, () => c.query(`SELECT public._e1_correcao_rodar('{"a":1}'::jsonb, 'x', 1)`)))?.msg).toMatch(/^lista_invalida:/);
      expect(await fotoDe(c, m)).toEqual(antes); // nada gravou
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade WHERE modelo_id = $1`, [m])).n).toBe(0);
    });
  });

  it("G1 (pç vale, tamanhos pela conta única), G3 (destrincha), linha boa INTOCADA (grade feita à mão fora da proporção fica) — e o backup guarda antes/depois", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null]]);
      await semeia(c, m, [
        { v: 1, g: Q(10), t: 50 }, // G1: pç 50, tamanhos somam 40
        { v: 2, g: {}, t: 40 }, // G3
        { v: 3, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, t: 91 }, // boa, fora da proporção (D2): intocada
      ]);
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["G1", "G3"]));
      expect(i.efeitos.linhas).toMatchObject({ G1: 1, G3: 1 });
      const r = await roda(c, [i.linha]);
      expect(r).toMatchObject({ corrigidos: 1, pulados: [], n: 1 });
      expect(await gradeCard(c, m)).toMatchObject({
        1: { t: 50, g: { "34|PPP": 13, "36|PP": 13, "38|P": 12, "40|M": 12 } },
        2: { t: 40, g: Q(10) },
        3: { t: 91, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 } },
      });
      const b = (await c.query(`SELECT linha, antes, depois, restaurado_em FROM public._bkp_e1_grade WHERE modelo_id = $1`, [m])).rows;
      expect(b).toHaveLength(1);
      expect(b[0].linha).toBe(i.linha);
      expect(b[0].restaurado_em).toBeNull();
      expect(b[0].antes.grades.map((g: any) => g.grade_total)).toEqual([50, 40, 91]);
      expect(b[0].depois).toEqual(await fotoDe(c, m));
      expect((await itemDe(c, m))?.grupos ?? []).not.toEqual(expect.arrayContaining(["G1"])); // depois: nada a corrigir
    });
  });

  it("G2, ZERO e cor SEM linha: a cor SAI do card (cor, linha, vínculo de OC) e as seguintes são renumeradas com a grade, a Programada e o CAD acompanhando A COR", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "branco", "preto"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["vB", "branco"], ["vP", "preto"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null], ["vB", 4, null], ["vP", 5, null]]);
      const prog = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
      await semeia(c, m, [
        { v: 1, g: Q(5), t: 20, prog: prog(7) },
        { v: 2, g: Q(2), t: 0 }, // G2: total 0 com tamanhos → sai
        { v: 3, g: {}, t: 0 }, // ZERO → sai
        { v: 4, g: Q(10), t: 40, prog: prog(11) },
        // v5 (preto): sem linha de grade nenhuma → SEM_PECAS: sai também (Ruling 40)
      ]);
      await cadDe(c, m, fx, [["vA", 1], ["vV", 2], ["vR", 3], ["vB", 4], ["vP", 5]], [[1, 20, Q(5)], [2, 8, Q(2)], [4, 40, Q(10)]]);
      await semJwt(c, async () => {
        // um vínculo de OC por cor do Tecido 1 (ordem = o número da cor): o da cor 2 sai junto, o da 4 vai para o 3
        const oc = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido (tenant_id) VALUES ($1) RETURNING id`, [T])).id;
        for (const [ord, vt] of [[2, "vV"], [4, "vB"]] as [number, string][]) {
          const it = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida) VALUES ($1, $2, $3, 10) RETURNING id`, [oc, fx.art, fx.vt[vt]])).id;
          await c.query(`INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m) VALUES ($1, $2, 'tecido', 1, $3, $4, $5, 10)`, [T, m, ord, fx.vt[vt], it]);
        }
      });
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["G2", "ZERO", "SEM_PECAS"]));
      expect(i.efeitos).toMatchObject({ cores_saem: 3, cores_sem_linha: 1, fica_sem_cores: false });
      expect(i.efeitos.linhas).toMatchObject({ G2: 1, ZERO: 1, SEM_PECAS: 1 });
      const r = await roda(c, [i.linha]);
      expect(r.pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vB", 2]]);
      const g = await gradeCard(c, m);
      expect(Object.keys(g).map(Number)).toEqual([1, 2]);
      expect(g[1]).toMatchObject({ t: 20, p: prog(7) });
      expect(g[2]).toMatchObject({ t: 40, g: Q(10), p: prog(11) }); // a Programada seguiu a COR (vB: 4 → 2)
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vB", 2]]); // o CAD acompanhou por cor (preto, sem linha, também saiu dele)
      expect(await gradeCad(c, m)).toEqual({ 1: 20, 2: 40 });
      const links = (await c.query(`SELECT ordem, variante_tecido_id AS vt FROM public.modelo_tecido_oc_links WHERE modelo_id = $1 ORDER BY ordem`, [m])).rows;
      expect(links.map((l) => [l.ordem, fx.nome[l.vt]])).toEqual([[2, "vB"]]);
    });
  });

  it("card que fica SEM nenhuma cor (D4, sem exceção): continua elegível, marcado fica_sem_cores / SEM_CORES, sai sem erro e a grade zera", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: {}, t: 0 }, { v: 2, g: Q(3), t: 0 }]);
      const i = (await itemDe(c, m))!;
      expect(i.elegivel).toBe(true);
      expect(i.efeitos.fica_sem_cores).toBe(true);
      expect(i.grupos).toEqual(expect.arrayContaining(["SEM_CORES", "G2", "ZERO"]));
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([]);
      expect(await gradeCard(c, m)).toEqual({});
    });
  });

  it("SEM_PECAS (Ruling 40): a cor SEM linha de grade nenhuma SAI do card como a do x — vínculo de OC, grade/Programada e CAD seguem por cor, o forro que só a atendia vai a 0 no plano; 2× = ja_corrigido; desfazer devolve byte a byte", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["fA", "azul", "forro"], ["fV", "verde", "forro"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null]]);
      await bloco(c, m, fx, "forro", 1, [["fA", 1, ["vA"]], ["fV", 2, ["vV"]]]); // fV só atende a verde (a cor sem peças)
      const prog = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
      await semeia(c, m, [
        { v: 1, g: Q(5), t: 20, prog: prog(7) },
        // v2 (verde): SEM linha de grade (0 pç que o Planejamento já podou) → SEM_PECAS
        { v: 3, g: Q(10), t: 40, prog: prog(11) },
      ]);
      await cadDe(c, m, fx, [["vA", 1], ["vV", 2], ["vR", 3]], [[1, 20, Q(5)], [3, 40, Q(10)]]);
      const { slot } = await vaga(c, m);
      await semJwt(c, async () => {
        // um vínculo de OC por cor (ordem = o número da cor): o da verde (2) sai junto, o da rosa (3) vai para o 2
        const oc = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido (tenant_id) VALUES ($1) RETURNING id`, [T])).id;
        for (const [ord, vt] of [[2, "vV"], [3, "vR"]] as [number, string][]) {
          const it = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida) VALUES ($1, $2, $3, 10) RETURNING id`, [oc, fx.art, fx.vt[vt]])).id;
          await c.query(`INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m) VALUES ($1, $2, 'tecido', 1, $3, $4, $5, 10)`, [T, m, ord, fx.vt[vt], it]);
        }
      });
      const i = (await itemDe(c, m))!;
      expect(i.elegivel).toBe(true);
      expect(i.grupos).toContain("SEM_PECAS");
      expect(i.grupos).not.toEqual(expect.arrayContaining(["G2"]));
      expect(i.grupos).not.toEqual(expect.arrayContaining(["ZERO"]));
      expect(i.efeitos).toMatchObject({ cores_saem: 1, cores_sem_linha: 1, fica_sem_cores: false, reserva_muda: true, custo_refeito: true });
      expect(i.efeitos.linhas.SEM_PECAS).toBe(1);
      const antes = await fotoDe(c, m);
      const plAntes = await planoSemId(c, slot);
      expect(plAntes.map((r) => [r.tipo, fx.nome[r.vt], r.t])).toEqual(expect.arrayContaining([["tecido", "vA", 20], ["tecido", "vR", 40]]));
      const r = await roda(c, [i.linha]);
      expect(r.pulados).toEqual([]);
      expect(r.corrigidos).toBe(1);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vR", 2]]);
      const g = await gradeCard(c, m);
      expect(Object.keys(g).map(Number)).toEqual([1, 2]);
      expect(g[1]).toMatchObject({ t: 20, p: prog(7) });
      expect(g[2]).toMatchObject({ t: 40, g: Q(10), p: prog(11) }); // a grade e a Programada seguiram a COR (rosa: 3 → 2)
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vR", 2]]); // o CAD (não enviado ao corte) acompanhou por cor, por variante_tecido_id
      expect(await gradeCad(c, m)).toEqual({ 1: 20, 2: 40 });
      const links = (await c.query(`SELECT ordem, variante_tecido_id AS vt FROM public.modelo_tecido_oc_links WHERE modelo_id = $1 ORDER BY ordem`, [m])).rows;
      expect(links.map((l) => [l.ordem, fx.nome[l.vt]])).toEqual([[2, "vR"]]);
      // o plano (cópia): T1 = card; o forro que só atendia a verde vai a 0
      const pl = await planoSemId(c, slot);
      expect(pl.filter((x) => x.tipo === "tecido" && Number(x.t ?? 0) > 0).map((x) => [fx.nome[x.vt], x.ordem, x.t])).toEqual([["vA", 1, 20], ["vR", 2, 40]]);
      for (const x of pl.filter((y) => y.tipo === "tecido" && fx.nome[y.vt] === "vV")) expect(Number(x.t ?? 0)).toBe(0); // a linha da cor que saiu fica no plano com 0 (a derivação do Salvar único, como no x)
      expect(pl.filter((x) => x.tipo === "forro").map((x) => [fx.nome[x.vt], Number(x.t ?? 0)])).toEqual(expect.arrayContaining([["fA", 20]]));
      for (const x of pl.filter((y) => y.tipo === "forro" && fx.nome[y.vt] === "fV")) expect(Number(x.t ?? 0)).toBe(0);
      // a lista de depois: o card já não tem grupo nenhum (coerente); rodar de novo = ja_corrigido
      expect(await itemDe(c, m)).toBeUndefined();
      const r2 = await roda(c, [i.linha]);
      expect(r2.corrigidos).toBe(0);
      expect(r2.pulados).toEqual([{ modelo_id: m, motivo: "ja_corrigido" }]);
      // desfazer devolve byte a byte (inclui a cor SEM_PECAS: a cor do BOM, o vínculo de OC, o CAD e o plano)
      expect(await desfaz(c, [m])).toEqual({ restaurados: 1, pulados: [] });
      expect(await fotoDe(c, m)).toEqual(antes);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vV", 2], ["vR", 3]]);
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vV", 2], ["vR", 3]]);
      expect(await planoSemId(c, slot)).toEqual(plAntes);
    });
  });

  it("card cujas cores são TODAS sem peças: elegível, SEM_PECAS + SEM_CORES, fica_sem_cores, sai sem erro; desfazer devolve a cor e o card byte a byte", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]); // nenhuma linha de grade
      const i = (await itemDe(c, m))!;
      expect(i.elegivel).toBe(true);
      expect(i.grupos).toEqual(expect.arrayContaining(["SEM_PECAS", "SEM_CORES"]));
      expect(i.efeitos).toMatchObject({ cores_saem: 2, cores_sem_linha: 2, fica_sem_cores: true });
      expect(i.efeitos.linhas.SEM_PECAS).toBe(2);
      const antes = await fotoDe(c, m);
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([]);
      expect(await gradeCard(c, m)).toEqual({});
      expect(await itemDe(c, m)).toBeUndefined();
      expect((await roda(c, [i.linha])).pulados).toEqual([{ modelo_id: m, motivo: "ja_corrigido" }]);
      expect(await desfaz(c, [m])).toEqual({ restaurados: 1, pulados: [] });
      expect(await fotoDe(c, m)).toEqual(antes);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vV", 2]]);
    });
  });

  it("BURACO: o Tecido 1 vira 1..n com a grade, o vínculo de OC e o CAD acompanhando a cor (BLUSA ROBYN: 2 e 4 → 1 e 2)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 2, null], ["vV", 4, null]]);
      await semeia(c, m, [{ v: 2, g: Q(27), t: 108 }, { v: 4, g: Q(27), t: 108 }]);
      await cadDe(c, m, fx, [["vA", 2], ["vV", 4]], [[2, 108, Q(27)], [4, 108, Q(27)]]);
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["BURACO"]));
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vV", 2]]);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 108 }, 2: { t: 108 } });
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vV", 2]]);
      expect(await gradeCad(c, m)).toEqual({ 1: 108, 2: 108 });
    });
  });

  it("CAD que divergiu do BOM (cor que saiu do BOM, cor que falta, número de outro): realinhado por COR antes de compactar, sem apagar a grade do CARD (os 4 cad_diverge da T2)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c", "d"], [["vA", "a"], ["vB", "b"], ["vC", "c"], ["vD", "d"]]);
      // BOM {1=A, 2=B, 4=C} (buraco); CAD {1=D (saiu do BOM), 2=A, 3=B, 4=X(sem cor no BOM: vD de novo? não: outra), 5=C} — numeração própria do CAD
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vB", 2, null], ["vC", 4, null]]);
      await semeia(c, m, [{ v: 1, g: Q(18), t: 72 }, { v: 2, g: Q(18), t: 72 }, { v: 4, g: Q(21), t: 84 }]);
      await cadDe(c, m, fx, [["vD", 1], ["vA", 2], ["vB", 3], ["vC", 5]], [[2, 72, Q(18)], [3, 72, Q(18)], [5, 84, Q(21)]]);
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["BURACO", "CAD"]));
      expect(i.motivo).toBeNull();
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vB", 2], ["vC", 3]]);
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vB", 2], ["vC", 3]]);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 72 }, 2: { t: 72 }, 3: { t: 84 } });
      expect(await gradeCad(c, m)).toEqual({ 1: 72, 2: 72, 3: 84 });
      // as quantidades do CAD (folhas/metragem) das cores que ficaram foram preservadas
      const q = (await c.query(`SELECT x.quantidade_folhas AS qf FROM public.cad cd JOIN public.cad_tecidos ct ON ct.cad_id = cd.id AND ct.numero = 1 JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE cd.modelo_id = $1 ORDER BY x.ordem`, [m])).rows.map((r) => r.qf);
      expect(q).toEqual([7, 7, 7]);
    });
  });

  it("CAD cuja cor falta (REGATA CLARA) ganha a cor com zeros; CAD sem linhas de grade fica sem linhas; CAD cortado não é tocado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["vA", "a"], ["vB", "b"], ["vC", "c"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vB", 2, null], ["vC", 3, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }, { v: 2, g: Q(5), t: 20 }, { v: 3, g: Q(5), t: 20 }]); // G1 na 1
      const cad = await cadDe(c, m, fx, [["vA", 1]], []);
      const i = (await itemDe(c, m))!;
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      expect(await t1Cad(c, m, fx)).toEqual([["vA", 1], ["vB", 2], ["vC", 3]]);
      expect(await gradeCad(c, m)).toEqual({}); // CAD sem linhas continua sem
      const q = (await c.query(`SELECT x.quantidade_folhas AS qf FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = $1 ORDER BY x.ordem`, [cad])).rows.map((r) => r.qf);
      expect(q).toEqual([7, 0, 0]);
      // CAD cortado: a correção de grade corrige o card e NÃO toca o CAD
      const m2 = await novoCard(c);
      await bloco(c, m2, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m2, [{ v: 1, g: Q(5), t: 24 }]);
      await cadDe(c, m2, fx, [["vA", 1]], [[1, 24, Q(5)]], { corte: true });
      const i2 = (await itemDe(c, m2))!;
      expect(i2.elegivel).toBe(true);
      const foto = (await fotoDe(c, m2)) as { cad: unknown };
      expect((await roda(c, [i2.linha])).pulados).toEqual([]);
      expect(await gradeCad(c, m2)).toEqual({ 1: 24 });
      expect(((await fotoDe(c, m2)) as { cad: unknown }).cad).toEqual(foto.cad);
      expect((await gradeCard(c, m2))[1].t).toBe(24);
    });
  });

  it("CAD: as cad_grades viram a cópia do card; a Grade Real segue quando era igual à planejada e fica quando a pessoa a digitou diferente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b"], [["vA", "a"], ["vB", "b"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vB", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // v1 = G1
      const cad = await cadDe(c, m, fx, [["vA", 1], ["vB", 2]], [[1, 50, Q(10)], [2, 20, Q(5)]]);
      await semJwt(c, () => c.query(`UPDATE public.cad_grades SET grades_reais = $2::jsonb, grade_total_real = 18 WHERE cad_id = $1 AND variante_numero = 2`, [cad, J(Q(4))]));
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["G1", "CAD"]));
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      const r = (await c.query(`SELECT variante_numero AS v, grade_total_planejada AS tp, grades_planejadas AS gp, grade_total_real AS tr, grades_reais AS gr FROM public.cad_grades WHERE cad_id = $1 ORDER BY 1`, [cad])).rows;
      expect(r[0]).toMatchObject({ v: 1, tp: 50, tr: 50 });
      expect(Object.values(r[0].gp as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(50);
      expect(r[0].gr).toEqual(r[0].gp); // a real seguiu a planejada
      expect(r[1]).toMatchObject({ v: 2, tp: 20, tr: 18, gr: Q(4) }); // a real digitada à mão ficou
    });
  });

  it("Programada POR COR: restaurada da foto mais recente com soma > 0 (mesma cor, mesmo que o número da foto seja outro); sem foto = a grade corrigida; só card com Ordem enviada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["vA", "a"], ["vB", "b"], ["vC", "c"]]);
      const pr = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vB", 2, null], ["vC", 3, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(5), t: 20 }, { v: 3, g: Q(5), t: 20 }]);
      // foto antiga: B era a cor 1 (Programada 9) e A a cor 3 (Programada 8); C não tem Programada na foto; foto MAIS NOVA: A com Programada 0 (soma 0 não vale) e B com 6 (a mais recente com soma > 0 vence)
      await snapshot(c, m, fx, [["vB", 1], ["vC", 2], ["vA", 3]], [[1, 20, pr(9)], [2, 20, null], [3, 20, pr(8)]], "now() - interval '2 days'");
      await snapshot(c, m, fx, [["vA", 1], ["vB", 2]], [[1, 20, pr(0)], [2, 20, pr(6)]], "now() - interval '1 day'");
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["PROG_RESTAURA", "PROG_GRAVA"]));
      expect(i.efeitos.linhas.PROG_RESTAURA).toBe(2);
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      const g = await gradeCard(c, m);
      expect(g[1].p).toEqual(pr(8)); // vA: a foto de 2 dias (a de 1 dia tem soma 0)
      expect(g[2].p).toEqual(pr(6)); // vB: a foto de 1 dia
      expect(g[3].p).toEqual(Q(5)); // vC sem foto: a grade corrigida
      // sem Ordem enviada: nada de Programada
      const m2 = await novoCard(c, { oc: false });
      await bloco(c, m2, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m2, [{ v: 1, g: Q(5), t: 24 }]);
      const i2 = (await itemDe(c, m2))!;
      expect(i2.grupos.some((x) => x.startsWith("PROG"))).toBe(false);
      await roda(c, [i2.linha]);
      expect((await gradeCard(c, m2))[1].p).toBeNull();
    });
  });

  it("card G3 com Ordem enviada e sem Programada: a 1ª grade COM TAMANHOS nasce da correção e guarda a meta (D6; efeitos.prog_nasce)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a"], [["vA", "a"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: {}, t: 40 }]);
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["G3", "PROG_GRAVA"]));
      expect(i.efeitos.prog_nasce).toBe(true);
      await roda(c, [i.linha]);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 40, g: Q(10), p: Q(10) } });
    });
  });

  it("linha de grade ÓRFÃ (número sem cor no Tecido 1): casada pela cor da foto mais recente do BOM; sem foto = sai e é relatada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["vA", "a"], ["vB", "b"], ["vC", "c"]]);
      // BOM: A=1, B=2 (a grade da cor C era a 3 numa foto antiga em que C era a cor 3; C voltou a ser a 5? não: C nem está no BOM; a grade 3 pertence a B segundo a foto)
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vB", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 3, g: Q(10), t: 40 }, { v: 7, g: Q(2), t: 8 }]);
      await snapshot(c, m, fx, [["vA", 1], ["vC", 2], ["vB", 3]], [[1, 20, null], [3, 40, null]]);
      const i = (await itemDe(c, m))!;
      const r = await roda(c, [i.linha]);
      expect(r.pulados).toEqual([]);
      expect(r.detalhes[0]).toMatchObject({ orfas_casadas: 1, orfas_saem: [7] });
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 20 }, 2: { t: 40 } }); // a 3 (cor B pela foto) foi para o número 2 de B; a 7 (sem cor na foto) saiu
      expect(Object.keys(await gradeCard(c, m))).toEqual(["1", "2"]);
    });
  });

  it("forro/Tecido 2: a ligação resolvida pela cor base é gravada (FORRO); sem par (FORRO_SEM_PAR) NÃO é ligada; a lista à mão fica; a cópia do plano é derivada (T1 = card)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["fA", "azul", "forro"], ["fR", "rosa", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await bloco(c, m, fx, "forro", 1, [["fA", 1, null], ["fR", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }, { v: 2, g: Q(5), t: 20 }]); // G1 só para entrar
      await vaga(c, m);
      const i = (await itemDe(c, m))!;
      expect(i.grupos).toEqual(expect.arrayContaining(["FORRO", "FORRO_SEM_PAR"]));
      expect(i.efeitos.linhas).toMatchObject({ FORRO: 1, FORRO_SEM_PAR: 1 });
      expect((await roda(c, [i.linha])).pulados).toEqual([]);
      const lig = (await c.query(`SELECT mtv.variante_tecido_id AS vt, mtv.complementa_variante_ids AS comp FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro' ORDER BY mtv.ordem`, [m])).rows;
      expect(lig.map((l) => [fx.nome[l.vt], (l.comp as string[] | null)?.map((id) => fx.nome[id]) ?? null])).toEqual([["fA", ["vA"]], ["fR", null]]);
      // a cópia do plano: T1 = card (pç e tamanhos), o forro = a soma das cores que atende
      const pl = (await c.query(`SELECT pm.tipo, pm.numero, pv.variante_tecido_id AS vt, pv.grade_total AS t FROM public.plan_tecido_slots s JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id WHERE s.modelo_id = $1 ORDER BY pm.tipo, pm.numero, pv.ordem`, [m])).rows;
      expect(pl.map((r) => [r.tipo, fx.nome[r.vt], r.t])).toEqual(expect.arrayContaining([["tecido", "vA", 24], ["tecido", "vV", 20], ["forro", "fA", 24]]));
    });
  });

  it("card MEXIDO depois da aprovação → pulado `mudou_desde_aprovacao` (intocado); card tirado da lista → `fora_da_lista`; já no backup → `ja_corrigido`", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a"], [["vA", "a"]]);
      const mk = async () => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
        await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }]);
        return m;
      };
      const [m1, m2, m3] = [await mk(), await mk(), await mk()];
      const ls = [(await itemDe(c, m1))!, (await itemDe(c, m2))!, (await itemDe(c, m3))!];
      // m1: alguém mexe na grade depois da aprovação; m2: alguém conserta à mão (some da lista)
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelo_grades SET grade_total = 30 WHERE modelo_id = $1`, [m1]); // continua G1 (30 x 20), com outro md5
        await c.query(`UPDATE public.modelo_grades SET grade_total = 20 WHERE modelo_id = $1`, [m2]); // coerente: sai da lista
      });
      const antes1 = await fotoDe(c, m1);
      const r = await roda(c, ls.map((i) => i.linha));
      const pul = Object.fromEntries(r.pulados.map((p) => [p.modelo_id, p.motivo]));
      expect(pul[m1]).toBe("mudou_desde_aprovacao");
      expect(pul[m2]).toBe("fora_da_lista");
      expect(r.corrigidos).toBe(1);
      expect(await fotoDe(c, m1)).toEqual(antes1);
      // 2ª rodada com a MESMA lista: m3 já está no backup → ja_corrigido (e os outros continuam como estavam)
      const r2 = await roda(c, ls.map((i) => i.linha));
      expect(Object.fromEntries(r2.pulados.map((p) => [p.modelo_id, p.motivo]))[m3]).toBe("ja_corrigido");
      expect(r2.corrigidos).toBe(0);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade WHERE modelo_id = $1`, [m3])).n).toBe(1);
    });
  });

  it("aprovado que deixou de ser elegível (lançado depois) → o motivo da lista; falha de UM card (Tecido 1 com ordem repetida) desfaz só ele: `falhou:` e os outros seguem", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b"], [["vA", "a"], ["vB", "b"]]);
      const mk = async () => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
        await semeia(c, m, [{ v: 1, g: Q(5), t: 24 }]);
        return m;
      };
      const [m1, m2] = [await mk(), await mk()];
      const m3 = await novoCard(c);
      await bloco(c, m3, fx, "tecido", 1, [["vA", 1, null], ["vB", 1, null]]); // ordem repetida: a compactação recusa (ordem_duplicada)
      await semeia(c, m3, [{ v: 1, g: Q(5), t: 24 }]);
      const ls = [(await itemDe(c, m1))!, (await itemDe(c, m2))!, (await itemDe(c, m3))!];
      expect(ls[2].elegivel).toBe(true);
      await semJwt(c, () => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [m1])); // como postgres (sem JWT) o gatilho B1 deixa
      const antes3 = await fotoDe(c, m3);
      const r = await roda(c, ls.map((i) => i.linha));
      const pul = Object.fromEntries(r.pulados.map((p) => [p.modelo_id, p.motivo]));
      expect(pul[m1]).toBe("lancado");
      expect(pul[m3]).toMatch(/^falhou: renumerar_bloqueado: ordem_duplicada/);
      expect(r.corrigidos).toBe(1);
      expect((await gradeCard(c, m2))[1].g).toEqual(Q(6)); // a que ficou foi corrigida
      expect(await fotoDe(c, m3)).toEqual(antes3); // o card que falhou voltou inteiro
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade WHERE modelo_id = ANY($1::uuid[])`, [[m1, m3]])).n).toBe(0); // e sem backup
    });
  });

  it("a cópia do plano NÃO entra no antes_md5 nem no guarda do desfazer: um Salvar do Plan. Tecido (linhas do plano apagadas e regravadas com id novo) não faz o card ser pulado; o plano volta do backup", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // G1 na 1
      const v = await vaga(c, m);
      const i0 = (await itemDe(c, m))!;
      const plano0 = await planoSemId(c, v.slot);
      const ids0 = (await c.query(`SELECT array_agg(id ORDER BY id) AS a FROM public.plan_tecido_materiais WHERE slot_id = $1`, [v.slot])).rows[0].a;
      await churnPlano(c, v.slot);
      expect((await c.query(`SELECT array_agg(id ORDER BY id) AS a FROM public.plan_tecido_materiais WHERE slot_id = $1`, [v.slot])).rows[0].a).not.toEqual(ids0); // os ids mudaram
      const i1 = (await itemDe(c, m))!;
      expect(i1.antes_md5).toBe(i0.antes_md5); // ... e o antes_md5 não
      expect(i1.linha).toBe(i0.linha);
      const r = await roda(c, [i0.linha]); // a linha aprovada ANTES do Salvar do plano ainda vale
      expect(r).toMatchObject({ corrigidos: 1, pulados: [] });
      await churnPlano(c, v.slot); // outro Salvar do Plan. Tecido DEPOIS da correção
      const d = await desfaz(c, [m]);
      expect(d).toEqual({ restaurados: 1, pulados: [] }); // o desfazer não pula por causa do id novo do plano
      expect(await planoSemId(c, v.slot)).toEqual(plano0); // o plano de ANTES voltou (conteúdo)
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 50, g: Q(10) } }); // e o card
    });
  });

  // ───────────────────────────────────────────── 4) desfazer ─────────────────────────────────────────────
  it("desfazer devolve byte a byte o antes (grade+Programada, BOM, vínculos de OC, CAD, cópia do plano) e marca restaurado_em; 2ª chamada = nada; card mexido depois = pulado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "branco"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["fA", "azul", "forro"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 4, null]]);
      await bloco(c, m, fx, "forro", 1, [["fA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: {}, t: 0 }, { v: 4, g: Q(5), t: 20 }]);
      await cadDe(c, m, fx, [["vA", 1], ["vV", 2], ["vR", 4]], [[1, 50, Q(10)], [4, 20, Q(5)]]);
      await vaga(c, m);
      // um 2º card que NÃO entra na lista aprovada: o desfazer com a lista dele não toca o 1º
      const m2 = await novoCard(c);
      await bloco(c, m2, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m2, [{ v: 1, g: Q(5), t: 24 }]);
      const i = (await itemDe(c, m))!;
      const i2 = (await itemDe(c, m2))!;
      const antes = await fotoDe(c, m);
      const antes2 = await fotoDe(c, m2);
      expect((await roda(c, [i.linha, i2.linha])).corrigidos).toBe(2);
      expect(await fotoDe(c, m)).not.toEqual(antes);
      const d = await desfaz(c, [m]);
      expect(d).toEqual({ restaurados: 1, pulados: [] });
      expect(await fotoDe(c, m)).toEqual(antes);
      expect(await fotoDe(c, m2)).not.toEqual(antes2); // o outro não foi devolvido
      expect((await c.query(`SELECT modelo_id, restaurado_em IS NOT NULL AS r FROM public._bkp_e1_grade WHERE modelo_id = ANY($1::uuid[]) ORDER BY modelo_id`, [[m, m2]])).rows.map((x) => [x.modelo_id === m, x.r]).sort()).toEqual([[false, false], [true, true]]);
      expect(await desfaz(c, [m])).toEqual({ restaurados: 0, pulados: [] });
      // m2 mexido depois da correção → não devolve (o trabalho de ninguém se perde)
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = 5 WHERE modelo_id = $1`, [m2, J({ "34|PPP": 5 })]));
      expect(await desfaz(c, null)).toEqual({ restaurados: 0, pulados: [{ modelo_id: m2, motivo: "mudou_depois_da_correcao" }] });
      // depois de desfeito, a MESMA linha de antes volta a ser corrigível (o backup devolvido não conta como `ja_corrigido`)
      const r = await roda(c, [i.linha]);
      expect(r.corrigidos).toBe(1);
    });
  });

  // ───────────────────────────────────────────── Rodada de ajuste 1 (revisão do Opus): fuso, desfazer reconfere, kanban_pode_regredir, plano ─────────────────────────────────────────────
  it("I1 fuso: foto, antes_md5, lista e hash são IDÊNTICOS com a sessão em UTC e em America/Sao_Paulo; aprovado num fuso e rodado/desfeito no outro corrige (nada pula calado)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // G1
      await cadDe(c, m, fx, [["vA", 1], ["vV", 2]], [[1, 50, Q(10)], [2, 20, Q(5)]]);
      await vaga(c, m);
      const leitura = async (tz: string) => {
        await c.query(`SET LOCAL timezone = '${tz}'`);
        expect((await um<{ t: string }>(c, `SELECT current_setting('timezone') AS t`)).t).toBe(tz);
        const todos = await lista(c);
        const eleg = todos.filter((i) => i.elegivel).map((i) => i.linha);
        return {
          foto: await fotoDe(c, m),
          item: await itemDe(c, m),
          linhas: todos.map((i) => [i.modelo_id, i.antes_md5, i.linha]),
          hash: (await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J(eleg)])).h,
        };
      };
      const utc = await leitura("UTC");
      const sp = await leitura("America/Sao_Paulo");
      expect(sp.foto).toEqual(utc.foto); // ... e a foto em si (timestamptz sai sempre em +00:00)
      expect(JSON.stringify(utc.foto)).toMatch(/\+00:00/);
      expect(sp.item?.antes_md5).toBe(utc.item?.antes_md5);
      expect(sp.linhas).toEqual(utc.linhas);
      expect(sp.hash).toBe(utc.hash);
      // aprovado em UTC, rodado em São Paulo: corrige (o antes_md5 bate); desfeito de volta em UTC: restaura (a foto de depois bate)
      await c.query(`SET LOCAL timezone = 'UTC'`);
      const linha = (await itemDe(c, m))!.linha;
      await c.query(`SET LOCAL timezone = 'America/Sao_Paulo'`);
      const r = await roda(c, [linha]);
      expect(r).toMatchObject({ corrigidos: 1, pulados: [] });
      await c.query(`SET LOCAL timezone = 'UTC'`);
      expect(await desfaz(c, [m])).toEqual({ restaurados: 1, pulados: [] });
      // e o inverso: aprovado em São Paulo, rodado em UTC; desfeito em São Paulo
      await c.query(`SET LOCAL timezone = 'America/Sao_Paulo'`);
      const linha2 = (await itemDe(c, m))!.linha;
      expect(linha2).toBe(linha);
      await c.query(`SET LOCAL timezone = 'UTC'`);
      expect((await roda(c, [linha2])).corrigidos).toBe(1);
      await c.query(`SET LOCAL timezone = 'America/Sao_Paulo'`);
      expect(await desfaz(c, [m])).toEqual({ restaurados: 1, pulados: [] });
    });
  });

  it("I2 desfazer reconfere a elegibilidade: card que DEPOIS da correção ganhou custo fechado / lançamento / enviado_cad / integração / origem não interna NÃO é reescrito (`<motivo>_depois`), segue no backup e volta quando o portão abre", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const mk = async () => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
        await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // G1
        return m;
      };
      const portoes: [string, string, (m: string) => Promise<unknown>, (m: string) => Promise<unknown>][] = [
        ["custo_fechado_depois", await mk(), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'teste' WHERE id = $1`, [m])), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET custo_fechado_em = NULL, custo_fechado_por_nome = NULL WHERE id = $1`, [m]))],
        ["lancado_depois", await mk(), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [m])), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET lancado = false WHERE id = $1`, [m]))],
        ["enviado_cad_depois", await mk(), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET enviado_cad = true WHERE id = $1`, [m])), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET enviado_cad = false WHERE id = $1`, [m]))],
        ["integrado_depois", await mk(), (m) => integra(c, m, "integravel"), (m) => semJwt(c, () => c.query(`DELETE FROM public.integracao_produtos WHERE modelo_id = $1`, [m]))],
        ["nao_interno_depois", await mk(), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET origem = 'revenda' WHERE id = $1`, [m])), (m) => semJwt(c, () => c.query(`UPDATE public.modelos SET origem = 'interno' WHERE id = $1`, [m]))],
      ];
      const livre = await mk(); // sem portão: volta de primeira
      const ids = [...portoes.map((p) => p[1]), livre];
      const its = await Promise.all(ids.map((m) => itemDe(c, m)));
      expect((await roda(c, its.map((i) => i!.linha))).corrigidos).toBe(ids.length);
      const depois = await Promise.all(ids.map((m) => fotoDe(c, m)));
      for (const [, m, fecha] of portoes) await fecha(m);
      const d = await desfaz(c, ids);
      expect(d.restaurados).toBe(1); // so o livre
      expect([...d.pulados].sort((a, b) => a.motivo.localeCompare(b.motivo))).toEqual(
        portoes.map(([motivo, m]) => ({ modelo_id: m, motivo })).sort((a, b) => a.motivo.localeCompare(b.motivo)),
      );
      // os 5 NAO foram tocados (a foto de agora = a de depois da correcao) e continuam no backup sem restaurado_em
      for (const [i, m] of ids.slice(0, 5).entries()) expect(await fotoDe(c, m), portoes[i][0]).toEqual(depois[i]);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade WHERE modelo_id = ANY($1::uuid[]) AND restaurado_em IS NULL`, [ids.slice(0, 5)])).n).toBe(5);
      // o portão abre → o desfazer devolve
      for (const [, m, , abre] of portoes) await abre(m);
      expect(await desfaz(c, ids)).toEqual({ restaurados: 5, pulados: [] });
    });
  });

  it("I3 kanban_pode_regredir (só leitura): true no kanban MANUAL com CAD não cortado cuja Real = Planejada e coluna com requisito; false no automático, sem CAD, com CAD cortado, com a Real digitada diferente ou loja sem requisitos; entra na linha canônica e o hash muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const mk = async (cad: "igual" | "nenhum" | "corte" | "real_diferente") => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
        await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // G1 (total <> soma na linha 1)
        if (cad !== "nenhum") {
          await cadDe(c, m, fx, [["vA", 1], ["vV", 2]], [[1, 50, Q(10)], [2, 20, Q(5)]], { corte: cad === "corte" });
          if (cad === "real_diferente") await semJwt(c, () => c.query(`UPDATE public.cad_grades SET grades_reais = $2::jsonb, grade_total_real = 44 WHERE cad_id = (SELECT id FROM public.cad WHERE modelo_id = $1)`, [m, J(Q(11))]));
        }
        await naColuna(c, m, "em_negociacao");
        return m;
      };
      const reqs0 = (await um<{ r: unknown }>(c, `SELECT kanban_requisitos AS r FROM public.tenant_config WHERE tenant_id = $1`, [T])).r;
      const casos = { igual: await mk("igual"), nenhum: await mk("nenhum"), corte: await mk("corte"), real_diferente: await mk("real_diferente") };
      const flag = async (m: string) => (await itemDe(c, m))!;
      // loja AUTOMATICA (o motor recalcula a coluna): nunca
      await kanbanLoja(c, true);
      for (const m of Object.values(casos)) expect((await flag(m)).efeitos.kanban_pode_regredir, "automatico").toBe(false);
      // loja MANUAL com requisitos: so o card com CAD nao cortado e Real = Planejada
      await kanbanLoja(c, false, reqs0);
      const r = { igual: await flag(casos.igual), nenhum: await flag(casos.nenhum), corte: await flag(casos.corte), real_diferente: await flag(casos.real_diferente) };
      expect(r.igual.efeitos.kanban_pode_regredir).toBe(true);
      expect(r.igual.grupos).toContain("KANBAN_REGREDIR");
      expect(r.igual.linha.split("|")[2].split(",")).toContain("KANBAN_REGREDIR"); // entra na linha canônica (e no hash)
      expect(r.nenhum.efeitos.kanban_pode_regredir).toBe(false);
      expect(r.corte.efeitos.kanban_pode_regredir).toBe(false);
      expect(r.real_diferente.efeitos.kanban_pode_regredir).toBe(false);
      for (const k of ["nenhum", "corte", "real_diferente"] as const) expect(r[k].grupos, k).not.toContain("KANBAN_REGREDIR");
      // loja manual SEM requisitos configurados: nada a regredir
      await kanbanLoja(c, false, {});
      expect((await flag(casos.igual)).efeitos.kanban_pode_regredir).toBe(false);
      await kanbanLoja(c, false, reqs0);
      // o card so tem um grupo a mais na linha: a lista aprovada num estado NAO vale no outro (o card e pulado `mudou_desde_aprovacao`, nunca corrigido sem o aviso)
      const linhaManual = (await flag(casos.igual)).linha;
      expect(linhaManual).toBe(r.igual.linha);
      await kanbanLoja(c, true);
      expect((await flag(casos.igual)).linha).not.toBe(linhaManual);
      expect((await roda(c, [linhaManual])).pulados).toEqual([{ modelo_id: casos.igual, motivo: "mudou_desde_aprovacao" }]);
      // o aviso procede: no manual a correcao RECUA o card (o UPDATE de grades_reais de cad_grades dispara o regredir) e marca revisao_pendente.kanban; o desfazer NAO devolve a coluna
      await kanbanLoja(c, false, reqs0);
      expect((await roda(c, [linhaManual])).corrigidos).toBe(1);
      const apos = await um<{ s: string; k: string | null }>(c, `SELECT status_desenvolvimento AS s, revisao_pendente ->> 'kanban' AS k FROM public.modelos WHERE id = $1`, [casos.igual]);
      expect(apos).toEqual({ s: "desenho_tecnico", k: "true" });
      expect((await desfaz(c, [casos.igual])).restaurados).toBe(1);
      expect((await um<{ s: string }>(c, `SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1`, [casos.igual])).s).toBe("desenho_tecnico"); // a coluna NAO volta
    });
  });

  it("I4 desfazer compara o CONTEÚDO do plano com o `depois`: plano editado depois da correção → pula o card INTEIRO `plano_mudou_depois` (nada restaurado nele); só id novo = restaura; o outro card volta", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const mk = async () => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
        await semeia(c, m, [{ v: 1, g: Q(10), t: 50 }, { v: 2, g: Q(5), t: 20 }]); // G1
        const v = await vaga(c, m);
        return { m, slot: v.slot, antes: await fotoDe(c, m) };
      };
      const a = await mk();
      const b = await mk();
      const ia = (await itemDe(c, a.m))!;
      const ib = (await itemDe(c, b.m))!;
      expect((await roda(c, [ia.linha, ib.linha])).corrigidos).toBe(2);
      const depoisA = await fotoDe(c, a.m);
      // uma edicao so-do-plano do card A depois da correcao (a cor 1 do Tecido 1 marcada "nao usada")
      await semJwt(c, () => c.query(`UPDATE public.plan_tecido_variantes SET oculta = true WHERE id = (SELECT pv.id FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
                                       WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 1 ORDER BY pv.ordem LIMIT 1)`, [a.slot]));
      const planoEditado = await planoSemId(c, a.slot);
      const d = await desfaz(c, [a.m, b.m]);
      expect(d).toEqual({ restaurados: 1, pulados: [{ modelo_id: a.m, motivo: "plano_mudou_depois" }] });
      expect(await fotoDe(c, b.m)).toEqual(b.antes); // o outro voltou inteiro
      const semPlano = (f: unknown) => { const { plano: _p, ...resto } = f as Record<string, unknown>; return resto; };
      expect(semPlano(await fotoDe(c, a.m))).toEqual(semPlano(depoisA)); // o card A ficou como estava: NADA restaurado (nem grade, nem BOM, nem CAD)
      expect(await planoSemId(c, a.slot)).toEqual(planoEditado); // a edicao do usuario no plano segue la
      expect((await c.query(`SELECT modelo_id, restaurado_em IS NOT NULL AS r FROM public._bkp_e1_grade WHERE modelo_id = ANY($1::uuid[])`, [[a.m, b.m]])).rows.map((x) => [x.modelo_id === a.m, x.r]).sort()).toEqual([[false, true], [true, false]]);
      // desfeita a edicao (o conteudo volta a ser o de depois): o desfazer devolve o A tambem (id novo do plano nao conta)
      await semJwt(c, () => c.query(`UPDATE public.plan_tecido_variantes SET oculta = false WHERE material_id IN (SELECT id FROM public.plan_tecido_materiais WHERE slot_id = $1)`, [a.slot]));
      await churnPlano(c, a.slot);
      expect(await desfaz(c, [a.m])).toEqual({ restaurados: 1, pulados: [] });
      expect(await fotoDe(c, a.m)).toEqual(a.antes);
    });
  });

  // ───────────────────────────────────────────── 5) os dados REAIS da cópia: a rodada inteira ─────────────────────────────────────────────
  it.skipIf(TRAVA)("rodada inteira na cópia (todos os elegíveis): 0 pulado, 0 linha com total ≠ Σ, 0 buraco, 0 T1T2, plano = card, ROBYN 1 e 2, os 4 cad_diverge compactam; a Programada nasce em todo card com peças", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const its = await lista(c);
      const eleg = its.filter((i) => i.elegivel);
      expect(eleg.length).toBeGreaterThan(100);
      const ids = eleg.map((i) => i.modelo_id);
      const nCores = async () => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id WHERE mt.modelo_id = ANY($1::uuid[]) AND mt.tipo = 'tecido' AND mt.numero = 1`, [ids])).n;
      const coresAntes = await nCores();
      const r = await roda(c, eleg.map((i) => i.linha));
      expect(r.pulados).toEqual([]);
      expect(r.corrigidos).toBe(eleg.length);
      expect(coresAntes - (await nCores())).toBe(147); // as cores que saem: 129 de G2/ZERO + 18 SEM_PECAS (Ruling 40)
      // 0 linha com total ≠ soma nos cards corrigidos
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelo_grades g WHERE g.modelo_id = ANY($1::uuid[])
          AND coalesce(g.grade_total,0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value)='number'),0)::int`, [ids])).n).toBe(0);
      // 0 buraco no Tecido 1
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM (SELECT mt.modelo_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id
          WHERE mt.modelo_id = ANY($1::uuid[]) AND mt.tipo = 'tecido' AND mt.numero = 1 GROUP BY mt.modelo_id HAVING min(mv.ordem) <> 1 OR max(mv.ordem) <> count(*) OR count(*) <> count(DISTINCT mv.ordem)) x`, [ids])).n).toBe(0);
      // a lista de depois: nenhum elegível com G1/G2/G3/ZERO/BURACO/T1T2/SEM_CORES/CAD
      const depois = (await lista(c)).filter((i) => i.elegivel);
      for (const g of ["G1", "G2", "G3", "ZERO", "SEM_PECAS", "BURACO", "T1T2", "SEM_CORES", "CAD", "PROG_RESTAURA", "PROG_GRAVA"]) expect(depois.filter((i) => i.grupos.includes(g)), g).toEqual([]);
      // 0 T1T2 e a cópia do plano = o card (Tecido 1: pç e tamanhos de cada cor com card)
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.plan_tecido_slots s
          JOIN public.plan_tecido_materiais p1 ON p1.slot_id = s.id AND p1.tipo = 'tecido' AND p1.numero = 1
          JOIN public.modelo_tecidos b1 ON b1.modelo_id = s.modelo_id AND b1.tipo = 'tecido' AND b1.numero = 1
         WHERE s.modelo_id = ANY($1::uuid[]) AND p1.artigo_id IS DISTINCT FROM b1.artigo_id`, [ids])).n).toBe(0);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.plan_tecido_slots s
          JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
          JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id AND pv.variante_tecido_id IS NOT NULL
          JOIN public.modelo_tecidos mt ON mt.modelo_id = s.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1
          JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id AND mv.variante_tecido_id = pv.variante_tecido_id
          LEFT JOIN public.modelo_grades g ON g.modelo_id = s.modelo_id AND g.variante_numero = mv.ordem
         WHERE s.modelo_id = ANY($1::uuid[]) AND NOT pv.oculta
           AND (pv.grade_total <> coalesce(g.grade_total, 0) OR pv.grades IS DISTINCT FROM coalesce(g.grades, '{}'::jsonb))`, [ids])).n).toBe(0);
      // BLUSA ROBYN (cores 2 e 4): vira 1 e 2 com a grade
      const rob = await c.query(`SELECT m.id, (SELECT array_agg(mv.ordem ORDER BY mv.ordem) FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id WHERE mt.modelo_id = m.id AND mt.tipo='tecido' AND mt.numero=1) t1,
          (SELECT array_agg(g.variante_numero||':'||g.grade_total ORDER BY g.variante_numero) FROM public.modelo_grades g WHERE g.modelo_id = m.id) gr FROM public.modelos m WHERE m.nome = 'BLUSA ROBYN' AND m.tenant_id <> $1`, [T]);
      if (rob.rows.length) expect(rob.rows.map((x) => [x.t1, x.gr])).toEqual(expect.arrayContaining([[[1, 2], ["1:108", "2:108"]]]));
      // os 4 CADs que divergiam (07e816d6, 163ba44b, 40b8806e, b8cab309): BOM = CAD por cor e número
      const cad4 = await c.query(`SELECT m.id::text AS id,
          (SELECT jsonb_agg(jsonb_build_array(mv.variante_tecido_id, mv.ordem) ORDER BY mv.ordem) FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id WHERE mt.modelo_id = m.id AND mt.tipo='tecido' AND mt.numero=1) bom,
          (SELECT jsonb_agg(jsonb_build_array(x.variante_tecido_id, x.ordem) ORDER BY x.ordem) FROM public.cad cd JOIN public.cad_tecidos ct ON ct.cad_id = cd.id AND ct.tipo='tecido' AND ct.numero=1 JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE cd.modelo_id = m.id) cad
        FROM public.modelos m WHERE m.id::text ~ '^(07e816d6|163ba44b|40b8806e|b8cab309)'`);
      for (const x of cad4.rows) expect(x.cad, x.id).toEqual(x.bom);
      // Programada: todo card com Ordem e peças, nos elegíveis, tem Programada em linha com peças
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelo_grades g JOIN public.modelos m ON m.id = g.modelo_id
          WHERE g.modelo_id = ANY($1::uuid[]) AND m.ordem_criacao_enviada AND coalesce(g.grade_total,0) > 0 AND (g.grades_programada IS NULL OR g.grades_programada = '{}'::jsonb)`, [ids])).n).toBe(0);
      // a restauração: toda linha restaurável (PROG_RESTAURA) saiu com a Programada da foto, não com a grade
      const cont = eleg.reduce((s, i) => s + Number(i.efeitos.linhas.PROG_RESTAURA ?? 0), 0);
      expect(cont).toBeGreaterThan(50);
      expect(r.detalhes.reduce((s, d) => s + Number(d.prog_restauradas ?? 0), 0)).toBeGreaterThan(50);
      // os travados NÃO foram tocados: MARIENE e os enviados à Explosão
      expect((await itemDe(c, MARIENE))?.motivo).toBe("custo_fechado");
    });
  }, 240_000);

  it.skipIf(TRAVA)("rodar 2× na cópia inteira: a 2ª pula TODOS como ja_corrigido (nada muda)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const eleg = (await lista(c)).filter((i) => i.elegivel);
      const linhas = eleg.map((i) => i.linha);
      const r1 = await roda(c, linhas);
      expect(r1.corrigidos).toBe(eleg.length);
      const foto1 = await fotoDe(c, eleg[0].modelo_id);
      const r2 = await roda(c, linhas);
      expect(r2.corrigidos).toBe(0);
      expect(r2.pulados.length).toBe(eleg.length);
      expect(new Set(r2.pulados.map((p) => p.motivo))).toEqual(new Set(["ja_corrigido"]));
      expect(await fotoDe(c, eleg[0].modelo_id)).toEqual(foto1);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade`)).n).toBe(eleg.length);
    });
  }, 240_000);

  it.skipIf(TRAVA)("I3 na cópia inteira: com o kanban MANUAL e um requisito na 1ª coluna de cada loja, TODO card que a correção de fato recua está marcado kanban_pode_regredir (a mais, nunca a menos); e a lista só marca elegível/não-elegível coerente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // a config da cópia (Ave Rara: requisito só na chave `aprovado`, que nem existe no board dela) nunca recua ninguém; aqui entra um requisito que falha para quase todos, na 1ª coluna do board de cada loja
      await semJwt(c, async () => {
        await c.query(`SET LOCAL app.kanban_chave = 'rpc'`);
        await c.query(`UPDATE public.tenant_config tc SET kanban_automatico = false,
                         kanban_requisitos = jsonb_build_object((SELECT r.key FROM public._kanban_status_rows(tc.tenant_id) r ORDER BY r.ord LIMIT 1), '["servico_aprovado"]'::jsonb)`);
      });
      const eleg = (await lista(c)).filter((i) => i.elegivel);
      const marcados = new Set(eleg.filter((i) => i.efeitos.kanban_pode_regredir).map((i) => i.modelo_id));
      expect(marcados.size).toBeGreaterThan(0);
      for (const i of eleg.filter((x) => x.efeitos.kanban_pode_regredir)) expect(i.grupos).toContain("KANBAN_REGREDIR");
      for (const i of eleg.filter((x) => !x.efeitos.kanban_pode_regredir)) expect(i.grupos).not.toContain("KANBAN_REGREDIR");
      const ids = eleg.map((i) => i.modelo_id);
      const estado = async () =>
        new Map((await c.query(`SELECT id, status_desenvolvimento AS s, coalesce(revisao_pendente ->> 'kanban', '') AS k FROM public.modelos WHERE id = ANY($1::uuid[])`, [ids])).rows.map((r) => [r.id as string, `${r.s}|${r.k}`]));
      const antes = await estado();
      const r = await roda(c, eleg.map((i) => i.linha));
      expect(r.pulados).toEqual([]);
      const depois = await estado();
      const recuaram = ids.filter((id) => depois.get(id) !== antes.get(id));
      for (const id of recuaram) expect(marcados.has(id), `card ${id} recuou (${antes.get(id)} -> ${depois.get(id)}) e nao estava marcado`).toBe(true);
      // o desfazer NAO devolve a coluna nem o #Erro (documentado): a coluna segue a de depois
      const d = await desfaz(c, null);
      expect(d.restaurados).toBe(eleg.length);
      expect(await estado()).toEqual(depois);
    });
  }, 240_000);

  it.skipIf(TRAVA)("desfazer na cópia inteira devolve BYTE A BYTE o antes de TODOS os cards corrigidos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const eleg = (await lista(c)).filter((i) => i.elegivel);
      const ids = eleg.map((i) => i.modelo_id);
      const fotos = async () => (await c.query(`SELECT modelo_id, md5(public._e1_correcao_foto(modelo_id)::text) AS h FROM unnest($1::uuid[]) AS modelo_id ORDER BY 1`, [ids])).rows.map((r) => [r.modelo_id, r.h]);
      const antes = await fotos();
      const r = await roda(c, eleg.map((i) => i.linha));
      expect(r.corrigidos).toBe(eleg.length);
      expect(await fotos()).not.toEqual(antes);
      const d = await desfaz(c, null);
      expect(d).toEqual({ restaurados: eleg.length, pulados: [] });
      expect(await fotos()).toEqual(antes);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_e1_grade WHERE restaurado_em IS NULL`)).n).toBe(0);
    });
  }, 240_000);
});
