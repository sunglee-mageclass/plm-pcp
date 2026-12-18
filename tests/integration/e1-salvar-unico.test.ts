// E1 — grade única do card, T4 (BANCO): migration 20261231160000_e1_salvar_unico (+ inverso em supabase/rollback/) = 4 funções NOVAS + 4 redefinições, só catálogo:
//   NOVAS  public._e1_card_vinculos_oc(uuid,uuid) · public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid) (o CORPO ÚNICO, R4) · public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)
//          (EXECUTE só service_role) · public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb) (o wrapper: authenticated + service_role; portões idênticos aos de salvar_plan_tecido);
//   REDEF. _plan_tecido_gravar_bom_core (casca) · _plan_tecido_aplicar_ao_modelo_core (proporção da vaga por `_proporcoes`) · _plan_tecido_criar_card_core (proporção da vaga ao criar;
//          deriva o plano depois de ligar a vaga) · _e1_card_ligar_forros (ruling 28: só tecido nr>=2 e forro; entretela intocada).
// Desenho 5.2 ("0 = x", SEM exceção) e 5.3 (Salvar único: plano + cards numa transação, card travado PULADO). SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a ida é
// aplicada DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i) quando o arquivo existe e a cópia ainda não a tem. As funções internas têm EXECUTE só para service_role: os testes de
// comportamento as chamam como postgres com o JWT do usuário de teste (o core confere a loja); os portões/ACL rodam a RPC pública como o papel `authenticated` (usuário COMUM).
// No fim: 1 teste de 2 conexões REAIS (ruling 30: dois Salvares da mesma coleção se serializam em `colecoes`, sem 40P01), COMMIT real na cópia e limpo no fim.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { MOD1_PLAN_TECIDO_CARDS } from "./mod-1-dados";
import { S3D_PLAN_TECIDO_CARDS } from "./seg-s3d-dados";
import { GRADE_6 } from "../fixtures/grade-unica-casos";
import { cardsParaSalvar, chaveSobra, materiaisDoSlot } from "@/lib/plan-tecido/salvar-cards";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const M160 = E1_MIGS[3];
const MIG = M160.mig;
const DOWN = M160.down;

const SIG_VINC = "public._e1_card_vinculos_oc(uuid,uuid)";
const SIG_GRAV = "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)";
const SIG_CORE = "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)";
const SIG_WRAP = "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)";
const NOVAS = [SIG_VINC, SIG_GRAV, SIG_CORE, SIG_WRAP];
const SIG_BOM = "public._plan_tecido_gravar_bom_core(uuid,jsonb)";
const SIG_APL = "public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)";
const SIG_CRIAR = "public._plan_tecido_criar_card_core(uuid,uuid,jsonb)";
const SIG_FORROS = "public._e1_card_ligar_forros(uuid)";
const CORES = [SIG_BOM, SIG_APL, SIG_CRIAR, SIG_FORROS];
// intocados: o contrato do Ponto 3 (planejador) e da 150000
const INTOCADAS: [string, string][] = [
  ["public.salvar_plan_tecido(uuid,jsonb,integer)", "aa2d348e246d1f2c22a6605721a5d009"],
  ["public._salvar_plan_tecido_core(uuid,jsonb,integer)", "36c7e23f13c63474d32177d2226b9694"],
  ["public._e1_plano_derivar(uuid)", E1_MD5["150000"]["public._e1_plano_derivar(uuid)"].depois],
  ["public._e1_grade_gravar(uuid,jsonb,jsonb,text)", E1_MD5["140000"]["public._e1_grade_gravar(uuid,jsonb,jsonb,text)"].depois],
];
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };

// LIFO (delta da sobra): com o ensaio `E1_TXN=1` (ou a cópia com as migrations seguintes) vivas, o que vem DEPOIS da 160000 sai antes de aplicá-la — estes casos pinam o texto da 160000.
const viva = async (c: PgClient) => {
  await voltaE1SePreciso(c, "160000");
  await aplicaE1(c, "160000");
};
// [D2, correção 1, I3 da revisão] os casos de COMPORTAMENTO rodam com a cadeia VIVA ATÉ O TOPO (176000: a conta nova da sobra, a gravação com confirmação, as marcas): é o texto que vai para produção. SÓ os pinos
// de texto/guarda DESTA migration usam `viva` (LIFO ao nível dela, acima) — direto ou por `prepara(c, true)`. A trava (180000) sai: os casos semeiam grade incoerente DE PROPÓSITO.
const vivaTopo = async (c: PgClient) => {
  await voltaE1SePreciso(c, "176000");
  await aplicaE1(c, "176000");
};
const reg = () => E1_MD5["160000"] ?? {};
const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

/** Prepara a txn: a cadeia viva até o topo (`nivel` = LIFO ao nível da 160000, só para os pinos) e a grade de tamanhos da loja FIXA (a conta única lê tenant_config.tamanhos_grade). */
async function prepara(c: PgClient, nivel = false): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await (nivel ? viva(c) : vivaTopo(c));
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
}

type CardOpts = { origem?: string; oc?: boolean; prop?: unknown; tipo?: string; enviadoCad?: boolean; lancado?: boolean; fechado?: boolean; tenant?: string };
/** Cria o card num SAVEPOINT…RELEASE (o `rev` das filhas é contado FORA do savepoint — limite (iii) da T5 do CLAUDE.md). */
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b4_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo, enviado_cad, lancado, custo_fechado_em, custo_fechado_por_nome)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10) RETURNING id`,
        [o.tenant ?? T, `ITEST-E1B4 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", o.oc ?? false, J(o.prop ?? PROP_1111), o.tipo ?? "letra", o.enviadoCad ?? false, o.lancado ?? false, o.fechado ? new Date().toISOString() : null, o.fechado ? "ITEST" : null],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1b4_card");
    return id;
  });
}

// ───────────────────────────────────────────── fixture de BOM (Tecido 1 + forro + entretela) ─────────────────────────────────────────────
type Fx = { art: string; art2: string; artF: string; artE: string; cor: Record<string, string>; vt: Record<string, string>; nome: Record<string, string> };
type Papel = "t1" | "t2" | "forro" | "ent";
/** artigos + cores + variantes de tecido (cada variante com a cor dada e o artigo do papel); como postgres, sem JWT. */
async function fixture(c: PgClient, cores: string[], variantes: [string, string, Papel?][]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = async (n: string) => id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1B4 ${n}`]);
    const a = { t1: await art("t1"), t2: await art("t2"), forro: await art("forro"), ent: await art("ent") };
    const cor: Record<string, string> = {};
    for (const n of cores) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B4 cor ${n}`]);
    const vt: Record<string, string> = {};
    const nome: Record<string, string> = {};
    for (const [n, corN, papel] of variantes) {
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, a[papel ?? "t1"], n, cor[corN]]);
      nome[vt[n]] = n;
    }
    return { art: a.t1, art2: a.t2, artF: a.forro, artE: a.ent, cor, vt, nome };
  });
}
/** Bloco do BOM com as variantes nas `ordem`s dadas: [variante, ordem, lista de complementa]. */
async function bloco(c: PgClient, m: string, fx: Fx, tipo: string, numero: number, vars: [string, number, string[] | null][], artigo?: string | null, consumo = 1, perda = 0): Promise<string> {
  return semJwt(c, async () => {
    const mt = (
      await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [
        m, artigo === undefined ? fx.art : artigo, numero, tipo, consumo, perda,
      ])
    ).id;
    for (const [nome, ordem, lista] of vars) {
      await c.query(
        `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids) VALUES ($1, $2, $3, 1, $4::uuid[])`,
        [mt, fx.vt[nome], ordem, lista ? `{${lista.map((n) => fx.vt[n]).join(",")}}` : null],
      );
    }
    return mt;
  });
}
type Vaga = { col: string; plan: string; slot: string };
/** colecao → plan_tecido → subcolecao → linha → vaga (com o card, ou sem: `m = null`). `col` = reaproveita a coleção. O card passa a ser da coleção (modelos.colecao_id). */
async function vaga(c: PgClient, m: string | null, o: { col?: string; slotIndex?: number; prop?: unknown; nome?: string } = {}): Promise<Vaga> {
  return semJwt(c, async () => {
    // a cadeia INTEIRA nasce num SAVEPOINT…RELEASE: o rev da colecao so conta o que e escrito fora do nivel de topo da txn do teste (limite (iii) da T5 do CLAUDE.md)
    await c.query("SAVEPOINT e1b4_vaga");
    try {
    const col = o.col ?? (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B4 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) ON CONFLICT (colecao_id) DO UPDATE SET colecao_id = excluded.colecao_id RETURNING id`, [T, col])).id;
    // a coleção reaproveitada já tem a subcoleção e a linha (uq_plan_sub): a 2ª vaga entra na MESMA linha
    const sub = (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 LIMIT 1`, [plan])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
    const lin = (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 LIMIT 1`, [sub])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
    const slot = (
      await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id`, [
        T, lin, o.slotIndex ?? 0, o.nome ?? "vaga E1B4", m, J(o.prop ?? null),
      ])
    ).id;
    if (m) await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
    await c.query("RELEASE SAVEPOINT e1b4_vaga");
    return { col, plan, slot };
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT e1b4_vaga");
      await c.query("RELEASE SAVEPOINT e1b4_vaga");
      throw e;
    }
  });
}
type VarPlano = { vt: string | null; cor?: string; t?: number; g?: Record<string, number>; ordem?: number; oculta?: boolean; atende?: string[] | null; dist?: unknown };
/** Material do plano (a cópia) com as cores. */
async function matPlano(c: PgClient, fx: Fx, slot: string, tipo: string, numero: number, vars: VarPlano[], o: { artigo?: string | null; consumo?: number; ordem?: number } = {}): Promise<string> {
  return semJwt(c, async () => {
    const mid = (
      await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, ordem) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [
        T, slot, o.artigo === undefined ? fx.art : o.artigo, tipo, numero, o.consumo ?? 1, o.ordem ?? 0,
      ])
    ).id;
    let i = 0;
    for (const v of vars) {
      i += 1;
      await c.query(
        `INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, cor_id, ordem, multiplicador, grades, grade_total, oculta, distribuicao, atende)
         VALUES ($1, $2, $3, $4, $5, 1, $6::jsonb, $7, $8, $9::jsonb, $10::jsonb)`,
        [T, mid, v.vt ? fx.vt[v.vt] : null, v.cor ? fx.cor[v.cor] : null, v.ordem ?? i, J(v.g ?? {}), v.t ?? 0, v.oculta ?? false, J(v.dist ?? {}), v.atende ? J(v.atende.map((n) => fx.vt[n])) : null],
      );
    }
    return mid;
  });
}
type Lido = { tipo: string; numero: number; vars: { n: string; ordem: number; t: number; g: Record<string, number>; atende: string[] | null; oculta: boolean; dist: Record<string, unknown> }[] };
/** A cópia do plano da vaga; a cor é o nome da fixture (planejada = `plan:<cor_id>`). */
async function plano(c: PgClient, fx: Fx, slot: string): Promise<Lido[]> {
  const corNome = Object.fromEntries(Object.entries(fx.cor).map(([n, id]) => [id, n]));
  const r = await c.query(
    `SELECT pm.tipo, pm.numero,
            coalesce((SELECT jsonb_agg(jsonb_build_object('vt', pv.variante_tecido_id, 'cor', pv.cor_id, 'ordem', pv.ordem, 't', pv.grade_total, 'g', pv.grades, 'atende', pv.atende, 'oculta', pv.oculta,
                                                          'dist', pv.distribuicao) ORDER BY pv.ordem)
                        FROM public.plan_tecido_variantes pv WHERE pv.material_id = pm.id), '[]'::jsonb) AS vars
       FROM public.plan_tecido_materiais pm WHERE pm.slot_id = $1 ORDER BY pm.ordem, pm.tipo, pm.numero`,
    [slot],
  );
  return r.rows.map((m) => ({
    tipo: m.tipo,
    numero: m.numero,
    vars: (m.vars as { vt: string | null; cor: string | null; ordem: number; t: number; g: Record<string, number>; atende: string[] | null; oculta: boolean; dist: Record<string, unknown> }[]).map((v) => ({
      n: v.vt ? fx.nome[v.vt] : `plan:${v.cor ? corNome[v.cor] ?? v.cor : ""}`,
      ordem: v.ordem,
      t: v.t,
      g: v.g,
      atende: v.atende ? v.atende.map((id) => fx.nome[id] ?? id) : null,
      oculta: v.oculta,
      dist: v.dist,
    })),
  }));
}
const pcs = (p: Lido[]) => Object.fromEntries(p.map((m) => [`${m.tipo}${m.numero}`, m.vars.map((v) => [v.n, v.t])]));
/** Semente DIRETA em modelo_grades (como postgres, sem JWT). */
async function semeia(c: PgClient, m: string, linhas: { v: number; g: Record<string, number>; t: number | null; prog?: Record<string, number> }[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada) VALUES ($1, $2, $3::jsonb, $4, $5::jsonb)`, [m, l.v, J(l.g), l.t, J(l.prog ?? null)]);
  });
}
const Q = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
/** A grade do card: {variante_numero: {t: total, g: tamanhos > 0, p: programada}}. */
async function gradeCard(c: PgClient, m: string): Promise<Record<number, { t: number | null; g: Record<string, number>; p: Record<string, number> | null }>> {
  const r = await c.query(`SELECT variante_numero AS v, grade_total AS t, grades AS g, grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m]);
  return Object.fromEntries(r.rows.map((x) => [x.v, { t: x.t, g: Object.fromEntries(Object.entries(x.g as Record<string, number>).filter(([, n]) => n > 0)), p: x.p }]));
}
const t1Card = async (c: PgClient, m: string, fx: Fx): Promise<[string, number][]> =>
  (
    await c.query(
      `SELECT mtv.variante_tecido_id AS vt, mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
        WHERE mt.modelo_id = $1 AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mtv.ordem, mtv.id`,
      [m],
    )
  ).rows.map((r) => [fx.nome[r.vt], r.ordem] as [string, number]);
const propCard = async (c: PgClient, m: string) => (await um<{ p: Record<string, number> }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p;
/** ctid de TODO o BOM + a grade do card: prova "o card não foi tocado". */
const fotoCard = async (c: PgClient, m: string): Promise<string[]> =>
  (
    await c.query(
      `SELECT 'mt:' || mt.ctid::text AS x FROM public.modelo_tecidos mt WHERE mt.modelo_id = $1
       UNION ALL SELECT 'mtv:' || mtv.ctid::text FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1
       UNION ALL SELECT 'mg:' || mg.ctid::text FROM public.modelo_grades mg WHERE mg.modelo_id = $1
       UNION ALL SELECT 'm:' || m.ctid::text FROM public.modelos m WHERE m.id = $1
       ORDER BY 1`,
      [m],
    )
  ).rows.map((r) => r.x);
const revsDe = async (c: PgClient, col: string) => um<{ plan_rev: number; otb_rev: number }>(c, `SELECT plan_rev, otb_rev FROM public.colecoes WHERE id = $1`, [col]);
/** A derivação da fixture num SAVEPOINT…RELEASE: o bump do `plan_rev` só conta o que NÃO foi escrito no nível de topo da txn (limite (iii) da T5 do CLAUDE.md). */
async function derivaSub(c: PgClient, m: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query("SAVEPOINT e1b4_der");
    await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
    await c.query("RELEASE SAVEPOINT e1b4_der");
  });
}

type Falha = { code: string; msg: string; hint: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1b4_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1b4_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1b4_t");
    await c.query("RELEASE SAVEPOINT e1b4_t");
    const er = e as { code?: string; message?: string; hint?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? ""), hint: String(er.hint ?? "") };
  }
}

// ───────────────────────────────────────────── o payload do Salvar único ─────────────────────────────────────────────
type CorT1 = [string, number, Record<string, number>?]; // [variante, pc (grade_total), tamanhos (SÓ cor distribuída)]
const matT1 = (fx: Fx, cores: CorT1[], o: { consumo?: number; loss?: number } = {}) => ({
  tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: o.consumo ?? 1, loss_percent: o.loss ?? 0,
  variantes: cores.map(([n, t, g]) => ({ variante_tecido_id: fx.vt[n], multiplicador: 1, grade_total: t, ...(g ? { grades: g } : {}) })),
});
const matForro = (fx: Fx, cores: [string, string[] | undefined][], numero = 1) => ({
  tipo: "forro", numero, artigo_id: fx.artF,
  variantes: cores.map(([n, comp]) => ({ variante_tecido_id: fx.vt[n], multiplicador: 1, grade_total: 0, ...(comp ? { complementa_variante_ids: comp.map((x) => fx.vt[x]) } : {}) })),
});
type CardIn = { slot_id: string; modelo_id: string; proporcoes?: unknown; confirmar?: boolean; materiais: unknown[] };
const cardIn = (v: Vaga, m: string, materiais: unknown[], o: { prop?: unknown; confirmar?: boolean } = {}): CardIn => ({ slot_id: v.slot, modelo_id: m, proporcoes: o.prop ?? null, confirmar: o.confirmar ?? false, materiais });
/** A árvore como a TELA a devolve no Salvar: lida do banco (que NÃO traz `slot_index`) + `slot_index` = a posição da vaga na linha (`comOrdemDasVagas`, engine.ts:932). */
const arvoreDe = async (c: PgClient, col: string): Promise<{ subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] }> => {
  const a = (await um<{ a: { subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] } }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [col])).a;
  for (const s of a.subcolecoes) for (const l of s.linhas) l.slots.forEach((sl, i) => { sl.slot_index = i; });
  return a;
};
type Res = { plan_rev: number; arvore: { subcolecoes: { linhas: { slots: { id: string; nome: string; modelo_id: string | null }[] }[] }[] }; pulados: { modelo_id: string; motivo: string }[]; avisos: Record<string, unknown>[] };
/** O Salvar único (core) como o usuário de teste (JWT; a loja dele = a do teste). */
async function salva(c: PgClient, col: string, arvore: unknown, rev: number | null, cards: unknown[]): Promise<Res> {
  await comoUsuario(c, USER_TESTE);
  return (await um<{ r: Res }>(c, `SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, $3::int, $4::jsonb) AS r`, [col, J(arvore), rev, J(cards)])).r;
}
const todosSlots = (a: { subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] }) => a.subcolecoes.flatMap((s) => s.linhas.flatMap((l) => l.slots));
/** O que a TELA manda no `_arvore` quando a pessoa digita 0 (ou "x") numa cor do Tecido 1: a cor continua na vaga com 0 pç ("não usada"). */
function zeraNaArvore(a: { subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] }, slotId: string, vtId: string): void {
  const sl = todosSlots(a).find((x) => x.id === slotId)!;
  for (const m of (sl.materiais as { tipo: string; numero: number; variantes: { variante_tecido_id: string; grade_total: number; grades: unknown }[] }[]) ?? [])
    for (const v of m.variantes) if (m.tipo === "tecido" && m.numero === 1 && v.variante_tecido_id === vtId) { v.grade_total = 0; v.grades = {}; }
}

/** Cenário-base: 2 cards na MESMA coleção (m1: vA 20 + vV 40; m2: vA 10), cada um com a vaga e a cópia do plano derivada. */
async function cenario(c: PgClient, o: { prop?: unknown } = {}) {
  const fx = await fixture(c, ["azul", "verde", "rosa", "branco"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["fB", "branco", "forro"], ["fA", "azul", "forro"], ["fR", "rosa", "forro"]]);
  const m1 = await novoCard(c, { prop: o.prop });
  await bloco(c, m1, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
  await semeia(c, m1, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }]);
  const m2 = await novoCard(c, { prop: o.prop });
  await bloco(c, m2, fx, "tecido", 1, [["vA", 1, null]]);
  await semeia(c, m2, [{ v: 1, g: { "34|PPP": 3, "36|PP": 3, "38|P": 2, "40|M": 2 }, t: 10 }]);
  const v1 = await vaga(c, m1, { slotIndex: 0, prop: o.prop ?? PROP_1111 });
  const v2 = await vaga(c, m2, { col: v1.col, slotIndex: 1, prop: o.prop ?? PROP_1111 });
  for (const m of [m1, m2]) await derivaSub(c, m);
  return { fx, m1, m2, v1, v2, col: v1.col };
}

describe.skipIf(!RODA)("E1 T4 — Salvar único do Plan. Tecido (salvar_plan_tecido_cards), \"0 = x\" e o aplicar antigo na regra do banco", () => {
  // ───────────────────────────────────────────── 1) o Salvar único ─────────────────────────────────────────────
  it("1 chamada grava plano + 2 cards; plan_rev +1; devolve arvore e plan_rev novo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, m2, v1, v2, col } = await cenario(c);
      const arv = await arvoreDe(c, col);
      todosSlots(arv).find((s) => s.id === v1.slot)!.usar_estoque = true; // a parte do PLANO (a árvore mostra o nome do CARD, não o da vaga)
      const r0 = await revsDe(c, col);
      const r = await salva(c, col, arv, r0.plan_rev, [cardIn(v1, m1, [matT1(fx, [["vA", 50], ["vV", 40]])]), cardIn(v2, m2, [matT1(fx, [["vA", 8]])])]);
      const r1 = await revsDe(c, col);
      expect(r1.plan_rev - r0.plan_rev).toBe(1);
      expect(r.plan_rev).toBe(r1.plan_rev);
      expect(r.pulados).toEqual([]);
      // §13 (conta nova, sobra NÃO repartida): a semente de m2 (10 = 3/3/2/2) é a conta ANTIGA (o maior resto); na conta nova 10 em 1-1-1-1 = 2/2/2/2 + sobra 2, então ela está FORA da proporção e o pç novo (8)
      // a refaz COM o aviso `grade_refeita`; m1 (20 = 5×4, 40 = 10×4) estava dentro da proporção e não avisa.
      const avisos = r.avisos.filter((a) => a.tipo === "grade_refeita");
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ modelo_id: m2, variante_numero: 1, antes: { grades: { "34|PPP": 3, "36|PP": 3, "38|P": 2, "40|M": 2 }, total: 10 }, depois: { grades: Q(2), total: 8 } });
      // a árvore devolvida = a de hoje (com o nome novo, vagas na ordem de slot_index)
      expect(todosSlots(r.arvore).map((s) => [s.id, s.modelo_id, s.usar_estoque])).toEqual([[v1.slot, m1, true], [v2.slot, m2, false]]);
      expect((await c.query(`SELECT usar_estoque FROM public.plan_tecido_slots WHERE id = ANY($1::uuid[]) ORDER BY slot_index`, [[v1.slot, v2.slot]])).rows.map((x) => x.usar_estoque)).toEqual([true, false]);
      // os 2 cards (conta única; tamanhos refeitos pelo pç novo) e a cópia do plano = a do card
      expect(await gradeCard(c, m1)).toMatchObject({ 1: { t: 50, g: { "34|PPP": 13, "36|PP": 13, "38|P": 12, "40|M": 12 } }, 2: { t: 40, g: Q(10) } });
      expect(await gradeCard(c, m2)).toMatchObject({ 1: { t: 8, g: Q(2) } });
      expect(pcs(await plano(c, fx, v1.slot))).toEqual({ tecido1: [["vA", 50], ["vV", 40]] });
      expect(pcs(await plano(c, fx, v2.slot))).toEqual({ tecido1: [["vA", 8]] });
    });
  });

  it("pç 96 → 60: tamanhos refeitos pela conta única; Programada intacta", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(24), t: 96, prog: { "34|PPP": 30, "36|PP": 30, "38|P": 20, "40|M": 16 } }]);
      const v = await vaga(c, m);
      const arv = await arvoreDe(c, v.col);
      const r = await salva(c, v.col, arv, null, [cardIn(v, m, [matT1(fx, [["vA", 60]])])]);
      expect(r.pulados).toEqual([]);
      expect(await gradeCard(c, m)).toEqual({ 1: { t: 60, g: Q(15), p: { "34|PPP": 30, "36|PP": 30, "38|P": 20, "40|M": 16 } } });
    });
  });

  it("% Loss editado no Plan. Tecido com card (dono 18/dez): grava no card (modelo_tecidos) e na cópia do plano; o consumo e a grade ficam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, v1, col } = await cenario(c);
      const le = async () => ({
        card: (await um<{ l: number; c: number }>(c, `SELECT loss_percent::float8 AS l, consumo::float8 AS c FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [m1])),
        plano: (await um<{ l: number; c: number }>(c, `SELECT loss_percent::float8 AS l, consumo::float8 AS c FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'tecido' AND numero = 1`, [v1.slot])),
      });
      for (const loss of [8, 5.5, 0]) {
        const r = await salva(c, col, await arvoreDe(c, col), null, [cardIn(v1, m1, [matT1(fx, [["vA", 20], ["vV", 40]], { consumo: 1.4, loss })])]);
        expect(r.pulados).toEqual([]);
        expect(await le(), `loss ${loss}`).toEqual({ card: { l: loss, c: 1.4 }, plano: { l: loss, c: 1.4 } });
      }
      expect(await gradeCard(c, m1)).toMatchObject({ 1: { t: 20 }, 2: { t: 40 } });
    });
  });

  it("proporção nova no slot → card.proporcoes e tamanhos de todas as cores refeitos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, v1, col } = await cenario(c);
      const nova = { "34|PPP": 2, "36|PP": 1, "38|P": 1, "40|M": 0, "42|G": 0, "44|GG": 0 };
      const r = await salva(c, col, await arvoreDe(c, col), null, [cardIn(v1, m1, [matT1(fx, [["vA", 20], ["vV", 40]])], { prop: nova })]);
      expect(r.pulados).toEqual([]);
      expect(await propCard(c, m1)).toEqual(nova);
      expect(await gradeCard(c, m1)).toMatchObject({ 1: { t: 20, g: { "34|PPP": 10, "36|PP": 5, "38|P": 5 } }, 2: { t: 40, g: { "34|PPP": 20, "36|PP": 10, "38|P": 10 } } });
      // a cópia do plano nasce do card (tamanhos novos) e a vaga ganha a proporção do card
      expect((await plano(c, fx, v1.slot))[0].vars.map((x) => x.g)).toEqual([{ "34|PPP": 10, "36|PP": 5, "38|P": 5, "40|M": 0 }, { "34|PPP": 20, "36|PP": 10, "38|P": 10, "40|M": 0 }].map((g) => expect.objectContaining(g)));
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.plan_tecido_slots WHERE id = $1`, [v1.slot])).p).toEqual(nova);
    });
  });

  it("ruling 26: proporção digitada SÓ no Plan. Tecido (vaga) entra no card ANTES de derivar — o aplicar antigo e o Salvar único não a apagam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c, { prop: {} }); // o card ainda não tem proporção
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }]);
      const v = await vaga(c, m, { prop: PROP_1233 }); // a proporção só existe na vaga
      await comoUsuario(c, USER_TESTE);
      await c.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, false)`, [v.slot, J([matT1(fx, [["vA", 74]])])]);
      expect(await propCard(c, m)).toEqual(PROP_1233);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 74, g: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25 } } });
      // depois do aplicar, a vaga (derivada) tem a proporção do CARD
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).p).toEqual(PROP_1233);
    });
  });

  it("card fora da proporção recebe pç novo → aviso grade_refeita com antes/depois (e cor dentro da proporção NÃO avisa)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      // vA feita à mão no Planejamento: 10/20/30/31 (fora da proporção 1-1-1-1); vV dentro (5×4)
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, t: 91 }, { v: 2, g: Q(5), t: 20 }]);
      const v = await vaga(c, m);
      const r = await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vA", 100], ["vV", 40]])])]);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 100, g: Q(25) }, 2: { t: 40, g: Q(10) } });
      const av = r.avisos.filter((a) => a.tipo === "grade_refeita");
      expect(av).toHaveLength(1); // só a vA (a vV estava na proporção)
      expect(av[0]).toMatchObject({
        tipo: "grade_refeita", modelo_id: m, variante_numero: 1,
        antes: { grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, total: 91 },
        depois: { grades: Q(25), total: 100 },
      });
      expect(String(av[0].cor)).toContain("ITEST E1B4 cor azul");
      expect(String(av[0].nome)).toContain("ITEST-E1B4");
    });
  });

  // ───────────────────────────────────────────── 2) card travado = pulado ─────────────────────────────────────────────
  it("card lançado / enviado_cad / custo fechado → pulado com motivo, plano re-derivado do card, demais gravados (a txn não aborta)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const mk = async (o: CardOpts, col?: string, idx = 0) => {
        const m = await novoCard(c, o);
        await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
        await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }]);
        const v = await vaga(c, m, { col, slotIndex: idx });
        await derivaSub(c, m);
        return { m, v };
      };
      const lan = await mk({ lancado: true });
      const enc = await mk({ enviadoCad: true }, lan.v.col, 1);
      const fec = await mk({ fechado: true }, lan.v.col, 2);
      const ok = await mk({}, lan.v.col, 3);
      const col = lan.v.col;
      const antes: Record<string, string[]> = {};
      for (const x of [lan, enc, fec]) antes[x.m] = await fotoCard(c, x.m);
      const arv = await arvoreDe(c, col);
      // o plano que o usuário tem na TELA dos 3 travados diz 99 (a cópia do plano vai no `_arvore`); o card diz 20
      for (const s of todosSlots(arv)) for (const mat of (s.materiais as { variantes: { grade_total: number }[] }[]) ?? []) for (const x of mat.variantes) x.grade_total = 99;
      const r = await salva(c, col, arv, null, [lan, enc, fec, ok].map((x) => cardIn(x.v, x.m, [matT1(fx, [["vA", 50]])])));
      expect(r.pulados.map((p) => [p.modelo_id, p.motivo]).sort()).toEqual([[lan.m, "lancado"], [enc.m, "enviado_cad"], [fec.m, "custo_fechado"]].sort());
      for (const x of [lan, enc, fec]) {
        expect(await fotoCard(c, x.m)).toEqual(antes[x.m]); // nenhuma escrita no card
        expect(pcs(await plano(c, fx, x.v.slot))).toEqual({ tecido1: [["vA", 20]] }); // o plano voltou a ser o do card (a tela dizia 99)
      }
      expect(await gradeCard(c, ok.m)).toMatchObject({ 1: { t: 50, g: { "34|PPP": 13, "36|PP": 13, "38|P": 12, "40|M": 12 } } });
      expect(pcs(await plano(c, fx, ok.v.slot))).toEqual({ tecido1: [["vA", 50]] });
    });
  });

  it("card de custo fechado em _cards, salvo como usuário COMUM (papel authenticated): a derivação não toca o card e a txn não aborta (nenhum 42501)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await prepUsuario(c, [PAG]);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c, { fechado: true });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      const arv = await arvoreDe(c, v.col);
      const antes = await fotoCard(c, m);
      await jwt(c, U_COMUM);
      const r = await como(c, "authenticated", `SELECT public.salvar_plan_tecido_cards($1::uuid, $2::jsonb, null::int, $3::jsonb) AS r`, [v.col, J(arv), J([cardIn(v, m, [matT1(fx, [["vA", 50]])])])]);
      expect(txt(r)).toBe("PASSOU");
      expect(r.ok && (r.rows[0].r as Res).pulados).toEqual([{ modelo_id: m, motivo: "custo_fechado" }]);
      expect(await fotoCard(c, m)).toEqual(antes);
    });
  });

  // ───────────────────────────────────────────── 3) "0 = x" ─────────────────────────────────────────────
  it("cor com 0 pç sai do card; seguintes renumeradas com a grade (e a Programada); forro que só a atendia → 0; vínculos de OC acompanham a cor", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "branco"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["fB", "branco", "forro"], ["fA", "azul", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null]]);
      // forro fV (cor branca, só atende a verde) e fA (azul, atende azul e rosa)
      await bloco(c, m, fx, "forro", 1, [["fB", 1, ["vV"]], ["fA", 2, ["vA", "vR"]]], fx.artF, 0.5);
      const prog3 = { "34|PPP": 9, "36|PP": 9, "38|P": 9, "40|M": 9 };
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }, { v: 3, g: Q(15), t: 60, prog: prog3 }]);
      // vínculos de OC: um item por cor (OC do teste); o vV (que sai) e o vR (que muda de 3 para 2)
      const oc = await semJwt(c, async () => {
        const o = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido (tenant_id, numero_pedido, status) VALUES ($1, 'ITEST-E1B4-OC', 'encomendado') RETURNING id`, [T])).id;
        const it: Record<string, string> = {};
        for (const n of ["vA", "vV", "vR"]) it[n] = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida) VALUES ($1, $2, 1, $3, 100) RETURNING id`, [o, fx.art, fx.vt[n]])).id;
        for (const [n, ordem] of [["vA", 1], ["vV", 2], ["vR", 3]] as [string, number][])
          await c.query(`INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade) VALUES ($1, $2, 'tecido', 1, $3, $4, $5, 5, 1)`, [T, m, ordem, fx.vt[n], it[n]]);
        return it;
      });
      const v = await vaga(c, m);
      await derivaSub(c, m);
      expect(pcs(await plano(c, fx, v.slot))).toEqual({ tecido1: [["vA", 20], ["vV", 40], ["vR", 60]], forro1: [["fB", 40], ["fA", 80]] });
      // o usuário digita 0 na verde (ou "x"): a TELA manda a verde com 0 pç no plano e no card
      const arvG = await arvoreDe(c, v.col);
      zeraNaArvore(arvG, v.slot, fx.vt.vV);
      const r = await salva(c, v.col, arvG, null, [
        cardIn(v, m, [matT1(fx, [["vA", 20], ["vV", 0], ["vR", 60]]), matForro(fx, [["fB", ["vV"]], ["fA", ["vA", "vR"]]])]),
      ]);
      expect(r.pulados).toEqual([]);
      // o card: a verde SAIU do Tecido 1; a rosa passou de 3 para 2 (a grade e a Programada acompanharam a COR)
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vR", 2]]);
      expect(await gradeCard(c, m)).toEqual({ 1: { t: 20, g: Q(5), p: null }, 2: { t: 60, g: Q(15), p: prog3 } });
      // o vínculo de OC da verde saiu; o da rosa foi para o número 2
      const links = (await c.query(`SELECT variante_tecido_id AS vt, ordem FROM public.modelo_tecido_oc_links WHERE modelo_id = $1 ORDER BY ordem`, [m])).rows.map((x) => [fx.nome[x.vt], x.ordem]);
      expect(links).toEqual([["vA", 1], ["vR", 2]]);
      expect(Object.keys(oc)).toHaveLength(3);
      // o plano: a verde fica "não usada" (0 pç) DEPOIS das cores do card; o forro que só atendia a verde passa a 0 (o outro soma azul + rosa)
      const p = await plano(c, fx, v.slot);
      expect(pcs(p)).toEqual({ tecido1: [["vA", 20], ["vR", 60], ["vV", 0]], forro1: [["fB", 0], ["fA", 80]] });
      // a ligação do forro no card ficou como o usuário mandou (a verde que saiu continua na lista do fB: ele atende "nada" do card, não cai em outra cor)
      const lig = (await c.query(`SELECT mtv.variante_tecido_id AS vt, mtv.complementa_variante_ids AS c FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro' ORDER BY mtv.ordem`, [m])).rows;
      expect(lig.map((x) => [fx.nome[x.vt], (x.c as string[]).map((i) => fx.nome[i]).sort()])).toEqual([["fB", ["vV"]], ["fA", ["vA", "vR"]]]);
      // a cor VOLTA (pç > 0 de novo): entra no fim do Tecido 1 (cor nova: sem herdar a linha de grade de nenhuma outra), o forro que a atendia volta a somá-la
      const arvV = await arvoreDe(c, v.col);
      const r2 = await salva(c, v.col, arvV, null, [cardIn(v, m, [matT1(fx, [["vA", 20], ["vR", 60], ["vV", 30]]), matForro(fx, [["fB", ["vV"]], ["fA", ["vA", "vR"]]])])]);
      expect(r2.pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vR", 2], ["vV", 3]]);
      expect(await gradeCard(c, m)).toEqual({ 1: { t: 20, g: Q(5), p: null }, 2: { t: 60, g: Q(15), p: prog3 }, 3: { t: 30, g: { "34|PPP": 8, "36|PP": 8, "38|P": 7, "40|M": 7 }, p: null } });
      expect(pcs(await plano(c, fx, v.slot))).toEqual({ tecido1: [["vA", 20], ["vR", 60], ["vV", 30]], forro1: [["fB", 30], ["fA", 80]] });
    });
  });

  // ───────────────────────────────────────────── 3a') T9: o payload que a TELA monta é o que o banco espera ─────────────────────────────────────────────
  it("T9 — `cardsParaSalvar` (a TELA) manda a cor não usada com 0 pç e SEM tamanhos: ela sai do card, as seguintes renumeram e o forro que só a atendia segue ligado; SEM a cor no payload a ligação cai", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "branco"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["fB", "branco", "forro"], ["fA", "azul", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null]]);
      await bloco(c, m, fx, "forro", 1, [["fB", 1, ["vV"]], ["fA", 2, ["vA", "vR"]]], fx.artF, 0.5);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }, { v: 3, g: Q(15), t: 60 }]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      // a vaga COMO A TELA a tem depois de digitar 0 na verde (a cor FICA na vaga, "não usada"); o forro tem o "atende a" à mão como no BOM
      const cor = (n: string, ordem: number, pc: number) => ({ variante_tecido_id: fx.vt[n], cor_id: fx.cor[n === "vV" ? "verde" : n === "vA" ? "azul" : "rosa"], cor_apelido_id: null, ordem, multiplicador: 1, grades: {} as Record<string, number>, grade_total: pc });
      const slotTela = {
        id: v.slot, modelo_id: m, nome: "vaga E1B4", proporcoes: PROP_1111 as Record<string, number>, tamanho_tipo: "letra" as const,
        materiais: [
          { tipo: "tecido" as const, numero: 1, artigo_id: fx.art, consumo: 1, loss_percent: 0, ordem: 0, variantes: [cor("vA", 1, 20), cor("vV", 2, 0), cor("vR", 3, 60)] },
          { tipo: "forro" as const, numero: 1, artigo_id: fx.artF, consumo: 0.5, loss_percent: 0, ordem: 1, variantes: [
            { variante_tecido_id: fx.vt.fB, cor_id: null, cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 0, atende: [fx.vt.vV] },
            { variante_tecido_id: fx.vt.fA, cor_id: null, cor_apelido_id: null, ordem: 2, multiplicador: 1, grades: {}, grade_total: 80, atende: [fx.vt.vA, fx.vt.vR] },
          ] },
        ],
      };
      const arvTela = { colecao_id: v.col, subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [slotTela] }] }] };
      const cards = cardsParaSalvar(arvTela as never, new Set([v.slot]), () => null, true, new Set());
      expect(cards).toHaveLength(1);
      // o que o banco recebe: nenhum tamanho (ele destrincha), a verde com 0
      expect(cards[0].materiais[0].variantes.map((x) => [x.variante_tecido_id === fx.vt.vV ? "vV" : x.variante_tecido_id === fx.vt.vA ? "vA" : "vR", x.grade_total, "grades" in x])).toEqual([["vA", 20, false], ["vV", 0, false], ["vR", 60, false]]);
      await c.query("SAVEPOINT e1t9_salva");
      const arvG = await arvoreDe(c, v.col);
      zeraNaArvore(arvG, v.slot, fx.vt.vV);
      const r = await salva(c, v.col, arvG, null, cards);
      expect(r.pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vR", 2]]); // a verde SAIU e a rosa renumerou
      expect(await gradeCard(c, m)).toEqual({ 1: { t: 20, g: Q(5), p: null }, 2: { t: 60, g: Q(15), p: null } }); // os tamanhos seguiram a COR (o banco não recebeu tamanho nenhum)
      const lig = (await c.query(`SELECT mtv.variante_tecido_id AS vt, mtv.complementa_variante_ids AS c FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro' ORDER BY mtv.ordem`, [m])).rows;
      expect(lig.map((x) => [fx.nome[x.vt], ((x.c ?? []) as string[]).map((i) => fx.nome[i]).sort()])).toEqual([["fB", ["vV"]], ["fA", ["vA", "vR"]]]); // o forro que só atendia a verde SEGUE ligado a ela (reserva 0), não cai em outra cor
      await c.query("ROLLBACK TO SAVEPOINT e1t9_salva");
      // contraprova: SE a verde não fosse no payload, o forro fB perderia a ligação (e a reserva o ligaria "pela posição" a outra cor)
      const semVerde = JSON.parse(JSON.stringify(cards));
      semVerde[0].materiais[0].variantes = semVerde[0].materiais[0].variantes.filter((x: { variante_tecido_id: string }) => x.variante_tecido_id !== fx.vt.vV);
      const arvG2 = await arvoreDe(c, v.col);
      zeraNaArvore(arvG2, v.slot, fx.vt.vV);
      await salva(c, v.col, arvG2, null, semVerde);
      const lig2 = (await c.query(`SELECT mtv.variante_tecido_id AS vt, mtv.complementa_variante_ids AS c FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro' ORDER BY mtv.ordem`, [m])).rows;
      const fB2 = lig2.find((x) => fx.nome[x.vt] === "fB");
      expect(fB2).toBeTruthy();
      expect(fB2?.c).toBeNull(); // a ligação do fB à verde caiu: sem ela a reserva do forro seguiria a posição, noutra cor do Tecido 1
    });
  });

  // ───────────────────────────────────────────── 3b) ruling 32: o CAD ainda NÃO enviado ao corte acompanha a renumeração POR COR ─────────────────────────────────────────────
  /** CAD do card (como o Sheet o grava): T1 com as cores [nome, ordem, peças]; cad_grades por `ordem` (planejada = real = Q(peças/4)); `corte` = já enviado ao corte. */
  async function cadDe(c: PgClient, m: string, fx: Fx, cores: [string, number, number | null][], corte = false): Promise<string> {
    return semJwt(c, async () => {
      const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, $3) RETURNING id`, [T, m, corte])).id;
      const ct = (await um<{ id: string }>(c, `INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad) VALUES ($1, $2, 1, 'tecido', 0) RETURNING id`, [cad, fx.art])).id;
      for (const [n, ordem, pc] of cores) {
        await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada) VALUES ($1, $2, $3, 1, $4, 0, 0)`, [ct, fx.vt[n], ordem, ordem * 10]);
        if (pc !== null) await c.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)`, [cad, ordem, J(Q(pc / 4)), pc]);
      }
      return cad;
    });
  }
  /** O CAD: cores do T1 [nome, ordem, folhas] e a grade por número [número, total planejado]. */
  const cadLido = async (c: PgClient, cad: string, fx: Fx) => ({
    vars: (await c.query(`SELECT x.variante_tecido_id AS vt, x.ordem, x.quantidade_folhas AS f FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = $1 AND ct.tipo = 'tecido' AND ct.numero = 1 ORDER BY x.ordem`, [cad])).rows.map((r) => [fx.nome[r.vt], r.ordem, r.f] as [string, number, number]),
    grades: (await c.query(`SELECT variante_numero AS n, grade_total_planejada AS t FROM public.cad_grades WHERE cad_id = $1 ORDER BY 1`, [cad])).rows.map((r) => [r.n, r.t] as [number, number]),
  });
  const fotoCad = async (c: PgClient, cad: string): Promise<string[]> =>
    (await c.query(`SELECT 'g:' || ctid::text AS x FROM public.cad_grades WHERE cad_id = $1 UNION ALL SELECT 'v:' || x.ctid::text FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = $1 ORDER BY 1`, [cad])).rows.map((r) => r.x);
  async function cardCom3(c: PgClient) {
    const fx = await fixture(c, ["azul", "verde", "rosa", "lilas"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["vX", "lilas"], ["vY", "lilas", "t2"]]);
    const m = await novoCard(c);
    await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null], ["vR", 3, null]]);
    await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }, { v: 3, g: Q(15), t: 60 }]);
    return { fx, m };
  }
  /** O card por cor: {nome da cor: total da grade}. */
  const cardPorCor = async (c: PgClient, m: string, fx: Fx) => {
    const g = await c.query(`SELECT variante_numero AS n, grade_total AS t FROM public.modelo_grades WHERE modelo_id = $1`, [m]);
    const t = Object.fromEntries(g.rows.map((r) => [r.n, r.t]));
    return Object.fromEntries((await t1Card(c, m, fx)).map(([nome, ordem]) => [nome, t[ordem] ?? null]));
  };

  it("ruling 32: cor 1 de 3 sai por \"0 = x\" → o CAD não enviado acompanha POR COR (ordem e grade do CAD), e o Enviar à Explosão (CAD existente) cai na cor certa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m } = await cardCom3(c);
      const cad = await cadDe(c, m, fx, [["vA", 1, 20], ["vV", 2, 40], ["vR", 3, 60]]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      const r = await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]);
      expect(r.pulados).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vV", 1], ["vR", 2]]);
      // o CAD: a cor que saiu perdeu a linha (variante e grade); as outras foram para o numero novo e a grade DO CAD foi junto (vV 40 em 1, vR 60 em 2)
      expect(await cadLido(c, cad, fx)).toEqual({ vars: [["vV", 1, 20], ["vR", 2, 30]], grades: [[1, 40], [2, 60]] });
      // o Enviar a Explosao em CAD existente (caminho idempotente: NAO reescreve o CAD) - por cor, o CAD = o card
      await semJwt(c, () => c.query(`UPDATE public.modelos SET status_desenvolvimento = 'aprovado', status_planejamento = 'aprovado' WHERE id = $1`, [m]));
      await comoUsuario(c, USER_TESTE);
      await c.query(`SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null)`, [m]);
      const cl = await cadLido(c, cad, fx);
      const doCad = Object.fromEntries(cl.vars.map(([nome, ordem]) => [nome, cl.grades.find((g) => g[0] === ordem)?.[1] ?? null]));
      expect(doCad).toEqual(await cardPorCor(c, m, fx));
      expect(doCad).toEqual({ vV: 40, vR: 60 });
    });
  });

  it("ruling 32: cores trocam de lugar (permutação) → o CAD acompanha por cor nas 2 fases (UNIQUE cad_id × variante_numero), sem 23505; só escreve a diferença (salvar sem renumerar não toca o CAD)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m } = await cardCom3(c);
      const cad = await cadDe(c, m, fx, [["vA", 1, 20], ["vV", 2, 40], ["vR", 3, 60]]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      // o payload manda as cores em OUTRA ordem: rosa, azul, verde (cada uma com o pc do card)
      await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vR", 60], ["vA", 20], ["vV", 40]])])]);
      expect(await t1Card(c, m, fx)).toEqual([["vR", 1], ["vA", 2], ["vV", 3]]);
      expect(await cardPorCor(c, m, fx)).toEqual({ vR: 60, vA: 20, vV: 40 });
      expect(await cadLido(c, cad, fx)).toEqual({ vars: [["vR", 1, 30], ["vA", 2, 10], ["vV", 3, 20]], grades: [[1, 60], [2, 20], [3, 40]] });
      // sem renumerar (so o pc muda): nenhuma DML no CAD
      const f0 = await fotoCad(c, cad);
      await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vR", 60], ["vA", 24], ["vV", 40]])])]);
      expect(await fotoCad(c, cad)).toEqual(f0);
    });
  });

  it("ruling 32: CAD com divergência legada (cor só do CAD): a cor extra fica INTOCADA (só sai do caminho se o número dela é destino de outra cor), as outras são remapeadas, nenhum erro", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m } = await cardCom3(c);
      // CAD: sem a vA (legado), com 2 cores que o BOM nao tem: vX no numero 1 (= destino da vV) e vY no 9 (livre)
      const cad = await cadDe(c, m, fx, [["vX", 1, 28], ["vV", 2, 40], ["vR", 3, 60], ["vY", 9, 8]]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]);
      expect(await t1Card(c, m, fx)).toEqual([["vV", 1], ["vR", 2]]);
      const cl = await cadLido(c, cad, fx);
      // vV 2->1 e vR 3->2 (com as grades DO CAD); a vX (legada) estava no 1 = destino da vV: vai para o proximo numero livre depois do maior do CAD (10); a vY (no 9) fica como esta
      expect(cl.vars).toEqual([["vV", 1, 20], ["vR", 2, 30], ["vY", 9, 90], ["vX", 10, 10]]);
      expect(cl.grades).toEqual([[1, 40], [2, 60], [9, 8], [10, 28]]); // a grade de cada cor foi junto (vX 28, vY 8 intocada)
    });
  });

  it("ruling 37 (menor 3): cor só do CAD SEM linha em cad_grades cujo número é destino de outra cor também sai do caminho — nunca 2 cores com o mesmo `ordem` no CAD", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m } = await cardCom3(c);
      // vX (so do CAD, SEM linha de grade) esta no numero 1 = destino da vV (que vai de 2 para 1)
      const cad = await cadDe(c, m, fx, [["vX", 1, null], ["vV", 2, 40], ["vR", 3, 60]]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]);
      const cl = await cadLido(c, cad, fx);
      expect(cl.vars.map((x) => x[0])).toEqual(["vV", "vR", "vX"]);
      expect(new Set(cl.vars.map((x) => x[1])).size).toBe(3); // nenhum `ordem` repetido
      expect(cl.vars.map((x) => [x[0], x[1]])).toEqual([["vV", 1], ["vR", 2], ["vX", 4]]); // a vX foi para o proximo livre depois do maior (3)
      expect(cl.grades).toEqual([[1, 40], [2, 60]]); // a vX nunca teve grade: continua sem
    });
  });

  it("ruling 32: CAD já enviado ao corte + renumeração = P0001 renumerar_bloqueado (nada muda); o card enviado à Explosão é PULADO pelo Salvar único, CAD intocado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m } = await cardCom3(c);
      const cad = await cadDe(c, m, fx, [["vA", 1, 20], ["vV", 2, 40], ["vR", 3, 60]], true);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      const f0 = await fotoCad(c, cad);
      const antes = await fotoCard(c, m);
      const e = await tenta(c, () => c.query(`SELECT public._e1_card_gravar_do_plano($1::uuid, $2::jsonb, null, true, null)`, [m, J([matT1(fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]));
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.msg).toMatch(/^renumerar_bloqueado: cad_enviado_corte$/);
      expect(await fotoCad(c, cad)).toEqual(f0);
      expect(await fotoCard(c, m)).toEqual(antes);
      // o card enviado a Explosao (enviado_cad) e travado para o Salvar unico: pulado, sem tocar card nem CAD
      await semJwt(c, () => c.query(`UPDATE public.modelos SET enviado_cad = true WHERE id = $1`, [m]));
      const r = await salva(c, v.col, await arvoreDe(c, v.col), null, [cardIn(v, m, [matT1(fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]);
      expect(r.pulados).toEqual([{ modelo_id: m, motivo: "enviado_cad" }]);
      expect(await fotoCad(c, cad)).toEqual(f0);
    });
  });

  it("card NÃO interno (revenda): sem \"0 = x\", sem renumerar (a ordem do payload vale), tamanhos como mandou (modo TAMANHOS); a derivação do plano não age", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c, { origem: "revenda" });
      const mat = { tipo: "tecido", numero: 1, artigo_id: fx.art, variantes: [
        { variante_tecido_id: fx.vt.vA, ordem: 1, multiplicador: 1, grade_total: 10, grades: { "34|PPP": 6, "36|PP": 4 } },
        { variante_tecido_id: fx.vt.vV, ordem: 3, multiplicador: 1, grade_total: 0, grades: {} },
      ] };
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ r: { refeitas: unknown[]; avisos: unknown[] } }>(c, `SELECT public._e1_card_gravar_do_plano($1::uuid, $2::jsonb, null, true, null) AS r`, [m, J([mat])]);
      expect(r.r.avisos).toEqual([]);
      expect(await t1Card(c, m, fx)).toEqual([["vA", 1], ["vV", 3]]); // a cor com 0 FICA e o numero 3 tambem (revenda)
      expect(await gradeCard(c, m)).toEqual({ 1: { t: 10, g: { "34|PPP": 6, "36|PP": 4 }, p: null } }); // linha sem peca nao grava (regra da gravacao unica)
      // total que nao fecha com os tamanhos em card NAO interno = recusa (o 'pc_vale' e so do interno)
      const e = await tenta(c, () => c.query(`SELECT public._e1_card_gravar_do_plano($1::uuid, $2::jsonb, null, true, null)`, [m, J([{ ...mat, variantes: [{ ...mat.variantes[0], grade_total: 11 }] }])]));
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.msg).toMatch(/^grade_nao_fecha:/);
    });
  });

  it("todas as cores a 0 SEM confirmar → P0001 hint plan_tecido_sobrescrita e NADA gravado (nem o plano); COM confirmar → card sem cores", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, v1, col } = await cenario(c);
      const arv = await arvoreDe(c, col);
      todosSlots(arv).find((s) => s.id === v1.slot)!.usar_estoque = true; // se o plano gravasse, isto apareceria
      zeraNaArvore(arv, v1.slot, fx.vt.vA);
      zeraNaArvore(arv, v1.slot, fx.vt.vV);
      const antes = await fotoCard(c, m1);
      const slotAntes = (await um<{ n: boolean }>(c, `SELECT usar_estoque AS n FROM public.plan_tecido_slots WHERE id = $1`, [v1.slot])).n;
      const e = await tenta(c, () => salva(c, col, arv, null, [cardIn(v1, m1, [matT1(fx, [["vA", 0], ["vV", 0]])])]));
      expect(e).toMatchObject({ code: "P0001", hint: "plan_tecido_sobrescrita" });
      expect(await fotoCard(c, m1)).toEqual(antes);
      expect((await um<{ n: boolean }>(c, `SELECT usar_estoque AS n FROM public.plan_tecido_slots WHERE id = $1`, [v1.slot])).n).toBe(slotAntes); // o plano também ficou como estava
      // com confirmação: o card fica sem cores de tecido (o bloco do tecido continua; D4, sem exceção)
      const r = await salva(c, col, arv, null, [cardIn(v1, m1, [matT1(fx, [["vA", 0], ["vV", 0]])], { confirmar: true })]);
      expect(r.pulados).toEqual([]);
      expect(await t1Card(c, m1, fx)).toEqual([]);
      expect(await gradeCard(c, m1)).toEqual({});
      // o plano guarda as 2 cores como "não usadas" (0 pç)
      expect(pcs(await plano(c, fx, v1.slot))).toEqual({ tecido1: [["vA", 0], ["vV", 0]] });
    });
  });

  it("cor distribuída por loja: tamanhos = Σ lojas (grava); total ≠ Σ → P0001 grade_nao_fecha ANTES de gravar; cor NÃO distribuída com tamanhos que não fecham cai no pc_vale", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }]);
      const v = await vaga(c, m);
      const LA = "11111111-1111-4111-8111-111111111111";
      const LB = "22222222-2222-4222-8222-222222222222";
      const dist = { [LA]: { base: 3, grades: Q(3), manuais: [] }, [LB]: { base: 2, grades: Q(2), manuais: [] } }; // Σ lojas = 5 por tamanho = 20
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 20, g: Q(5), dist }, { vt: "vV", t: 40, g: Q(10) }]);
      const arv = await arvoreDe(c, v.col);
      const antes = await fotoCard(c, m);
      // Σ das lojas = 24 (6 por tamanho), mas o pc diz 30: não fecha
      const e = await tenta(c, () => salva(c, v.col, arv, null, [cardIn(v, m, [matT1(fx, [["vA", 30, Q(6)], ["vV", 40]])])]));
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.msg).toMatch(/^grade_nao_fecha: v1 total 30 soma 24/);
      expect(await fotoCard(c, m)).toEqual(antes);
      // fecha (Σ = 24 = 24): os tamanhos da cor distribuída são os das lojas
      await salva(c, v.col, arv, null, [cardIn(v, m, [matT1(fx, [["vA", 24, Q(6)], ["vV", 40]])])]);
      expect(await gradeCard(c, m)).toMatchObject({ 1: { t: 24, g: Q(6) }, 2: { t: 40, g: Q(10) } });
      // a verde NÃO é distribuída: tamanhos que não fecham com o pc (1044 ≠ 41) → o pc manda (conta única), sem erro
      await salva(c, v.col, arv, null, [cardIn(v, m, [matT1(fx, [["vA", 24, Q(6)], ["vV", 41, { "34|PPP": 1000, "36|PP": 44 }]])])]);
      expect(await gradeCard(c, m)).toMatchObject({ 2: { t: 41, g: { "34|PPP": 11, "36|PP": 10, "38|P": 10, "40|M": 10 } } });
    });
  });

  // ───────────────────────────────────────────── 4) trava otimista e IDOR ─────────────────────────────────────────────
  it("P0409 com _rev_base velho: nada gravado (nem o plano, nem os cards)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, v1, col } = await cenario(c);
      const arv = await arvoreDe(c, col);
      todosSlots(arv).find((s) => s.id === v1.slot)!.usar_estoque = true; // se o plano gravasse, isto apareceria
      const rev = (await revsDe(c, col)).plan_rev;
      const antes = await fotoCard(c, m1);
      const e = await tenta(c, () => salva(c, col, arv, rev - 1, [cardIn(v1, m1, [matT1(fx, [["vA", 99], ["vV", 40]])])]));
      expect(e).toMatchObject({ code: "P0409" });
      expect(e!.msg).toMatch(/^conflito_versao:/);
      expect(await fotoCard(c, m1)).toEqual(antes);
      expect((await um<{ n: boolean }>(c, `SELECT usar_estoque AS n FROM public.plan_tecido_slots WHERE id = $1`, [v1.slot])).n).toBe(false);
      expect((await revsDe(c, col)).plan_rev).toBe(rev);
      // com o rev certo passa
      await salva(c, col, arv, rev, [cardIn(v1, m1, [matT1(fx, [["vA", 99], ["vV", 40]])])]);
      expect(await gradeCard(c, m1)).toMatchObject({ 1: { t: 99 } });
    });
  });

  it("modelo de outra loja / de outra coleção / vaga que não é dele em _cards → ignorado (nem erro, nem pulado, nada gravado)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { fx, m1, v1, v2, col } = await cenario(c);
      const outra = (await um<{ id: string }>(c, `SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1`, [T])).id;
      const alheio = await novoCard(c, { tenant: outra });
      const deOutraColecao = await novoCard(c);
      await bloco(c, deOutraColecao, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, deOutraColecao, [{ v: 1, g: Q(1), t: 4 }]);
      const vOutra = await vaga(c, deOutraColecao); // coleção própria
      const antesAlheio = await fotoCard(c, alheio);
      const antesOutra = await fotoCard(c, deOutraColecao);
      const antesM1 = await fotoCard(c, m1);
      const r = await salva(c, col, await arvoreDe(c, col), null, [
        cardIn(v1, alheio, [matT1(fx, [["vA", 77]])]), // a loja é outra
        cardIn(vOutra, deOutraColecao, [matT1(fx, [["vA", 77]])]), // a coleção é outra
        cardIn(v2, m1, [matT1(fx, [["vA", 77], ["vV", 40]])]), // m1 com a vaga de OUTRO card (m2)
      ]);
      expect(r.pulados).toEqual([]);
      expect(await fotoCard(c, alheio)).toEqual(antesAlheio);
      expect(await fotoCard(c, deOutraColecao)).toEqual(antesOutra);
      expect(await fotoCard(c, m1)).toEqual(antesM1);
      expect((await c.query(`SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = $1`, [alheio])).rowCount).toBe(0);
    });
  });

  // ───────────────────────────────────────────── 4b) isolamento por LOJA do payload (segurança) ─────────────────────────────────────────────
  it("segurança: artigo de OUTRA loja / variante de OUTRA loja / variante de OUTRO artigo → P0001 payload_invalido e NADA gravado (nem o plano); a substituta que o card já tem segue salvando; complementa de outra loja é descartado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["fB", "rosa", "forro"], ["fS", "verde", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }, { v: 2, g: Q(10), t: 40 }]);
      const v = await vaga(c, m);
      await derivaSub(c, m);
      const alheio = await um<{ art: string; vt: string; vt_art: string }>(
        c,
        `SELECT (SELECT id FROM public.artigos WHERE tenant_id <> $1 LIMIT 1) AS art, vt.id AS vt, vt.artigo_id AS vt_art FROM public.variantes_tecido vt WHERE vt.tenant_id <> $1 AND vt.artigo_id IS NOT NULL LIMIT 1`,
        [T],
      );
      expect(alheio?.art, "a cópia precisa de artigo e variante de OUTRA loja").toBeTruthy();
      const arv = await arvoreDe(c, v.col);
      todosSlots(arv).find((x) => x.id === v.slot)!.usar_estoque = true; // se o plano gravasse, isto apareceria
      const antes = await fotoCard(c, m);
      const recusa = async (materiais: unknown[], msg: RegExp) => {
        const e = await tenta(c, () => salva(c, v.col, arv, null, [cardIn(v, m, materiais)]));
        expect(e, String(msg)).toMatchObject({ code: "P0001" });
        expect(e!.msg).toMatch(msg);
        expect(await fotoCard(c, m)).toEqual(antes);
        expect((await um<{ n: boolean }>(c, `SELECT usar_estoque AS n FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).n).toBe(false); // o plano tambem ficou
      };
      const t1 = (o: { artigo?: string; vars: unknown[] }) => ({ tipo: "tecido", numero: 1, artigo_id: o.artigo ?? fx.art, variantes: o.vars });
      const vr = (id: string, t = 20) => ({ variante_tecido_id: id, multiplicador: 1, grade_total: t });
      await recusa([t1({ artigo: alheio.art, vars: [vr(fx.vt.vA)] })], /^payload_invalido: artigo de outra loja$/);
      await recusa([t1({ vars: [vr(alheio.vt)] })], /^payload_invalido: variante de outra loja$/);
      await recusa([t1({ vars: [vr(fx.vt.vA), vr("nao-e-uuid")] })], /^payload_invalido: variante de outra loja$/); // id que nao e uuid = recusa limpa, nunca 22P02
      await recusa([t1({ vars: [vr(fx.vt.vA), vr(fx.vt.fB)] })], /^payload_invalido: variante de outro artigo$/); // fB e do artigo do forro; NAO estava no bloco
      // a variante SUBSTITUTA que o card JA tem no bloco (de outro artigo) segue valendo; o resto salva normalmente
      await bloco(c, m, fx, "forro", 1, [["fS", 1, null]], fx.artF);
      await semJwt(c, async () => {
        const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [m])).id;
        await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 3, 1)`, [mt, fx.vt.fS]); // substituta legada no Tecido 1
      });
      await semeia(c, m, [{ v: 3, g: Q(2), t: 8 }]);
      const arv2 = await arvoreDe(c, v.col);
      const forroOk = { tipo: "forro", numero: 1, artigo_id: fx.artF, variantes: [{ variante_tecido_id: fx.vt.fS, multiplicador: 1, grade_total: 0, complementa_variante_ids: [alheio.vt, fx.vt.vA] }] };
      const r = await salva(c, v.col, arv2, null, [cardIn(v, m, [t1({ vars: [vr(fx.vt.vA), vr(fx.vt.vV, 40), vr(fx.vt.fS, 8)] }), forroOk])]);
      expect(r.pulados).toEqual([]);
      expect((await t1Card(c, m, fx)).map((x) => x[0])).toEqual(["vA", "vV", "fS"]); // a substituta ficou
      // `complementa_variante_ids`: o id de outra loja foi DESCARTADO (so entra cor real do Tecido 1 do payload)
      const lig = (await c.query(`SELECT mtv.complementa_variante_ids AS c FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro'`, [m])).rows;
      expect(lig.map((x) => (x.c as string[]).map((i) => fx.nome[i]))).toEqual([["vA"]]);
    });
  });

  it("segurança: _e1_card_vinculos_oc só liga OC da MESMA loja do card (OC de outra loja na lista da vaga é ignorada)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }]);
      const v = await vaga(c, m);
      const alheia = await um<{ id: string; tenant_id: string } | undefined>(c, `SELECT id, tenant_id FROM public.ocs_tecido WHERE tenant_id <> $1 LIMIT 1`, [T]);
      expect(alheia, "a cópia precisa de uma OC de OUTRA loja").toBeTruthy();
      await semJwt(c, async () => {
        await c.query(`INSERT INTO public.plan_tecido_slot_oc (tenant_id, colecao_id, slot_id, oc_tecido_id) VALUES ($1, $2, $3, $4)`, [T, v.col, v.slot, alheia!.id]);
        await c.query(`SELECT public._e1_card_vinculos_oc($1::uuid, $2::uuid)`, [v.slot, m]);
      });
      expect((await c.query(`SELECT 1 FROM public.modelo_tecido_oc_links WHERE modelo_id = $1`, [m])).rowCount).toBe(0);
    });
  });

  // ───────────────────────────────────────────── 5) o aplicar antigo e o criar card ─────────────────────────────────────────────
  it("aba velha: plan_tecido_aplicar_ao_modelo com 74 + tamanhos de 1044 grava 8/16/25/25/0/0 (par quebrado vira pç + conta única)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c, { prop: PROP_1233 });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: Q(5), t: 20 }]);
      const v = await vaga(c, m);
      await comoUsuario(c, USER_TESTE);
      // a aba velha manda `ordem`, o pç (74) e tamanhos que somam 1044 (par quebrado)
      const mat = { tipo: "tecido", numero: 1, artigo_id: fx.art, variantes: [{ variante_tecido_id: fx.vt.vA, ordem: 1, multiplicador: 1, grade_total: 74, grades: { "34|PPP": 1000, "36|PP": 44 } }] };
      await c.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, false)`, [v.slot, J([mat])]);
      const g = await gradeCard(c, m);
      expect(g[1].t).toBe(74);
      expect(g[1].g).toEqual({ "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25 });
      expect(pcs(await plano(c, fx, v.slot))).toEqual({ tecido1: [["vA", 74]] });
      // a guarda de hoje segue valendo no aplicar antigo: zerar a grade sem confirmar = P0001 plan_tecido_sobrescrita
      const e = await tenta(c, () => c.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, false)`, [v.slot, J([{ ...mat, variantes: [{ ...mat.variantes[0], grade_total: 0, grades: {} }] }])]));
      expect(e).toMatchObject({ code: "P0001", hint: "plan_tecido_sobrescrita" });
      expect((await gradeCard(c, m))[1].t).toBe(74);
    });
  });

  it("criar card leva a proporção da vaga; a grade sai pela conta única e a vaga fica derivada do card", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const v = await vaga(c, null, { prop: PROP_1233 }); // vaga SEM card, proporção só na vaga
      const mid = (await um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v.slot, nome: "ITEST-E1B4 criado", materiais: [matT1(fx, [["vA", 74], ["vV", 0]])] })])).m;
      expect(await propCard(c, mid)).toEqual(PROP_1233);
      // "0 = x" também vale ao criar: a verde (0 pç) não entra no card
      expect(await t1Card(c, mid, fx)).toEqual([["vA", 1]]);
      expect(await gradeCard(c, mid)).toMatchObject({ 1: { t: 74, g: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25 } } });
      // a vaga ficou ligada ao card e a cópia do plano é a derivada dele
      expect((await um<{ m: string }>(c, `SELECT modelo_id AS m FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).m).toBe(mid);
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).p).toEqual(PROP_1233);
      // payload SEM proporção e vaga sem proporção: o card nasce com `{}` (o default de hoje)
      const v2 = await vaga(c, null, { col: v.col, slotIndex: 1 });
      const m2 = (await um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v2.slot, nome: "ITEST-E1B4 criado 2", materiais: [matT1(fx, [["vA", 10]])] })])).m;
      expect(await propCard(c, m2)).toEqual({});
    });
  });

  it("T9 — o 'Criar card(s)' da TELA manda `materiaisDoSlot` (T1 sem tamanhos): §13 (delta da sobra) — SEM confirmação a sobra pela proporção não é repartida nem gravada (`sobra_nao_confirmada`, nada é criado); COM `confirma_sobra: true` a grade sai pela conta nova (8/16/24/24, total 74) com a marca; a cor com 0 pç não entra no card", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const v = await vaga(c, null, { prop: PROP_1233 }); // vaga SEM card, proporção 1-2-3-3 SÓ na vaga (já salva: o `ensureSaved` da tela antecede o Criar)
      const slotTela = {
        id: v.slot, modelo_id: null, nome: "ITEST-E1B4 criado pela tela", proporcoes: PROP_1233 as Record<string, number>, tamanho_tipo: "letra" as const,
        materiais: [{ tipo: "tecido" as const, numero: 1, artigo_id: fx.art, consumo: 1.4, loss_percent: 5, ordem: 0, variantes: [
          { variante_tecido_id: fx.vt.vA, cor_id: fx.cor.azul, cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {} as Record<string, number>, grade_total: 74 },
          { variante_tecido_id: fx.vt.vV, cor_id: fx.cor.verde, cor_apelido_id: null, ordem: 2, multiplicador: 1, grades: {} as Record<string, number>, grade_total: 0 },
        ] }],
      };
      const criar = (materiais: unknown) => um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v.slot, nome: "ITEST-E1B4 criado pela tela", materiais })]);
      // (a) SEM a confirmação do diálogo: a tela manda `confirma_sobra: false` na cor do Tecido 1 e o servidor RECUSA (74 em 1-2-3-3 = 8/16/24/24 + sobra 2, §13.1/13.2) — não reparte a sobra (antes: 8/16/25/25) e nada é criado
      const semConfirmar = materiaisDoSlot(slotTela as never, true);
      expect(JSON.stringify(semConfirmar)).not.toContain("grades"); // nenhum tamanho vai: o banco destrincha
      expect(semConfirmar[0].variantes.map((x) => x.confirma_sobra)).toEqual([false, false]);
      const recusa = await tenta(c, () => criar(semConfirmar));
      expect(recusa).not.toBeNull();
      expect(recusa!.code).toBe("P0001");
      expect(recusa!.msg).toContain("sobra_nao_confirmada");
      expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST-E1B4 criado pela tela'`, [T])).n)).toBe(0);
      // (b) COM a confirmação (a cor `vA` confirmada no diálogo → `confirma_sobra: true`): a conta nova, o total digitado e a marca de quem confirmou
      const confirmadas = new Set([chaveSobra(v.slot, slotTela.materiais[0].variantes[0] as never)]);
      const materiais = materiaisDoSlot(slotTela as never, true, confirmadas);
      expect(materiais[0].variantes.map((x) => x.confirma_sobra)).toEqual([true, false]); // a verde (0 pç) nunca leva `true`
      expect(JSON.stringify(materiais)).not.toContain("grades");
      const mid = (await criar(materiais)).m;
      expect(await propCard(c, mid)).toEqual(PROP_1233);
      expect(await t1Card(c, mid, fx)).toEqual([["vA", 1]]); // a verde (0 pç) NÃO entrou no card (P3 = B)
      expect(await gradeCard(c, mid)).toEqual({ 1: { t: 74, g: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24 }, p: null } }); // conta NOVA (§13.1): 72 nos tamanhos, 74 digitado (um split por igual daria 19/19/18/18; o maior resto, 8/16/25/25)
      expect((await um<{ ok: boolean }>(c, `SELECT sobra_confirmada_em IS NOT NULL AS ok FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 1`, [mid])).ok).toBe(true); // a confirmação ficou gravada
    });
  });

  it("_e1_card_ligar_forros (ruling 28): liga o forro e o tecido nr>=2 pela cor base; a ENTRETELA fica intocada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"], ["fA", "azul", "forro"], ["tA", "azul", "t2"], ["eV", "verde", "ent"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await bloco(c, m, fx, "tecido", 2, [["tA", 1, null]], fx.art2);
      await bloco(c, m, fx, "forro", 1, [["fA", 1, null]], fx.artF);
      await bloco(c, m, fx, "entretela", 1, [["eV", 1, null]], fx.artE);
      await semJwt(c, () => c.query(`SELECT public._e1_card_ligar_forros($1::uuid)`, [m]));
      const l = (await c.query(`SELECT mt.tipo, mt.numero, mtv.complementa_variante_ids AS c FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 ORDER BY mt.tipo, mt.numero`, [m])).rows;
      const nomes = (r: { c: string[] | null }) => (r.c ? r.c.map((i) => fx.nome[i]) : null);
      expect(l.map((x) => [x.tipo, x.numero, nomes(x)])).toEqual([["entretela", 1, null], ["forro", 1, ["vA"]], ["tecido", 1, null], ["tecido", 1, null], ["tecido", 2, ["vA"]]]);
    });
  });

  // ───────────────────────────────────────────── 6) ACL, portões, idempotência e volta ─────────────────────────────────────────────
  it("ACL e atributos: as 3 internas DEFINER, search_path=public, EXECUTE só service_role (anon/authenticated/PUBLIC sem); o wrapper authenticated + service_role, sem anon/PUBLIC; md5 = E1_MD5; 1 assinatura de cada; as 4 intocadas seguem no md5 de hoje", async () => {
    await withTx(async (c) => {
      await prepara(c, true); // pino do texto desta migration (LIFO ao nível da 160000)
      const r = reg();
      for (const s of [...NOVAS, ...CORES]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      for (const [s, m] of INTOCADAS) expect(await md5Fn(c, s), s).toBe(m);
      for (const s of NOVAS) {
        const p = await um<{ definer: boolean; cfg: string[]; acl: string[]; vol: string }>(c, `SELECT prosecdef AS definer, proconfig AS cfg, (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(proacl) a) AS acl, provolatile AS vol FROM pg_proc WHERE oid = to_regprocedure($1)`, [s]);
        expect(p.definer, s).toBe(true);
        expect(p.cfg, s).toEqual(["search_path=public"]);
        expect(p.vol, s).toBe("v");
        const wrapper = s === SIG_WRAP;
        expect(p.acl, s).toEqual(wrapper ? ["authenticated=X/postgres", "postgres=X/postgres", "service_role=X/postgres"] : ["postgres=X/postgres", "service_role=X/postgres"]);
        for (const [papel, esperado] of [["anon", false], ["authenticated", wrapper], ["service_role", true]] as [string, boolean][]) {
          expect((await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS ok`, [papel, s])).ok, `${papel} ${s}`).toBe(esperado);
        }
        expect((await um<{ ok: boolean }>(c, `SELECT NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0) AS ok`, [s])).ok, `PUBLIC ${s}`).toBe(true);
      }
      for (const s of CORES) {
        for (const papel of ["anon"] as const) expect((await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS ok`, [papel, s])).ok, `${papel} ${s}`).toBe(false);
      }
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY($1)`, [["_e1_card_vinculos_oc", "_e1_card_gravar_do_plano", "_salvar_plan_tecido_cards_core", "salvar_plan_tecido_cards"]])).n).toBe(4);
    });
  });

  it("mod-1-gates da RPC nova: módulo desligado → 42501 modulo_desligado: otb (criacao desligado → a mensagem de hoje); super admin passa; sem a página → portão de PÁGINA", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await prepUsuario(c, [PAG]);
      const CH = `select public.salvar_plan_tecido_cards('${RAND}'::uuid, '{}'::jsonb, null::int, '[]'::jsonb)`;
      const [sig, info] = Object.entries(MOD1_PLAN_TECIDO_CARDS)[0];
      expect(sig).toBe(SIG_WRAP);
      expect(info.modulos).toEqual(["otb"]);
      await jwt(c, null);
      await modulos(c, T, { ...todos(true), otb: false });
      await jwt(c, U_COMUM);
      expect(txt(await como(c, "authenticated", CH))).toBe("42501 modulo_desligado: otb");
      await jwt(c, null);
      await modulos(c, T, { ...todos(true), criacao: false });
      await jwt(c, U_COMUM);
      expect(txt(await como(c, "authenticated", CH))).toBe("42501 Módulo criacao não habilitado para esta loja"); // o MESMO texto de salvar_plan_tecido
      // mesma resposta que o Salvar de hoje (portões idênticos)
      expect(txt(await como(c, "authenticated", `select public.salvar_plan_tecido('${RAND}'::uuid, '{}'::jsonb, null::int)`))).toBe("42501 Módulo criacao não habilitado para esta loja");
      // com tudo ligado e o módulo otb desligado, o SUPER ADMIN passa o portão de módulo (atalho de tenant_module_enabled)
      await jwt(c, null);
      await modulos(c, T, { ...todos(true), otb: false });
      await jwt(c, SUPER);
      expect(txt(await como(c, "authenticated", CH))).not.toMatch(/modulo_desligado/);
      // ACL gravada em mod-1-dados = a viva
      const p = await um<{ acl: string; definer: boolean }>(c, `SELECT proacl::text AS acl, prosecdef AS definer FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_WRAP]);
      expect([p.acl, p.definer]).toEqual([info.acl, info.definer]);
    });
  });

  it("seg-s3d da RPC nova: sem a página → 42501 sem_permissao_pagina: criacao_plan_tecido; só VER → idem; com a página (editar), admin e super → passam o portão", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await prepUsuario(c, [PAG]);
      await jwt(c, null);
      await modulos(c, T, todos(true));
      const paginas = S3D_PLAN_TECIDO_CARDS[SIG_WRAP];
      expect(paginas).toEqual(["criacao_plan_tecido"]);
      expect(S3D_PLAN_TECIDO_CARDS["public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)"]).toEqual([]);
      const CH = `select public.salvar_plan_tecido_cards('${RAND}'::uuid, '{}'::jsonb, null::int, '[]'::jsonb)`;
      const NEGP = `42501 sem_permissao_pagina: ${paginas.join("|")}`;
      await jwt(c, U_COMUM);
      await perms(c, U_COMUM, []);
      expect(txt(await como(c, "authenticated", CH))).toBe(NEGP);
      await perms(c, U_COMUM, [[PAG, false]]);
      expect(txt(await como(c, "authenticated", CH))).toBe(NEGP);
      await perms(c, U_COMUM, [["entrada_oc_tecido", true], ["producao_terceirizados", true]]);
      expect(txt(await como(c, "authenticated", CH))).toBe(NEGP); // página de outra área
      await perms(c, U_COMUM, [[PAG, true]]);
      expect(txt(await como(c, "authenticated", CH))).not.toMatch(/sem_permissao_pagina/); // passa o portão (o erro, se houver, é o da coleção inexistente)
      await jwt(c, SUPER);
      expect(txt(await como(c, "authenticated", CH))).not.toMatch(/sem_permissao_pagina/);
    });
  });

  it("idempotente e volta: reaplicar não muda nada; o _down devolve os 4 textos de ANTES e DROPa as 4 novas; reaplicar a ida volta ao DEPOIS; o _down é idempotente", async () => {
    await withTx(async (c) => {
      await prepara(c, true); // pino do texto desta migration (LIFO ao nível da 160000)
      const r = reg();
      const snap = async () => {
        const o: Record<string, string | null> = {};
        for (const s of [...NOVAS, ...CORES]) o[s] = await md5Fn(c, s);
        return o;
      };
      const depois = await snap();
      for (const s of [...NOVAS, ...CORES]) expect(depois[s], s).toBe(r[s].depois);
      await aplicarArquivo(c, MIG); // idempotente: tudo no DEPOIS = no-op
      expect(await snap()).toEqual(depois);
      await voltaE1SePreciso(c, "150000"); // 160000 e o que vier depois saem (LIFO)
      const antes = await snap();
      for (const s of CORES) expect(antes[s], s).toBe(r[s].antes);
      for (const s of NOVAS) expect(antes[s], s).toBeNull();
      await aplicarArquivo(c, DOWN); // _down idempotente (tudo no ANTES = no-op)
      expect(await snap()).toEqual(antes);
      await aplicarArquivo(c, MIG);
      expect(await snap()).toEqual(depois);
      // o _down recusa se alguém mexeu num dos textos
      await c.query(`CREATE OR REPLACE FUNCTION public._plan_tecido_gravar_bom_core(_modelo uuid, _materiais jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ begin null; end $f$`);
      const e = await tenta(c, () => aplicarArquivo(c, DOWN));
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.msg).toMatch(/e1b4_down/);
    });
  });

  it("a ida recusa (P0001 e1b4_dep, nada muda) com uma dependência fora do texto esperado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await voltaE1SePreciso(c, "150000");
      await c.query(`CREATE OR REPLACE FUNCTION public._e1_atende_auto(_t1 jsonb, _bloco jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ select '{}'::jsonb $f$`);
      const e = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.msg).toMatch(/e1b4_dep/);
    });
  });
});

// ───────────────────────────────────────────── helpers de papel/portões (como nos mod-1-gates/seg-s3d) ─────────────────────────────────────────────
const PAG = "criacao_plan_tecido";
const SUPER = USER_TESTE;
const U_COMUM = "0e1b4000-0000-4000-8000-0000000000c1";
const RAND = "00000000-0e1b-4000-8000-00000000dead";
const TODOS_MODULOS = ["cadastro", "entrada_saida", "criacao", "producao", "financeiro", "dashboard", "otb", "produto_acabado", "produto_importado"];
type Linha = Record<string, unknown>;
type Resp = { ok: true; rows: Linha[] } | { ok: false; code: string; msg: string };
async function como(c: PgClient, role: "authenticated" | null, sql: string, params: unknown[] = []): Promise<Resp> {
  await c.query("SAVEPOINT e1b4_papel");
  try {
    if (role) await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    if (role) await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT e1b4_papel");
    return { ok: true, rows: r.rows };
  } catch (e) {
    const er = e as { code?: string; message?: string };
    await c.query("ROLLBACK TO SAVEPOINT e1b4_papel");
    await c.query("RELEASE SAVEPOINT e1b4_papel");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const txt = (r: Resp) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);
async function jwt(c: PgClient, uid: string | null): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
}
const todos = (v: boolean) => Object.fromEntries(TODOS_MODULOS.map((m) => [m, v]));
async function modulos(c: PgClient, t: string, mods: Record<string, boolean>): Promise<void> {
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || $2::jsonb WHERE tenant_id = $1`, [t, JSON.stringify(mods)]));
}
async function perms(c: PgClient, uid: string, paginas: [string, boolean][]): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
    for (const [p, ed] of paginas) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, $4)`, [uid, T, p, ed]);
  });
}
/** Usuário COMUM da loja com as páginas dadas (editar) e os módulos todos ligados. */
async function prepUsuario(c: PgClient, paginas: string[]): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
    await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E1B4 comum', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U_COMUM, T, `${U_COMUM}@teste`]);
    await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, SUPER]);
  });
  await perms(c, U_COMUM, paginas.map((p) => [p, true] as [string, boolean]));
  await modulos(c, T, todos(true));
}

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 2 conexões REAIS (ruling 30): dois Salvares únicos da MESMA coleção se serializam em `colecoes` (FOR UPDATE, sempre), sem 40P01, e os cards são travados em ordem de id. COMMIT real na cópia
// (a 2ª sessão não enxerga txn aberta): semente committada com o marcador abaixo e APAGADA no fim. Usa a função VIVA da cópia (a 160000 tem de estar aplicada com o md5 de E1_MD5; o teste NUNCA
// aplica migration). Só na cópia local.
const MARCA = "ITEST-E1B4-CONC";
describe.skipIf(!RODA)("E1 T4 — ordem de travas do Salvar único (ruling 30): 2 conexões reais, COMMIT real na cópia (limpo no fim)", () => {
  let admin: Client;
  let userLoja = "";
  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl()!, ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
    return (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
  }
  async function esperaBloqueada(pid: number): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted", [pid]);
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("a sessão não ficou esperando a trava da outra");
  }
  async function fecha(...cs: Client[]): Promise<void> {
    for (const c of cs) {
      try {
        await c.query("ROLLBACK");
      } catch {
        /* ignore */
      }
      await c.end().catch(() => {});
    }
  }
  type Sem = { fx: Fx; ms: string[]; col: string; vagas: Vaga[]; ids: string[] };
  async function semeia2(): Promise<Sem> {
    const suf = Math.random().toString(36).slice(2, 8);
    const id = async (sql: string, p: unknown[]) => (await admin.query(sql, p)).rows[0].id as string;
    const cor = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} cor ${suf}`]);
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `${MARCA} art ${suf}`]);
    const vA = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `${MARCA} vA ${suf}`, cor]);
    const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} col ${suf}`]);
    const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
    const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan]);
    const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub]);
    const ms: string[] = [];
    const vagas: Vaga[] = [];
    for (let i = 0; i < 2; i++) {
      const m = await id(`INSERT INTO public.modelos (tenant_id, nome, origem, proporcoes, tamanho_tipo, colecao_id) VALUES ($1, $2, 'interno', $3::jsonb, 'letra', $4) RETURNING id`, [T, `${MARCA} card ${i} ${suf}`, J(PROP_1111), col]);
      const mt = await id(`INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [m, art]);
      await admin.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)`, [mt, vA]);
      await admin.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 20)`, [m, J(Q(5))]);
      const slot = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, $3, 'vaga conc', $4) RETURNING id`, [T, lin, i, m]);
      ms.push(m);
      vagas.push({ col, plan, slot });
    }
    const fx: Fx = { art, art2: art, artF: art, artE: art, cor: { azul: cor }, vt: { vA }, nome: { [vA]: "vA" } };
    return { fx, ms, col, vagas, ids: [col, plan, art, vA, cor, ...ms] };
  }
  async function limpa(s: Sem): Promise<void> {
    const ig = (p: Promise<unknown>) => p.catch(() => {});
    await ig(admin.query(`DELETE FROM public.colecoes WHERE id = $1`, [s.col]));
    for (const m of s.ms) await ig(admin.query(`DELETE FROM public.cad WHERE modelo_id = $1`, [m]));
    for (const m of s.ms) await ig(admin.query(`DELETE FROM public.modelos WHERE id = $1`, [m]));
    await ig(admin.query(`DELETE FROM public.variantes_tecido WHERE artigo_id = $1`, [s.fx.art]));
    await ig(admin.query(`DELETE FROM public.artigos WHERE id = $1`, [s.fx.art]));
    await ig(admin.query(`DELETE FROM public.cores WHERE id = $1`, [s.fx.cor.azul]));
    await ig(admin.query(`DELETE FROM public.audit_log WHERE registro_id = ANY($1::uuid[]) OR dados::text LIKE $2`, [s.ids, `%${MARCA}%`]));
  }
  /** O Salvar único da coleção semente (a árvore = a do banco; os cards na ORDEM dada). */
  const chama = async (c: Client, s: Sem, pc: number[], ordem: number[]) => {
    const arv = (await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [s.col])).a;
    const cards = ordem.map((i) => cardIn(s.vagas[i], s.ms[i], [matT1(s.fx, [["vA", pc[i]]])]));
    return c.query(`SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb) AS r`, [s.col, J(arv), J(cards)]);
  };

  beforeAll(async () => {
    admin = await conectar();
    const vivo = await md5Fn(admin, SIG_CORE);
    if (!md5E1Sucessor(SIG_CORE, reg()[SIG_CORE].depois).includes(vivo)) throw new Error(`a 20261231160000 não está aplicada na cópia com o texto do repositório (core ${vivo}) — aplique-a (o teste nunca aplica migration)`);
    const u = await admin.query(`SELECT id FROM public.users WHERE tenant_id = $1 ORDER BY created_at LIMIT 1`, [T]);
    if (!u.rows[0]) throw new Error("o teste de 2 conexões precisa de um usuário da loja de teste em public.users (get_user_tenant_id) — nenhum encontrado");
    userLoja = u.rows[0].id as string;
    await admin.query(`DELETE FROM public.colecoes WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.variantes_tecido WHERE nome_variante LIKE $1`, [`${MARCA}%`]);
    await admin.query(`DELETE FROM public.artigos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.cores WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
  });
  afterAll(async () => {
    if (admin) await admin.end().catch(() => {});
  });

  it("2 Salvares da mesma coleção com os cards em ORDEM OPOSTA: o 2º espera o 1º (trava de `colecoes`), passa depois e vence; nenhum 40P01; os dois cards ficam com o valor do 2º", async () => {
    const s = await semeia2();
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(a);
      await chama(a, s, [30, 30], [0, 1]); // grava e SEGURA a coleção e os cards até o COMMIT
      const pidB = await abre(b);
      const pb = chama(b, s, [40, 40], [1, 0]); // outra ordem de cards: se travasse o card ANTES da coleção, seria deadlock
      await esperaBloqueada(pidB);
      expect((await admin.query(`SELECT count(*)::int AS n FROM public.modelo_grades WHERE modelo_id = ANY($1::uuid[]) AND grade_total = 40`, [s.ms])).rows[0].n).toBe(0); // B ainda não gravou
      await a.query("COMMIT");
      await pb; // sem erro: nenhuma das duas foi vítima de deadlock
      await b.query("COMMIT");
      const r = await admin.query(`SELECT grade_total AS t FROM public.modelo_grades WHERE modelo_id = ANY($1::uuid[]) ORDER BY modelo_id`, [s.ms]);
      expect(r.rows.map((x) => x.t)).toEqual([40, 40]);
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  // ───────────────────────────────────────────── rulings 35/36: o Enviar à Explosão × o Salvar único / o aplicar antigo (2 conexões reais) ─────────────────────────────────────────────
  /** Semente COMMITTADA: card interno (T1 = azul 20 + verde 40 + rosa 60, proporção 1-1-1-1, aprovado), a vaga dele e, com `comCad`, o CAD (T1 + grade planejada) como o Sheet o grava. */
  async function semeia3(comCad: boolean): Promise<Sem & { cad: string | null; slot: string }> {
    const suf = Math.random().toString(36).slice(2, 8);
    const id = async (sql: string, p: unknown[]) => (await admin.query(sql, p)).rows[0].id as string;
    const cor: Record<string, string> = {};
    for (const n of ["azul", "verde", "rosa"]) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} cor ${n} ${suf}`]);
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `${MARCA} art ${suf}`]);
    const vt: Record<string, string> = {};
    const nome: Record<string, string> = {};
    for (const [n, c] of [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"]]) {
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `${MARCA} ${n} ${suf}`, cor[c]]);
      nome[vt[n]] = n;
    }
    const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} col ${suf}`]);
    const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
    const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan]);
    const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub]);
    const m = await id(`INSERT INTO public.modelos (tenant_id, nome, origem, proporcoes, tamanho_tipo, colecao_id, status_desenvolvimento, status_planejamento) VALUES ($1, $2, 'interno', $3::jsonb, 'letra', $4, 'aprovado', 'aprovado') RETURNING id`, [T, `${MARCA} card ${suf}`, J(PROP_1111), col]);
    const mt = await id(`INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [m, art]);
    const pcs3: [string, number, number][] = [["vA", 1, 20], ["vV", 2, 40], ["vR", 3, 60]];
    for (const [n, o, pc] of pcs3) {
      await admin.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, $3, 1)`, [mt, vt[n], o]);
      await admin.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, $4)`, [m, o, J(Q(pc / 4)), pc]);
    }
    const slot = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, 0, 'vaga conc', $3) RETURNING id`, [T, lin, m]);
    let cad: string | null = null;
    if (comCad) {
      cad = await id(`INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, m]);
      const ct = await id(`INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad) VALUES ($1, $2, 1, 'tecido', 0) RETURNING id`, [cad, art]);
      for (const [n, o, pc] of pcs3) {
        await admin.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada) VALUES ($1, $2, $3, 1, 0, 0, 0)`, [ct, vt[n], o]);
        await admin.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)`, [cad, o, J(Q(pc / 4)), pc]);
      }
    }
    const fx: Fx = { art, art2: art, artF: art, artE: art, cor, vt, nome };
    return { fx, ms: [m], col, vagas: [{ col, plan, slot }], ids: [col, plan, art, ...Object.values(vt), ...Object.values(cor), m], cad, slot };
  }
  /** O Salvar único que tira a vA (0 pç) e renumera: vV vira 1 e vR vira 2. */
  const salvaSemA = async (c: Client, s: Sem) => {
    const arv = (await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [s.col])).a;
    return c.query(`SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb) AS r`, [s.col, J(arv), J([cardIn(s.vagas[0], s.ms[0], [matT1(s.fx, [["vA", 0], ["vV", 40], ["vR", 60]])])])]);
  };
  /** Card e CAD por cor, lidos como outra sessão enxerga (committed): [nome, ordem, total da grade]. */
  async function estadoPorCor(s: Sem & { cad: string | null }) {
    const card = (await admin.query(`SELECT mtv.variante_tecido_id AS vt, mtv.ordem, (SELECT g.grade_total FROM public.modelo_grades g WHERE g.modelo_id = $1 AND g.variante_numero = mtv.ordem LIMIT 1) AS t
                                       FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mtv.ordem`, [s.ms[0]])).rows.map((r) => [s.fx.nome[r.vt], r.ordem, r.t] as [string, number, number | null]);
    const cad = s.cad
      ? (await admin.query(`SELECT x.variante_tecido_id AS vt, x.ordem, (SELECT g.grade_total_planejada FROM public.cad_grades g WHERE g.cad_id = $1 AND g.variante_numero = x.ordem LIMIT 1) AS t
                              FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = $1 AND ct.tipo = 'tecido' AND ct.numero = 1 ORDER BY x.ordem`, [s.cad])).rows.map((r) => [s.fx.nome[r.vt], r.ordem, r.t] as [string, number, number | null])
      : [];
    return { card, cad };
  }
  const cadDoCard = async (s: Sem): Promise<string | null> => (await admin.query(`SELECT id FROM public.cad WHERE modelo_id = $1`, [s.ms[0]])).rows[0]?.id ?? null;

  it("ruling 35: o Enviar à Explosão (CAD existente) tem a chave do card + a linha do cad e depois quer `modelos`; o Salvar único que renumera ESPERA na chave do card (antes de travar `modelos`) → nenhum 40P01 e o Salvar passa depois", async () => {
    const s = await semeia3(true);
    const a = await conectar();
    const b = await conectar();
    try {
      const m = s.ms[0];
      await abre(a);
      // a sequencia de travas do Enviar no caminho CAD existente: chave do card -> chave do CAD -> linha do cad -> (UPDATE) modelos
      await a.query(`SELECT pg_advisory_xact_lock(hashtext('cad:modelo_id:' || $1::text))`, [m]);
      await a.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [s.cad]);
      await a.query(`SELECT 1 FROM public.cad WHERE id = $1 FOR UPDATE`, [s.cad]);
      const pidB = await abre(b);
      const pb = salvaSemA(b, s);
      pb.catch(() => {});
      await esperaBloqueada(pidB); // o Salvar esta parado na chave do card (SEM ter travado `modelos`)
      await a.query(`SELECT 1 FROM public.modelos WHERE id = $1 FOR UPDATE`, [m]); // o UPDATE modelos do Enviar: sem a ordem certa seria o AB/BA (40P01)
      await a.query("COMMIT");
      await pb;
      await b.query("COMMIT");
      const e = await estadoPorCor({ ...s, cad: s.cad });
      expect(e.card).toEqual([["vV", 1, 40], ["vR", 2, 60]]);
      expect(e.cad).toEqual([["vV", 1, 40], ["vR", 2, 60]]); // o CAD acompanhou por cor
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  it("ruling 35 (outra ordem): o Salvar único que renumera segura o card; o Enviar à Explosão REAL (CAD existente) espera, passa depois e o CAD enviado = o card por cor; nenhum 40P01", async () => {
    const s = await semeia3(true);
    const a = await conectar();
    const b = await conectar();
    try {
      const m = s.ms[0];
      await abre(a);
      await salvaSemA(a, s); // grava e SEGURA a colecao, a chave do card, o card e o cad
      const pidB = await abre(b);
      const pb = b.query(`SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null)`, [m]);
      pb.catch(() => {});
      await esperaBloqueada(pidB);
      await a.query("COMMIT");
      await pb;
      await b.query("COMMIT");
      expect((await admin.query(`SELECT enviado_cad FROM public.modelos WHERE id = $1`, [m])).rows[0].enviado_cad).toBe(true);
      const e = await estadoPorCor(s);
      expect(e.card).toEqual([["vV", 1, 40], ["vR", 2, 60]]);
      expect(e.cad).toEqual([["vV", 1, 40], ["vR", 2, 60]]);
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  it("ruling 36: aplicar antigo × Enviar à Explosão (CAD NOVO), nas 2 ordens: o CAD criado = o card por cor depois dos dois commits (o aplicar relê enviado_cad com a trava e recusa se o Enviar passou na frente)", async () => {
    // ordem 1: o aplicar na frente (segura a chave do card); o Enviar espera, depois copia o BOM JA renumerado
    {
      const s = await semeia3(false);
      const a = await conectar();
      const b = await conectar();
      try {
        const m = s.ms[0];
        await abre(a);
        await a.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, false)`, [s.slot, J([matT1(s.fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]);
        const pidB = await abre(b);
        const pb = b.query(`SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null)`, [m]);
        pb.catch(() => {});
        await esperaBloqueada(pidB);
        await a.query("COMMIT");
        await pb;
        await b.query("COMMIT");
        const cad = await cadDoCard(s);
        const e = await estadoPorCor({ ...s, cad });
        expect(e.card).toEqual([["vV", 1, 40], ["vR", 2, 60]]);
        expect(e.cad).toEqual([["vV", 1, 40], ["vR", 2, 60]]);
      } finally {
        await fecha(a, b);
        await limpa(s);
      }
    }
    // ordem 2: o Enviar na frente (CAD novo com o BOM de ANTES); o aplicar espera, relê enviado_cad = true e RECUSA (42501) - o card nao e renumerado por baixo do CAD
    {
      const s = await semeia3(false);
      const a = await conectar();
      const b = await conectar();
      try {
        const m = s.ms[0];
        await abre(a);
        await a.query(`SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null)`, [m]);
        const pidB = await abre(b);
        const pb = b.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, false)`, [s.slot, J([matT1(s.fx, [["vA", 0], ["vV", 40], ["vR", 60]])])]).then(() => null, (er: { code?: string; message?: string }) => er);
        await esperaBloqueada(pidB);
        await a.query("COMMIT");
        const er = await pb;
        expect(er?.code).toBe("42501");
        expect(String(er?.message)).toMatch(/Explos/);
        await b.query("ROLLBACK");
        const cad = await cadDoCard(s);
        const e = await estadoPorCor({ ...s, cad });
        expect(e.card).toEqual([["vA", 1, 20], ["vV", 2, 40], ["vR", 3, 60]]); // o card ficou como o CAD o copiou
        expect(e.cad).toEqual(e.card);
      } finally {
        await fecha(a, b);
        await limpa(s);
      }
    }
  }, 90_000);
});

// ───────────────────────────────────────────── LOSS no CAD (Deploy A2, 375000) ─────────────────────────────────────────────
// Dono 18/dez, opção A: mudar a "% Loss" no Plan. Tecido muda junto a "% Loss CAD", enquanto o produto não foi para a Explosão; custo fechado não deixa mudar consumo nem perda.
describe.skipIf(!RODA)("LOSS no CAD (375000) — a perda mudada no Plan. Tecido vale também no CAD e sobrevive ao Salvar da ficha", () => {
  const M375 = E1_MIGS.find((m) => m.id === "375000")!;
  const M176 = E1_MIGS.find((m) => m.id === "176000")!;
  type Cad = { consumo: number; loss: number; corte?: boolean; tipo?: string; metragem?: number };
  /** O cenário-base com o CAD do card m1 (a linha do Tecido 1 com consumo/perda dados e as 2 cores). */
  async function comCad(c: PgClient, cad: Cad, com375 = true) {
    await prepara(c);
    if (com375) await aplicarArquivo(c, M375.mig);
    const cen = await cenario(c);
    await semJwt(c, async () => {
      await c.query(`UPDATE public.modelo_tecidos SET consumo = 1.2, loss_percent = 5 WHERE modelo_id = $1`, [cen.m1]);
      await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1`, [cen.m1]);
      const id = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id, status_corte, enviado_corte) VALUES ($1, $2, 'pendente', $3) RETURNING id`, [T, cen.m1, cad.corte ?? false])).id;
      const ct = (await um<{ id: string }>(c, `INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha) VALUES ($1, $2, 1, 'tecido', $3, $4, 99, 0) RETURNING id`, [id, cen.fx.art, cad.consumo, cad.loss])).id;
      for (const [n, o] of [["vA", 1], ["vV", 2]] as const)
        await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada) VALUES ($1, $2, $3, 1, 3, $4, 0)`, [ct, cen.fx.vt[n], o, cad.metragem ?? 0]);
    });
    await derivaSub(c, cen.m1);
    return cen;
  }
  const le = async (c: PgClient, m: string, slot: string) => ({
    cad: (await um<{ l: number }>(c, `SELECT ct.loss_percent_cad::float8 AS l FROM public.cad_tecidos ct JOIN public.cad k ON k.id = ct.cad_id WHERE k.modelo_id = $1 AND ct.tipo = 'tecido' AND ct.numero = 1`, [m])).l,
    card: (await um<{ l: number }>(c, `SELECT loss_percent::float8 AS l FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [m])).l,
    plano: (await um<{ l: number }>(c, `SELECT loss_percent::float8 AS l FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'tecido' AND numero = 1`, [slot])).l,
  });
  const CORES: CorT1[] = [["vA", 20], ["vV", 40]];
  const mudaLoss = async (c: PgClient, cen: Awaited<ReturnType<typeof comCad>>, loss: number, consumo = 1.2) =>
    salva(c, cen.col, await arvoreDe(c, cen.col), null, [cardIn(cen.v1, cen.m1, [matT1(cen.fx, CORES, { consumo, loss })])]);
  /** O Salvar da ficha no Planejamento, com o CAD que a ficha recém-aberta leria do servidor (a tela SEMPRE manda o `_cad`). */
  const salvaFicha = async (c: PgClient, m: string, rev: number | null = null, cad?: unknown) => {
    const k = cad ?? (await cadDaFicha(c, m));
    await comoUsuario(c, USER_TESTE);
    return c.query(`SELECT public.salvar_card_planejamento($1::uuid, null::jsonb, $2::int, null::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb)`, [m, rev, J(k)]);
  };
  const cadDaFicha = async (c: PgClient, m: string) => ({
    tecidos: (await c.query(
      `SELECT ct.artigo_id, ct.numero, ct.tipo, ct.consumo_cad, ct.loss_percent_cad, ct.custo_cad, ct.tamanho_folha,
              (SELECT jsonb_agg(to_jsonb(x) - 'id' - 'cad_tecido_id' ORDER BY x.ordem) FROM public.cad_tecido_variantes x WHERE x.cad_tecido_id = ct.id) AS variantes
         FROM public.cad_tecidos ct JOIN public.cad k ON k.id = ct.cad_id WHERE k.modelo_id = $1`, [m])).rows,
    grades: [], aviamentos: [], etiquetas: [], proporcoes: PROP_1111,
  });
  const revDe = async (c: PgClient, m: string) => (await um<{ r: number }>(c, `SELECT rev AS r FROM public.modelos WHERE id = $1`, [m])).r;

  it("o PROBLEMA sem a 375000: 5 → 8 no plano e o Salvar da ficha devolve 5", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 5 }, false);
      await mudaLoss(c, cen, 8);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 5, card: 8, plano: 8 });
      await salvaFicha(c, cen.m1);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 5, card: 5, plano: 5 });
    });
  });

  it("5 → 8 → 0 → 7,5 no plano: CAD, card e plano iguais, e o Salvar da ficha mantém; custo do CAD refeito; metragem e folhas digitadas ficam", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 5, metragem: 33.3 });
      for (const l of [8, 0, 7.5]) {
        expect((await mudaLoss(c, cen, l)).pulados).toEqual([]);
        expect(await le(c, cen.m1, cen.v1.slot), `plano ${l}`).toEqual({ cad: l, card: l, plano: l });
        await salvaFicha(c, cen.m1);
        expect(await le(c, cen.m1, cen.v1.slot), `ficha ${l}`).toEqual({ cad: l, card: l, plano: l });
      }
      const k = await um<{ custo: number; certo: number; preco: number; mp: number; qf: number; consumo: number }>(c,
        `SELECT ct.custo_cad::float8 AS custo, public._custo_linha(public._preco_tecido_por_metro($1, 'tecido', 1, ct.artigo_id), 1.2, 7.5)::float8 AS certo, public._preco_tecido_por_metro($1, 'tecido', 1, ct.artigo_id)::float8 AS preco,
                (SELECT min(x.metragem_planejada)::float8 FROM public.cad_tecido_variantes x WHERE x.cad_tecido_id = ct.id) AS mp, (SELECT min(x.quantidade_folhas)::float8 FROM public.cad_tecido_variantes x WHERE x.cad_tecido_id = ct.id) AS qf,
                ct.consumo_cad::float8 AS consumo
           FROM public.cad_tecidos ct JOIN public.cad k ON k.id = ct.cad_id WHERE k.modelo_id = $1`, [cen.m1]);
      expect(k.preco).toBeGreaterThan(0);
      expect(k).toMatchObject({ custo: k.certo, mp: 33.3, qf: 3, consumo: 1.2 });
    });
  });

  it("ficha aberta ANTES da mudança: o Salvar dela é recusado por versão (P0409) e a perda nova fica", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 5 });
      const revVelho = await revDe(c, cen.m1);
      const cadVelho = await cadDaFicha(c, cen.m1);
      await c.query("SAVEPOINT s1");
      await mudaLoss(c, cen, 8);
      await c.query("RELEASE SAVEPOINT s1");
      expect(await revDe(c, cen.m1)).toBeGreaterThan(revVelho);
      expect((await tenta(c, () => salvaFicha(c, cen.m1, revVelho, cadVelho)))?.code).toBe("P0409");
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 8, card: 8, plano: 8 });
    });
  });

  it("Salvar do plano SEM mexer na perda não toca o CAD (perda divergente antiga fica); CAD não preenchido fica como estava", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 3 });
      await mudaLoss(c, cen, 5);
      expect(await le(c, cen.m1, cen.v1.slot)).toMatchObject({ cad: 3, card: 5 });
    });
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 0, loss: 0 });
      await mudaLoss(c, cen, 8);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 0, card: 8, plano: 8 });
      await salvaFicha(c, cen.m1);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 0, card: 8, plano: 8 });
    });
  });

  it("CAD com perda mas SEM consumo: acompanha também (senão o consumo digitado depois no CAD traria a perda antiga de volta); o custo do CAD só é refeito com consumo", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 0, loss: 5 });
      await mudaLoss(c, cen, 8);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 8, card: 8, plano: 8 });
      expect((await um<{ k: number }>(c, `SELECT ct.custo_cad::float8 AS k FROM public.cad_tecidos ct JOIN public.cad k ON k.id = ct.cad_id WHERE k.modelo_id = $1`, [cen.m1])).k).toBe(99);
      const k = await cadDaFicha(c, cen.m1);
      k.tecidos[0].consumo_cad = 1.5;
      await salvaFicha(c, cen.m1, null, k);
      expect(await le(c, cen.m1, cen.v1.slot)).toEqual({ cad: 8, card: 8, plano: 8 });
    });
  });

  it("só a perda mudou: não renumera o CAD nem mexe nas cores dele (a ordem divergente antiga fica)", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 5 });
      await semJwt(c, () => c.query(`UPDATE public.cad_tecido_variantes x SET ordem = 7 FROM public.cad_tecidos ct JOIN public.cad k ON k.id = ct.cad_id WHERE x.cad_tecido_id = ct.id AND k.modelo_id = $1 AND x.variante_tecido_id = $2`, [cen.m1, cen.fx.vt.vV]));
      await mudaLoss(c, cen, 8);
      const ord = (await c.query(`SELECT x.ordem FROM public.cad_tecido_variantes x JOIN public.cad_tecidos ct ON ct.id = x.cad_tecido_id JOIN public.cad k ON k.id = ct.cad_id WHERE k.modelo_id = $1 ORDER BY 1`, [cen.m1])).rows.map((r) => r.ordem);
      expect(ord).toEqual([1, 7]);
      expect((await le(c, cen.m1, cen.v1.slot)).cad).toBe(8);
    });
  });

  it("na Explosão, lançado ou com custo fechado: o plano PULA o card e nem consumo nem perda mudam (card e CAD); com custo fechado a ficha também é recusada", async () => {
    for (const [col, val, motivo] of [["enviado_cad", "true", "enviado_cad"], ["lancado", "true", "lancado"], ["custo_fechado_em", "now(), custo_fechado_por_nome = 'ITEST'", "custo_fechado"]]) {
      await withTx(async (c) => {
        const cen = await comCad(c, { consumo: 1.2, loss: 5 });
        await semJwt(c, () => c.query(`UPDATE public.modelos SET ${col} = ${val} WHERE id = $1`, [cen.m1]));
        const r = await mudaLoss(c, cen, 8, 2);
        expect(r.pulados).toEqual([{ modelo_id: cen.m1, motivo }]);
        expect(await le(c, cen.m1, cen.v1.slot), motivo).toMatchObject({ cad: 5, card: 5 });
        expect((await um<{ c: number }>(c, `SELECT consumo::float8 AS c FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [cen.m1])).c).toBe(1.2);
        // a guarda da PRÓPRIA função (chamada direta, sem o Salvar na frente): o CAD não muda
        await tenta(c, () => c.query(`SELECT public._e1_card_gravar_do_plano($1::uuid, $2::jsonb, null, true, null)`, [cen.m1, J([matT1(cen.fx, CORES, { consumo: 2, loss: 8 })])]));
        expect((await le(c, cen.m1, cen.v1.slot)).cad, motivo).toBe(5);
        if (motivo === "custo_fechado") {
          const k = await cadDaFicha(c, cen.m1);
          k.tecidos[0].loss_percent_cad = 9;
          expect(await tenta(c, () => salvaFicha(c, cen.m1, null, k))).toMatchObject({ code: "42501", msg: "custo_fechado" });
          expect((await le(c, cen.m1, cen.v1.slot)).cad).toBe(5);
        }
      });
    }
  });

  it("auditoria: consumo e perda mudados pelo plano viram 1 linha legível com autor; Salvar sem mudança não cria linha", async () => {
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 5 });
      const aud = async () => (await c.query(`SELECT user_id, descricao, dados FROM public.audit_log WHERE registro_id = $1 AND tabela = 'modelo_tecidos' AND entidade = 'Tecidos' ORDER BY created_at, id`, [cen.m1])).rows;
      await mudaLoss(c, cen, 5);
      expect(await aud()).toEqual([]);
      await mudaLoss(c, cen, 8, 1.4);
      expect(await aud()).toEqual([{ user_id: USER_TESTE, descricao: "Editou Tecidos", dados: { "Tecido 1 · consumo": { de: 1.2, para: 1.4 }, "Tecido 1 · perda (%)": { de: 5, para: 8 } } }]);
    });
    // a perda do CAD era OUTRA: a antiga também fica registrada
    await withTx(async (c) => {
      const cen = await comCad(c, { consumo: 1.2, loss: 3 });
      await mudaLoss(c, cen, 8);
      const r = (await c.query(`SELECT dados FROM public.audit_log WHERE registro_id = $1 AND entidade = 'Tecidos'`, [cen.m1])).rows;
      expect(r).toEqual([{ dados: { "Tecido 1 · perda (%)": { de: 5, para: 8 }, "Tecido 1 · perda no CAD (%)": { de: 3, para: 8 } } }]);
    });
  });

  it("migration: cabeçalho = o catálogo; idempotente; guarda recusa texto estranho; o _down devolve o texto da 176000; com ela viva o _down da 176000 RECUSA", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { antes, depois } = E1_MD5["375000"][SIG_GRAV];
      expect(antes).toBe(E1_MD5["176000"][SIG_GRAV].depois);
      expect(await md5Fn(c, SIG_GRAV)).toBe(antes);
      for (let i = 0; i < 2; i++) {
        await aplicarArquivo(c, M375.mig);
        expect(await md5Fn(c, SIG_GRAV)).toBe(depois);
      }
      expect(await tenta(c, () => aplicarArquivo(c, M176.down))).toMatchObject({ code: "P0001", msg: expect.stringMatching(/e1b8_down/) });
      for (let i = 0; i < 2; i++) {
        await aplicarArquivo(c, M375.down);
        expect(await md5Fn(c, SIG_GRAV)).toBe(antes);
      }
      await c.query(`CREATE OR REPLACE FUNCTION ${SIG_GRAV.replace("(uuid,jsonb,jsonb,boolean,uuid)", "(_modelo uuid, _materiais jsonb, _proporcoes jsonb DEFAULT NULL::jsonb, _confirmar boolean DEFAULT false, _slot_id uuid DEFAULT NULL::uuid)")} RETURNS jsonb LANGUAGE sql AS 'select null::jsonb'`);
      for (const a of [M375.mig, M375.down]) expect((await tenta(c, () => aplicarArquivo(c, a)))?.msg).toMatch(/^loss375/);
    });
  });
});
