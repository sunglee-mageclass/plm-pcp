// E1 — DELTA DA SOBRA (16/dez, §13), D2 (BANCO): migration 20261231176000_e1_sobra_gravar (+ inverso em supabase/rollback/) = a GRAVAÇÃO da sobra pela proporção com confirmação nos 2 Salvar
// (Sheet do Planejamento e Plan. Tecido), as marcas no plano, a derivação/árvore/criar card/replicar levando a marca, e o CAD/Explosão nos TAMANHOS:
//   NOVAS (só service_role)  _e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb) · _e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)
//   REDEFINIDAS (14)         _e1_grade_gravar · _salvar_modelo_bom_core · _salvar_cad_completo_core · _enviar_modelo_para_cad_core · _e1_card_gravar_do_plano · _salvar_plan_tecido_cards_core ·
//                            _e1_plano_derivar · _plan_tecido_arvore_core · _plan_tecido_criar_card_core · _replicar_cards_plan_tecido_core · _e1_correcao_card · _e1_correcao_lista_core · _e1_autor_preencher_rodar · salvar_plan_tecido (o RPC VELHO do plano: fotografa e devolve as marcas — Ruling 74)
// ROUND DE CORREÇÃO 1: I1 (o `confirma_sobra` do `_arvore` só vale para vaga SEM card) e I2 (o Salvar velho do plano não zera as marcas).
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a 175000 + a 176000 são aplicadas DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i). A cópia NÃO recebe a migration de
// forma permanente. O Sheet (salvar_card_planejamento: BOM + CAD na MESMA chamada) roda como o PAPEL `authenticated` com um usuário COMUM (JWT com uid) — o caminho real do gatilho das marcas; o
// Plan. Tecido chama o core do Salvar único como postgres com o JWT de um usuário da loja (os gatilhos leem auth.uid()).
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, e1Viva } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const M176 = E1_MIGS.find((m) => m.id === "176000")!;
const MIG = M176.mig;
const DOWN = M176.down;

const SIG_AUDIT = "public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)";
const SIG_APLICAR = "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)";
const SIG_PT = "public.salvar_plan_tecido(uuid,jsonb,integer)"; // o RPC VELHO do plano: a única redefinida com EXECUTE para `authenticated`
const NOVAS = [SIG_AUDIT, SIG_APLICAR];
const REDEF = Object.keys(E1_MD5["176000"] ?? {}).filter((s) => !NOVAS.includes(s));
const REDEF_INTERNAS = REDEF.filter((s) => s !== SIG_PT);
const ACL_INTERNA = ["postgres=X/postgres", "service_role=X/postgres"];
const ACL_RPC = ["authenticated=X/postgres", "postgres=X/postgres", "service_role=X/postgres"];
const ASCII = /^[\x00-\x7F]*$/;

const A = USER_TESTE; // quem confirma
const B = "e1d20000-0000-4000-8000-0000000000b2"; // outra pessoa da loja (comum)
const C = "e1d20000-0000-4000-8000-0000000000c3"; // 3ª pessoa
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 (ou 75) em 1-2-3-3 (soma 72)
const G7274 = { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }; // o maior resto de 74 (soma 74)
const G_GRANDE = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 }; // Σ 1044 — a aba velha do Plan. Tecido

const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const aclDe = async (c: PgClient, sig: string): Promise<string[]> =>
  (await um<{ a: string[] | null }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a ?? [];
const gucMarcas = async (c: PgClient): Promise<string> => (await um<{ v: string | null }>(c, "SELECT current_setting('app.e1_marcas_sistema', true) AS v")).v ?? "";

type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1d2_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1d2_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1d2_t");
    await c.query("RELEASE SAVEPOINT e1d2_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

/** A 175000 + a 176000 vivas NESTA txn (o padrão do harness) e a grade de tamanhos da Loja Teste FIXA. */
async function prepara(c: PgClient): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await aplicaE1(c, "176000");
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
}

// ───────────────────────────────────────────── usuários, cards, fixtures ─────────────────────────────────────────────
/** Usuário COMUM da loja com Planejamento + Desenvolvimento + Plan. Tecido (e os módulos ligados): é quem chama o Sheet como `authenticated`. */
async function usuario(c: PgClient, id: string, nome: string): Promise<string> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
    await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`, [id, T, `${id}@teste`, nome]);
    for (const mod of ["criacao", "entrada_saida", "otb"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
    for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido"]) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [id, T, pg]);
  });
  return id;
}
/** Os claims de `id` (o gatilho/a função leem auth.uid()), SEM trocar de papel (postgres) — o caminho dos cores chamados pelo servidor. */
async function como(c: PgClient, id: string): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, role: "authenticated" })]);
}

type CardOpts = { oc?: boolean; prop?: unknown; tipo?: string };
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1d2_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', $3, $4::jsonb, $5) RETURNING id`,
        [T, `ITEST-E1D2 ${Math.random().toString(36).slice(2, 8)}`, o.oc ?? false, J(o.prop ?? PROP_1233), o.tipo ?? "letra"],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1d2_card");
    return id;
  });
}
type Fx = { art: string; cor: Record<string, string>; vt: Record<string, string>; nomeCor: Record<string, string> };
async function fixture(c: PgClient, cores: string[], variantes: [string, string][]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1D2 t1', 'metro', 10) RETURNING id`, [T]);
    const cor: Record<string, string> = {};
    const nomeCor: Record<string, string> = {};
    for (const n of cores) {
      nomeCor[n] = `ITEST E1D2 cor ${n}`;
      cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, nomeCor[n]]);
    }
    const vt: Record<string, string> = {};
    for (const [nome, corN] of variantes) vt[nome] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, nome, cor[corN]]);
    return { art, cor, vt, nomeCor };
  });
}
/** Bloco do BOM (Tecido 1) com as variantes nas `ordem`s 1..n — como postgres, sem JWT. */
async function bloco(c: PgClient, m: string, fx: Fx, vars: string[]): Promise<void> {
  await semJwt(c, async () => {
    const mt = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo) VALUES ($1, $2, 1, 'tecido', 1) RETURNING id`, [m, fx.art])).id;
    let o = 0;
    for (const nome of vars) {
      o += 1;
      await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, $3, 1)`, [mt, fx.vt[nome], o]);
    }
  });
}
/** Semente DIRETA em modelo_grades (postgres, sem JWT): a linha "legada"/"conta antiga". */
async function semeia(c: PgClient, m: string, linhas: { v: number; g: Record<string, number>; t: number | null }[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, $4)`, [m, l.v, J(l.g), l.t]);
  });
}
type Linha = { v: number; g: Record<string, number>; t: number; sp: string | null; se: Date | null; tp: string | null; te: Date | null; ct: string };
const lerLinhas = async (c: PgClient, m: string): Promise<Linha[]> =>
  (
    await c.query(
      `SELECT variante_numero AS v, grades AS g, grade_total AS t, sobra_confirmada_por AS sp, sobra_confirmada_em AS se, grade_total_por AS tp, grade_total_em AS te, ctid::text AS ct
         FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`,
      [m],
    )
  ).rows;
const auditoria = async (c: PgClient, registro: string) =>
  (
    await c.query(
      `SELECT acao, entidade, tabela, registro_id, user_id, user_nome, descricao, dados FROM public.audit_log WHERE registro_id = $1 AND acao = 'confirmar_sobra' ORDER BY created_at, id`,
      [registro],
    )
  ).rows as { acao: string; entidade: string; tabela: string; registro_id: string; user_id: string | null; user_nome: string | null; descricao: string; dados: Record<string, { para: string }> }[];
const agora = async (c: PgClient): Promise<Date> => (await um<{ a: Date }>(c, "SELECT now() AS a")).a;

// ───────────────────────────────────────────── o SHEET: salvar_card_planejamento como `authenticated` ─────────────────────────────────────────────
type Saida = { ok: true; r: unknown } | { ok: false; code: string; msg: string };
async function salvaCard(c: PgClient, u: string, m: string, o: { bom?: unknown; cad?: unknown; header?: unknown }): Promise<Saida> {
  const SQL = `select public.salvar_card_planejamento($1::uuid, $2::jsonb, null::int, $3::jsonb, null::jsonb, $4::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
  await c.query("SAVEPOINT e1d2_scp");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
    const r = await c.query(SQL, [m, J(o.header ?? null), J(o.bom ?? null), J(o.cad ?? null)]);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT e1d2_scp");
    return { ok: true, r: r.rows[0].r };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1d2_scp");
    await c.query("RELEASE SAVEPOINT e1d2_scp");
    const er = e as { code?: string; message?: string };
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const tec = (fx: Fx, consumo = 1, vars: string[] = ["v1a"]) => ({ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo, loss_percent: 0, variantes: vars.map((n) => fx.vt[n]) });
const linha = (v: number, t: number | null, g: Record<string, number>, confirma?: boolean, extra: Record<string, unknown> = {}) => ({
  variante_numero: v, ...(t === null ? {} : { grade_total: t }), grades: g, ...(confirma === undefined ? {} : { confirma_sobra: confirma }), ...extra,
});
const cadPayload = (fx: Fx, grades: unknown[], vars: string[] = ["v1a"]) => ({
  tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
    variantes: vars.map((n, i) => ({ variante_tecido_id: fx.vt[n], ordem: i + 1, multiplicador: 1, quantidade_folhas: 0, metragem_planejada: 0, metragem_enviada: 0 })) }],
  grades, aviamentos: [], etiquetas: [], proporcoes: PROP_1233, observacoes_molde: null, data_previsao_corte: null,
});
async function cenarioSheet(c: PgClient, o: { prop?: unknown; oc?: boolean } = {}) {
  await prepara(c);
  await usuario(c, A, "E1D2 Ana");
  await usuario(c, B, "E1D2 Beto");
  const fx = await fixture(c, ["a", "b"], [["v1a", "a"], ["v1b", "b"]]);
  const m = await novoCard(c, { oc: o.oc ?? true, prop: o.prop });
  return { fx, m };
}

// ───────────────────────────────────────────── o PLAN. TECIDO: o Salvar único (core) ─────────────────────────────────────────────
type Vaga = { col: string; plan: string; slot: string };
async function vaga(c: PgClient, m: string | null, o: { col?: string; slotIndex?: number; prop?: unknown } = {}): Promise<Vaga> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1d2_vaga");
    try {
      const col = o.col ?? (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1D2 col ${Math.random().toString(36).slice(2, 8)}`])).id;
      const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) ON CONFLICT (colecao_id) DO UPDATE SET colecao_id = excluded.colecao_id RETURNING id`, [T, col])).id;
      const sub = (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 LIMIT 1`, [plan])).rows[0]?.id
        ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
      const lin = (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 LIMIT 1`, [sub])).rows[0]?.id
        ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
      const slot = (
        await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, 'vaga E1D2', $4, $5::jsonb) RETURNING id`, [
          T, lin, o.slotIndex ?? 0, m, J(o.prop ?? null),
        ])
      ).id;
      if (m) await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
      await c.query("RELEASE SAVEPOINT e1d2_vaga");
      return { col, plan, slot };
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT e1d2_vaga");
      await c.query("RELEASE SAVEPOINT e1d2_vaga");
      throw e;
    }
  });
}
async function derivaSub(c: PgClient, m: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query("SAVEPOINT e1d2_der");
    await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
    await c.query("RELEASE SAVEPOINT e1d2_der");
  });
}
type Arvore = { subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] };
const arvoreDe = async (c: PgClient, col: string): Promise<Arvore> => {
  const a = (await um<{ a: Arvore }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [col])).a;
  for (const s of a.subcolecoes) for (const l of s.linhas) l.slots.forEach((sl, i) => { sl.slot_index = i; });
  return a;
};
const todosSlots = (a: Arvore) => a.subcolecoes.flatMap((s) => s.linhas.flatMap((l) => l.slots));
type CorT1 = [string, number, Record<string, number>?, boolean?]; // [variante, pc, tamanhos (só cor distribuída), confirma_sobra]
const matT1 = (fx: Fx, cores: CorT1[], o: { consumo?: number } = {}) => ({
  tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: o.consumo ?? 1, loss_percent: 0,
  variantes: cores.map(([n, t, g, conf]) => ({ variante_tecido_id: fx.vt[n], multiplicador: 1, grade_total: t, ...(g ? { grades: g } : {}), ...(conf === undefined ? {} : { confirma_sobra: conf }) })),
});
const cardIn = (v: Vaga, m: string, materiais: unknown[], prop?: unknown) => ({ slot_id: v.slot, modelo_id: m, proporcoes: prop ?? null, confirmar: false, materiais });
type Res = { plan_rev: number; arvore: Arvore; pulados: { modelo_id: string; motivo: string }[]; avisos: Record<string, unknown>[] };
async function salvaPlano(c: PgClient, u: string, col: string, arvore: unknown, cards: unknown[]): Promise<Res> {
  await como(c, u);
  return (await um<{ r: Res }>(c, `SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb) AS r`, [col, J(arvore), J(cards)])).r;
}
const planRev = async (c: PgClient, col: string): Promise<number> => (await um<{ r: number }>(c, `SELECT plan_rev AS r FROM public.colecoes WHERE id = $1`, [col])).r;
type VarPlano = { ordem: number; t: number; g: Record<string, number>; sp: string | null; se: Date | null; tp: string | null; te: Date | null };
const variantesDoSlot = async (c: PgClient, slot: string): Promise<VarPlano[]> =>
  (
    await c.query(
      `SELECT pv.ordem, pv.grade_total AS t, pv.grades AS g, pv.sobra_confirmada_por AS sp, pv.sobra_confirmada_em AS se, pv.grade_total_por AS tp, pv.grade_total_em AS te
         FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 1 ORDER BY pv.ordem`,
      [slot],
    )
  ).rows;

/** A árvore de uma vaga SEM card com 1 cor no Tecido 1 (pç/tamanhos/confirma dados): o que a tela manda no `_arvore`. */
function arvoreComVaga(a: Arvore, slotId: string, fx: Fx, cor: string, t: number, g: Record<string, number>, conf?: boolean): Arvore {
  const sl = todosSlots(a).find((x) => x.id === slotId)!;
  sl.materiais = [
    { tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: 1, loss_percent: 0, ordem: 0,
      variantes: [{ variante_tecido_id: fx.vt[cor], cor_id: fx.cor[cor === "vA" ? "azul" : "verde"], cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: g, grade_total: t, ...(conf === undefined ? {} : { confirma_sobra: conf }) }] },
  ];
  return a;
}

describe.skipIf(!RODA)("E1 D2 — a gravação da sobra com confirmação nos 2 Salvar, marcas no plano, CAD nos tamanhos (20261231176000)", () => {
  // ───────────────────────────────────────────── SHEET (BOM core + CAD core + gravador, como `authenticated`) ─────────────────────────────────────────────
  it("Sheet: 74 com 8/16/24/24 e confirma_sobra → grava 74, marca = usuário/agora, 1 linha audit_log `confirmar_sobra` com cor/total/sobra", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      const t0 = await agora(c);
      const r = await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const [l] = await lerLinhas(c, m);
      expect(l).toMatchObject({ v: 1, t: 74, g: G7272, sp: A, tp: A });
      expect(l.se).toBeInstanceOf(Date);
      expect(l.se!.getTime()).toBeGreaterThanOrEqual(t0.getTime());
      expect(l.te).toBeInstanceOf(Date);
      const aud = await auditoria(c, m);
      expect(aud).toHaveLength(1);
      expect(aud[0]).toMatchObject({ acao: "confirmar_sobra", entidade: "Grade", tabela: "modelo_grades", registro_id: m, user_id: A, user_nome: "E1D2 Ana", descricao: "Confirmou sobra de 2 peça(s) pela proporção" });
      expect(aud[0].dados).toEqual({ [`Grade v1 · ${fx.nomeCor.a} · sobra confirmada`]: { para: "total 74 · sobram 2 · grade 8/16/24/24/0/0" } });
    });
  });

  it("Sheet: a mesma sem confirma_sobra (ausente ou false) → P0001 sobra_nao_confirmada: v1 total 74 sobra 2, nada gravado", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      for (const conf of [undefined, false]) {
        const r = await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, conf)] } });
        expect(r).toMatchObject({ ok: false, code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      }
      expect(await lerLinhas(c, m)).toEqual([]);
      expect(await auditoria(c, m)).toEqual([]);
    });
  });

  it("Sheet: BOM e CAD na mesma chamada, os dois com confirma_sobra: o 2º gravador encontra a linha IGUAL, NÃO limpa a marca e há EXATAMENTE 1 linha confirmar_sobra; o CAD grava a SOMA (72)", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      const g = [linha(1, 74, G7272, true)];
      const r = await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: g }, cad: cadPayload(fx, g) });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const [l] = await lerLinhas(c, m);
      expect(l).toMatchObject({ t: 74, g: G7272, sp: A });
      expect(l.se).not.toBeNull();
      expect(await auditoria(c, m)).toHaveLength(1);
      const cg = (await c.query(`SELECT cg.variante_numero AS v, cg.grade_total_planejada AS tp, cg.grade_total_real AS tr, cg.grades_planejadas AS g FROM public.cad_grades cg JOIN public.cad ON cad.id = cg.cad_id WHERE cad.modelo_id = $1`, [m])).rows;
      expect(cg).toEqual([{ v: 1, tp: 72, tr: 72, g: G7272 }]); // o CAD le os TAMANHOS: 72, nao o 74 digitado
      // o CAD sozinho (sem BOM), com a mesma linha, também a encontra igual
      const r2 = await salvaCard(c, A, m, { cad: cadPayload(fx, g) });
      expect(r2.ok, JSON.stringify(r2)).toBe(true);
      expect((await lerLinhas(c, m))[0].se).toEqual(l.se);
      expect(await auditoria(c, m)).toHaveLength(1);
    });
  });

  it("Sheet: Salvar só de consumo num card com linha 'conta antiga' (Σ = T, T mod S > 0): nenhuma DML em modelo_grades (ctid igual), marca nula", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      await bloco(c, m, fx, ["v1a"]);
      await semeia(c, m, [{ v: 1, g: G7274, t: 74 }]); // a conta antiga: 8/16/25/25 = 74 (T mod S = 2)
      const antes = await lerLinhas(c, m);
      const r = await salvaCard(c, A, m, { bom: { tecidos: [tec(fx, 2.5)], aviamentos: [], grades: [linha(1, 74, G7274)] } });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const depois = await lerLinhas(c, m);
      expect(depois.map((l) => l.ct)).toEqual(antes.map((l) => l.ct)); // nenhuma versao nova da linha = nenhuma DML
      expect(depois[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      expect(await auditoria(c, m)).toEqual([]);
    });
  });

  it("Sheet: linha confirmada reenviada igual → marca mantida; 74→75 com confirma → marca nova; 74→72 (Σ) → marca nula e o autor do total é quem mudou", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      const salva = (u: string, t: number, g: Record<string, number>, conf?: boolean) => salvaCard(c, u, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, t, g, conf)] } });
      expect((await salva(A, 74, G7272, true)).ok).toBe(true);
      const l1 = (await lerLinhas(c, m))[0];
      expect(l1).toMatchObject({ t: 74, sp: A, tp: A });
      // reenviada igual (com e sem confirma_sobra): a marca fica como estava, sem nova auditoria
      expect((await salva(B, 74, G7272)).ok).toBe(true);
      expect((await salva(B, 74, G7272, true)).ok).toBe(true);
      const l2 = (await lerLinhas(c, m))[0];
      expect(l2).toMatchObject({ t: 74, sp: A, tp: A });
      expect(l2.se).toEqual(l1.se);
      expect(await auditoria(c, m)).toHaveLength(1);
      // 74 → 75 (sobra 3) com confirma_sobra: marca NOVA (de quem salvou agora), 2ª linha de auditoria
      expect((await salva(B, 75, G7272, true)).ok).toBe(true);
      const l3 = (await lerLinhas(c, m))[0];
      expect(l3).toMatchObject({ t: 75, g: G7272, sp: B, tp: B });
      expect(l3.se!.getTime()).toBeGreaterThan(l1.se!.getTime());
      const aud = await auditoria(c, m);
      expect(aud).toHaveLength(2);
      expect(aud.find((a) => a.user_id === B)).toMatchObject({ user_nome: "E1D2 Beto", descricao: "Confirmou sobra de 3 peça(s) pela proporção" }); // (created_at = now() da txn: a ordem entre as 2 linhas nao e garantida)
      expect(aud.map((a) => a.user_id).sort()).toEqual([A, B].sort());
      // 75 → 72 (= Σ, sem sobra): a marca some; quem colocou o novo total é quem mudou (C)
      await usuario(c, C, "E1D2 Cris");
      expect((await salva(C, 72, G7272)).ok).toBe(true);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 72, g: G7272, sp: null, se: null, tp: C });
    });
  });

  it("Sheet: proporção trocada no cabeçalho e linha confirmada reenviada igual → grade_nao_fecha (a marca deixou de ser válida); nada muda", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      expect((await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } })).ok).toBe(true);
      const antes = await lerLinhas(c, m);
      for (const conf of [undefined, true]) {
        const r = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, conf)] } });
        expect(r).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      }
      expect(await lerLinhas(c, m)).toEqual(antes);
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p).toEqual(PROP_1233);
    });
  });

  it("Debugger C-009/C-015 (os passos do verificacao-C009): 74 confirmado em 1-2-3-3 + proporção 1-1-1-1 com o automático DESLIGADO → o Salvar do cliente (que agora leva o BOM junto, células e `confirma_sobra: false` de antes) é RECUSADO com a cor e os dois números; proporção, linha e marca ficam como estavam", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      expect((await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } })).ok).toBe(true);
      const antes = await lerLinhas(c, m);
      expect(antes[0]).toMatchObject({ t: 74, g: G7272, sp: A });
      // o payload do cliente corrigido: cabeçalho com a proporção NOVA e o BOM inteiro (a proporção mudada com marca no servidor força o `gravar`); ninguém confirmou NESTA sessão → `confirma_sobra: false`
      const r = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, false)] } });
      expect(r).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      // …com o CAD na mesma chamada (a ficha grava o CAD junto do BOM): o mesmo resultado, nada gravado
      const g = [linha(1, 74, G7272, false)];
      const r2 = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: g }, cad: { ...cadPayload(fx, g), proporcoes: PROP_1111 } });
      expect(r2).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await lerLinhas(c, m)).toEqual(antes); // a mesma linha (ctid inclusive), com a marca
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p).toEqual(PROP_1233); // a proporção NÃO gravou (tudo ou nada)
      expect(await auditoria(c, m)).toHaveLength(1); // só a confirmação original
      // a mensagem tem de ser ASCII (P0001 é 400, mas o prefixo é o contrato com a tela)
      expect(ASCII.test((r as { msg: string }).msg)).toBe(true);
    });
  });

  it("Debugger C-009/C-015: com o automático LIGADO (o cliente refaz os tamanhos pela proporção nova, 18/18/18/18) a marca antiga some e o Salvar pede a confirmação DE NOVO; confirmada, grava marca nova", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      expect((await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } })).ok).toBe(true);
      const antes = await lerLinhas(c, m);
      const G18 = { "34|PPP": 18, "36|PP": 18, "38|P": 18, "40|M": 18, "42|G": 0, "44|GG": 0 };
      const sem = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G18, false)] } });
      expect(sem).toMatchObject({ ok: false, code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      expect(await lerLinhas(c, m)).toEqual(antes);
      const com = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G18, true)] } });
      expect(com.ok, JSON.stringify(com)).toBe(true);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: G18, sp: A });
      expect((await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p).toEqual(PROP_1111);
    });
  });

  it("Sheet: a proporção do cabeçalho entra ANTES das linhas (a nova conta vale na mesma chamada)", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      // proporção 1-1-1-1: 74 = 18/18/18/18 (soma 72, sobra 2); o gravador lê a proporção que o cabeçalho acabou de gravar
      const G18 = { "34|PPP": 18, "36|PP": 18, "38|P": 18, "40|M": 18, "42|G": 0, "44|GG": 0 };
      const r = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G18, true)] } });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: G18, sp: A });
    });
  });

  it("segurança: payload com sobra_confirmada_*/grade_total_* (de outra pessoa) é IGNORADO; `copia_de` no payload do Sheet não passa pelo BOM/CAD", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      // (a) pelo Sheet: confirma_sobra = true + chaves de marca de B no payload → a marca é (A, agora)
      const falso = { sobra_confirmada_por: B, sobra_confirmada_em: "2020-01-01T00:00:00Z", grade_total_por: B, grade_total_em: "2020-01-01T00:00:00Z" };
      expect((await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true, falso)] } })).ok).toBe(true);
      const l = (await lerLinhas(c, m))[0];
      expect(l).toMatchObject({ sp: A, tp: A });
      expect(l.se!.getFullYear()).not.toBe(2020);
      expect(l.te!.getFullYear()).not.toBe(2020);
      // (b) sem confirma_sobra, as chaves de marca sozinhas NÃO confirmam
      const m2 = await novoCard(c, { oc: true });
      const e = await salvaCard(c, A, m2, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, undefined, falso)] } });
      expect(e).toMatchObject({ ok: false, msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      // (c) `copia_de` apontando para a linha confirmada de OUTRO card: o BOM/CAD não a repassam ao gravador → continua sobra_nao_confirmada
      const id0 = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_grades WHERE modelo_id = $1`, [m])).id;
      const e2 = await salvaCard(c, A, m2, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, undefined, { copia_de: { tabela: "modelo_grades", id: id0 } })] } });
      expect(e2).toMatchObject({ ok: false, msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      expect(await lerLinhas(c, m2)).toEqual([]);
    });
  });

  it("segurança: o gravador sob JWT NÃO deixa a GUC das marcas ligada; marcas vindas na linha (sem a GUC) não valem; a GUC volta ao valor de antes", async () => {
    await withTx(async (c) => {
      const { m } = await cenarioSheet(c);
      await como(c, A);
      const antesGuc = await gucMarcas(c);
      const g = await um<{ r: { sobras: { variante_numero: number; total: number; sobra: number; confirmada_agora: boolean }[] } }>(
        c, `SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'recusa') AS r`,
        [m, J([linha(1, 74, G7272, true, { sobra_confirmada_por: B, grade_total_por: B })])],
      );
      expect(g.r.sobras).toEqual([{ variante_numero: 1, total: 74, sobra: 2, confirmada_agora: true }]);
      expect(await gucMarcas(c)).toBe(antesGuc); // restaurada
      expect(await gucMarcas(c)).not.toBe("on");
      expect((await lerLinhas(c, m))[0]).toMatchObject({ sp: A, tp: A });
      // 2ª chamada, mesma linha: igual (d) → a marca fica, `confirmada_agora` = false
      const g2 = await um<{ r: { sobras: unknown[] } }>(c, `SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'recusa') AS r`, [m, J([linha(1, 74, G7272, true)])]);
      expect(g2.r.sobras).toEqual([{ variante_numero: 1, total: 74, sobra: 2, confirmada_agora: false }]);
    });
  });

  it("segurança: com JWT, `_e1_autor_preencher_rodar` preenche o autor do total (liga e restaura a GUC; sem ela o gatilho ignoraria o preenchimento)", async () => {
    await withTx(async (c) => {
      const { m } = await cenarioSheet(c);
      await semeia(c, m, [{ v: 1, g: G7274, t: 74 }]);
      const quando = "2026-12-01T10:00:00Z";
      await semJwt(c, () =>
        c.query(`INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, dados, created_at) VALUES ($1, $2, 'E1D2 Ana', 'editar', 'Grade', 'modelo_grades', $3, $4::jsonb, $5)`, [
          T, A, m, J({ "Grade v1 PPP": { de: 1, para: 8 } }), quando,
        ]),
      );
      expect((await lerLinhas(c, m))[0]).toMatchObject({ tp: null, te: null });
      await como(c, B); // QUALQUER JWT: o gatilho trata como caminho de usuario, a funcao liga a GUC so em volta dos UPDATEs
      await c.query("SET LOCAL app.confirmo_autor_total = 'sim'");
      const antesGuc = await gucMarcas(c);
      const r = await um<{ r: { modelo_grades: number } }>(c, `SELECT public._e1_autor_preencher_rodar() AS r`);
      expect(r.r.modelo_grades).toBeGreaterThanOrEqual(1);
      const l = (await lerLinhas(c, m))[0];
      expect(l.tp).toBe(A);
      expect(l.te!.toISOString()).toBe(new Date(quando).toISOString());
      expect(await gucMarcas(c)).toBe(antesGuc);
    });
  });

  // ───────────────────────────────────────────── O GRAVADOR, caso a caso (a → d → b → c → e → f) ─────────────────────────────────────────────
  it("gravador TAMANHOS: (a) total ausente ou = Σ → soma, sem marca; (d) igual à gravada passa; (e) sobra aceita sem confirmação; (f) forma errada = grade_nao_fecha; revenda ignora", async () => {
    await withTx(async (c) => {
      const { m } = await cenarioSheet(c);
      await como(c, A);
      const grava = (linhas: unknown, inc = "recusa", prop: unknown = null) => c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, $3::jsonb, $4::text)`, [m, J(linhas), J(prop), inc]);
      await grava([linha(1, null, G7272)]); // total ausente = soma
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 72, sp: null, se: null });
      await grava([linha(1, 72, G7272)]); // = soma
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 72 });
      expect(await tenta(c, () => grava([linha(1, 74, G7272)]))).toMatchObject({ msg: "sobra_nao_confirmada: v1 total 74 sobra 2" }); // (e)
      expect(await tenta(c, () => grava([linha(1, 74, { "34|PPP": 1, "36|PP": 1 })]))).toMatchObject({ msg: "grade_nao_fecha: v1 total 74 soma 2" }); // (f)
      expect(await tenta(c, () => grava([linha(1, 75, G7274, true)]))).toMatchObject({ msg: "grade_nao_fecha: v1 total 75 soma 74" }); // 8/16/25/25 nao e a conta nova de 75: (b) nao vale, nem com confirma_sobra
      // 9 sobras (T=81 em 1-2-3-3: S = 9): 81 = 9*9 e SEM sobra (k = 9) — nao pede confirmacao
      await grava([linha(1, 81, { "34|PPP": 9, "36|PP": 18, "38|P": 27, "40|M": 27, "42|G": 0, "44|GG": 0 })]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 81, sp: null });
    });
  });

  it("gravador 'pc_vale' + interno (aba velha): 74 com tamanhos de 1044 → 8/16/25/25 (maior resto), SEM marca; com confirma_sobra → conta nova + marca; confirma_sobra=false → recusa", async () => {
    await withTx(async (c) => {
      const { m } = await cenarioSheet(c);
      await como(c, A);
      const grava = (linhas: unknown) => c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'pc_vale')`, [m, J(linhas)]);
      await grava([linha(1, 74, G_GRANDE)]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null }); // caminho antigo: maior resto, total = soma
      expect(await tenta(c, () => grava([linha(1, 75, G_GRANDE, false)]))).toMatchObject({ msg: "sobra_nao_confirmada: v1 total 75 sobra 3" });
      await grava([linha(1, 75, G_GRANDE, true)]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 75, g: G7272, sp: A });
      // sem sobra: pc 72 com tamanhos quaisquer → a conta nova, total = soma, sem marca (e a marca antiga sai)
      await grava([linha(1, 72, G_GRANDE)]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 72, g: G7272, sp: null, se: null });
    });
  });

  it("gravador PC (Plan. Tecido, sem tamanhos): total = o digitado; sobra só confirmada; chave ausente = maior resto; inalterada = nenhuma DML; troca de proporção desfaz a inalterada", async () => {
    await withTx(async (c) => {
      const { m } = await cenarioSheet(c);
      await como(c, A);
      const grava = (linhas: unknown, prop: unknown = null) => c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, $3::jsonb, 'pc_vale')`, [m, J(linhas), J(prop)]);
      const pc = (t: number, conf?: boolean, extra: Record<string, unknown> = {}) => ({ variante_numero: 1, grade_total: t, ...(conf === undefined ? {} : { confirma_sobra: conf }), ...extra });
      await grava([pc(74)]); // chave ausente = maior resto
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: G7274, sp: null });
      expect(await tenta(c, () => grava([pc(75, false)]))).toMatchObject({ msg: "sobra_nao_confirmada: v1 total 75 sobra 3" });
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74 }); // nada gravado
      await grava([pc(74, true, { refazer: true })]);
      const l1 = (await lerLinhas(c, m))[0];
      expect(l1).toMatchObject({ t: 74, g: G7272, sp: A });
      await grava([pc(74, true)]); // inalterada (pc igual, proporcao igual, marca valida): nenhuma DML
      expect((await lerLinhas(c, m))[0].ct).toBe(l1.ct);
      await grava([pc(74)]);
      expect((await lerLinhas(c, m))[0].ct).toBe(l1.ct);
      // total que cai numa divisão exata (81 = 9·9): sem sobra, sem marca
      await grava([pc(81)]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 81, sp: null, se: null });
      // sobra "consequência literal": 5 em 1-2-3-3 (S = 9) → tamanhos todos 0, sobram 5 (confirmação pedida)
      expect(await tenta(c, () => grava([pc(5, false)]))).toMatchObject({ msg: "sobra_nao_confirmada: v1 total 5 sobra 5" });
      await grava([pc(5, true)]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 5, g: { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }, sp: A });
      // proporção trocada: a marca/linha deixa de ser "inalterada" e a conta nova da proporção nova vale (74 em 1-1-1-1 = 18/18/18/18, sobra 2)
      await grava([pc(74, true)]);
      await grava([pc(74, true)], PROP_1111);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: { "34|PPP": 18, "36|PP": 18, "38|P": 18, "40|M": 18, "42|G": 0, "44|GG": 0 }, sp: A });
    });
  });

  // ───────────────────────────────────────────── PLAN. TECIDO: o Salvar único ─────────────────────────────────────────────
  async function cenarioPlano(c: PgClient, o: { comCard?: boolean } = {}) {
    await prepara(c);
    await usuario(c, A, "E1D2 Ana");
    await usuario(c, B, "E1D2 Beto");
    const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
    if (o.comCard === false) return { fx, m: null as string | null, v: await vaga(c, null, { prop: PROP_1233 }) };
    const m = await novoCard(c);
    await bloco(c, m, fx, ["vA"]);
    const v = await vaga(c, m, { prop: PROP_1233 });
    await derivaSub(c, m);
    return { fx, m, v };
  }

  it("Plan. Tecido: pç 74 com confirma_sobra → card 74 = 8/16/24/24 marcado; o plano espelha as 4 colunas; a árvore as devolve", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      const t0 = await agora(c);
      const r = await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, true]])])]);
      expect(r.pulados).toEqual([]);
      const [l] = await lerLinhas(c, m!);
      expect(l).toMatchObject({ v: 1, t: 74, g: G7272, sp: A, tp: A });
      expect(l.se!.getTime()).toBeGreaterThanOrEqual(t0.getTime());
      const [pv] = await variantesDoSlot(c, v.slot);
      expect(pv).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      expect(pv.se).toEqual(l.se);
      expect(pv.te).toEqual(l.te);
      const aud = await auditoria(c, m!);
      expect(aud).toHaveLength(1);
      expect(aud[0]).toMatchObject({ entidade: "Grade", tabela: "modelo_grades", user_id: A });
      // a árvore devolve as 4 colunas de cada variante
      const slot = todosSlots(r.arvore).find((s) => s.id === v.slot)!;
      const va = (slot.materiais as { variantes: Record<string, unknown>[] }[])[0].variantes[0];
      expect(va).toMatchObject({ sobra_confirmada_por: A, grade_total_por: A, grade_total: 74 });
      expect(new Date(va.sobra_confirmada_em as string).getTime()).toBe(l.se!.getTime());
      expect(new Date(va.grade_total_em as string).getTime()).toBe(l.te!.getTime());
      // Salvar de novo SÓ de consumo (sem confirma_sobra): a linha do card não é refeita (ctid igual) e a marca segue
      const r2 = await salvaPlano(c, B, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74]], { consumo: 2.2 })])]);
      expect(r2.pulados).toEqual([]);
      const [l2] = await lerLinhas(c, m!);
      expect(l2.ct).toBe(l.ct);
      expect(l2).toMatchObject({ sp: A, tp: A });
      expect(l2.se).toEqual(l.se);
      expect(await auditoria(c, m!)).toHaveLength(1);
    });
  });

  it("Plan. Tecido: pç 74 com confirma_sobra:false → sobra_nao_confirmada e NADA gravado (nem o plano: plan_rev igual)", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      const rev0 = await planRev(c, v.col);
      const arv = await arvoreDe(c, v.col);
      todosSlots(arv).find((s) => s.id === v.slot)!.usar_estoque = true; // uma mudanca de PLANO que cairia junto
      const e = await tenta(c, () => salvaPlano(c, A, v.col, arv, [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, false]])])]));
      expect(e).toMatchObject({ code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      expect(await lerLinhas(c, m!)).toEqual([]);
      expect(await planRev(c, v.col)).toBe(rev0);
      expect((await um<{ u: boolean }>(c, `SELECT usar_estoque AS u FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).u).toBe(false);
      // sem a chave (caminho antigo) vai pelo maior resto, sem marca
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74]])])]);
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
    });
  });

  it("Plan. Tecido: aba velha plan_tecido_aplicar_ao_modelo com 74 (e com tamanhos de 1044) → 8/16/25/25 (maior resto), sem marca", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      await como(c, A);
      for (const g of [undefined, G_GRANDE]) {
        await c.query(`SELECT public._plan_tecido_aplicar_ao_modelo_core($1::uuid, $2::jsonb, true)`, [v.slot, J([matT1(fx, [["vA", 74, g]])])]);
        expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      }
    });
  });

  it("Plan. Tecido, vaga SEM card: sobra confirmada no _arvore → variante marcada + audit (plan_tecido_variantes); próximo Salvar sem mexer restaura a marca; total mudado a apaga; sobra mudada sem confirmação dá erro com a vaga", async () => {
    await withTx(async (c) => {
      const { fx, v } = await cenarioPlano(c, { comCard: false });
      const base = await arvoreDe(c, v.col);
      // 1) confirmada no _arvore
      const arv1 = arvoreComVaga(base, v.slot, fx, "vA", 74, G7272, true);
      await salvaPlano(c, A, v.col, arv1, []);
      const [p1] = await variantesDoSlot(c, v.slot);
      expect(p1).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      expect(p1.se).not.toBeNull();
      const aud = await auditoria(c, v.slot);
      expect(aud).toHaveLength(1);
      expect(aud[0]).toMatchObject({ entidade: "Plan. Tecido", tabela: "plan_tecido_variantes", registro_id: v.slot, user_id: A, descricao: "Confirmou sobra de 2 peça(s) pela proporção" });
      expect(aud[0].dados).toEqual({ [`Grade v1 · ${fx.nomeCor.azul} · sobra confirmada`]: { para: "total 74 · sobram 2 · grade 8/16/24/24/0/0" } });
      // 2) Salvar sem mexer (a árvore volta do banco, sem confirma_sobra): a marca é RESTAURADA, igual, sem nova auditoria
      await salvaPlano(c, B, v.col, await arvoreDe(c, v.col), []);
      const [p2] = await variantesDoSlot(c, v.slot);
      expect(p2).toMatchObject({ t: 74, sp: A, tp: A });
      expect(p2.se).toEqual(p1.se);
      expect(await auditoria(c, v.slot)).toHaveLength(1);
      // 3) sobra MUDADA (75: sobra 3) sem confirmação → erro com a vaga; nada muda
      const arv3 = arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 75, G7272);
      const e = await tenta(c, () => salvaPlano(c, B, v.col, arv3, []));
      expect(e).toMatchObject({ code: "P0001", msg: `sobra_nao_confirmada: vaga ${v.slot} v1 total 75 sobra 3` });
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 74, sp: A });
      // 4) total mudado para um que não tem sobra (72 = Σ): a marca some e o autor do total passa a ser quem mudou
      const arv4 = arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 72, G7272);
      await salvaPlano(c, B, v.col, arv4, []);
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 72, sp: null, se: null, tp: B });
      // 5) nova sobra (75) COM confirmação por B: marca nova de B, 2ª auditoria
      const arv5 = arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 75, G7272, true);
      await salvaPlano(c, B, v.col, arv5, []);
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 75, sp: B, tp: B });
      expect(await auditoria(c, v.slot)).toHaveLength(2);
    });
  });

  it("Plan. Tecido: criar card de vaga com sobra confirmada → card com 8/16/24/24 e a marca ORIGINAL (quem/quando da vaga), sem nova auditoria de Grade; criar com confirma_sobra no payload = marca de quem criou", async () => {
    await withTx(async (c) => {
      const { fx, v } = await cenarioPlano(c, { comCard: false });
      await salvaPlano(c, A, v.col, arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 74, G7272, true), []);
      const [pv] = await variantesDoSlot(c, v.slot);
      expect(pv.sp).toBe(A);
      await como(c, B); // quem CRIA o card é outra pessoa
      const mid = (await um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v.slot, nome: "ITEST-E1D2 criado", materiais: [matT1(fx, [["vA", 74]])] })])).m;
      const [l] = await lerLinhas(c, mid);
      expect(l).toMatchObject({ t: 74, g: G7272, sp: A, tp: A }); // a marca ORIGINAL da vaga (A), nao a de B
      expect(l.se).toEqual(pv.se);
      expect(l.te).toEqual(pv.te);
      expect(await auditoria(c, mid)).toEqual([]); // a confirmacao ja foi auditada na vaga
      // a vaga ficou ligada ao card e a cópia do plano = a derivada dele (as 4 colunas iguais)
      const [pv2] = await variantesDoSlot(c, v.slot);
      expect(pv2).toMatchObject({ sp: A, tp: A });
      expect(pv2.se).toEqual(l.se);

      // outra vaga SEM marca: o card nasce pelo maior resto; com confirma_sobra no payload nasce marcado por quem criou (+ audit de Grade)
      const v2 = await vaga(c, null, { col: v.col, slotIndex: 1, prop: PROP_1233 });
      const m2 = (await um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v2.slot, nome: "ITEST-E1D2 criado 2", materiais: [matT1(fx, [["vA", 74]])] })])).m;
      expect((await lerLinhas(c, m2))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      const v3 = await vaga(c, null, { col: v.col, slotIndex: 2, prop: PROP_1233 });
      const m3 = (await um<{ m: string }>(c, `SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: v3.slot, nome: "ITEST-E1D2 criado 3", materiais: [matT1(fx, [["vA", 74, undefined, true]])] })])).m;
      expect((await lerLinhas(c, m3))[0]).toMatchObject({ t: 74, g: G7272, sp: B, tp: B });
      expect(await auditoria(c, m3)).toHaveLength(1);
    });
  });

  it("Replicar: card com linha confirmada → a cópia sai com a mesma grade e a marca ORIGINAL (quem/quando); a cópia das variantes do plano leva as 4 colunas; linha sem marca = maior resto como antes", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, true]])])]);
      const orig = (await lerLinhas(c, m!))[0];
      expect(orig).toMatchObject({ t: 74, g: G7272, sp: A });
      const col2 = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, 'ITEST E1D2 rep', 'rascunho') RETURNING id`, [T])).id;
      await como(c, B);
      const rep = await um<{ out: { novo_modelo_id: string; slot_id: string }[] }>(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], null::integer) AS out`, [T, col2, m]);
      const novo = rep.out[0].novo_modelo_id;
      const cp = (await lerLinhas(c, novo))[0];
      expect(cp).toMatchObject({ t: 74, g: G7272, sp: A, tp: A }); // marca ORIGINAL de A (quem replicou foi B)
      expect(cp.se).toEqual(orig.se);
      expect(cp.te).toEqual(orig.te);
      expect(await auditoria(c, novo)).toEqual([]);
      const [pvc] = await variantesDoSlot(c, rep.out[0].slot_id);
      expect(pvc).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      expect(pvc.se).toEqual(orig.se);
      // original SEM confirmação (a conta antiga 74 = 8/16/25/25): a cópia segue como antes, sem marca
      const o2 = await novoCard(c);
      await semeia(c, o2, [{ v: 1, g: G7274, t: 74 }]);
      const rep2 = await um<{ out: { novo_modelo_id: string }[] }>(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], null::integer) AS out`, [T, col2, o2]);
      expect((await lerLinhas(c, rep2.out[0].novo_modelo_id))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      // original com a marca INVALIDA pela proporção (a do card mudou depois): a cópia não herda a marca (maior resto, total = soma)
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1111)]));
      const rep3 = await um<{ out: { novo_modelo_id: string }[] }>(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], null::integer) AS out`, [T, col2, m]);
      expect((await lerLinhas(c, rep3.out[0].novo_modelo_id))[0]).toMatchObject({ t: 74, sp: null, se: null });
    });
  });

  it("Plan. Tecido: o pç mudou → grade_total_por = quem mudou; Salvar só de consumo → o autor é mantido (a foto devolve o autor da vaga sem card)", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 72]])])]); // 72 = Σ, sem sobra
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 72, tp: A, sp: null });
      await salvaPlano(c, B, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 72]], { consumo: 3 })])]); // só consumo
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 72, tp: A }); // o autor de 72 segue sendo A
      await salvaPlano(c, B, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 90]])])]); // muda o pç (90 = 10·9: sem sobra)
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 90, tp: B });
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 90, tp: B });
      // vaga sem card: o autor do total também segue o total
      const v2 = await vaga(c, null, { col: v.col, slotIndex: 1, prop: PROP_1233 });
      await salvaPlano(c, A, v.col, arvoreComVaga(await arvoreDe(c, v.col), v2.slot, fx, "vA", 72, G7272), [cardIn(v, m!, [matT1(fx, [["vA", 90]])])]);
      expect((await variantesDoSlot(c, v2.slot))[0]).toMatchObject({ t: 72, tp: A });
      await salvaPlano(c, B, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 90]])])]);
      expect((await variantesDoSlot(c, v2.slot))[0]).toMatchObject({ t: 72, tp: A });
    });
  });

  // ───────────────────────────────────────────── ROUND DE CORREÇÃO 1 (revisão Opus): I1 e I2 ─────────────────────────────────────────────
  it("I1 (Ruling 75): confirma_sobra no `_arvore` de vaga COM card é IGNORADA — nenhuma marca no plano sem auditoria, e o card NÃO a herda (copia_de) no Salvar seguinte; pelo `_cards` (que audita) a confirmação vale", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c);
      // 1) o `_arvore` pede a confirmação da vaga COM card (74 = 8/16/24/24, sobra 2) e nenhum card vem em `_cards`
      await salvaPlano(c, A, v.col, arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 74, G7272, true), []);
      const [p1] = await variantesDoSlot(c, v.slot);
      // a marca NÃO nasceu (nem sem auditoria). Com a 350000 (C-054, o Salvar deriva o plano de TODO card da coleção) o plano dessa vaga COM card que a aba não tocou volta a ser o card — que ainda não tem linha de grade (0, sem tamanhos); sem ela fica o que o `_arvore` mandou
      const com350 = await e1Viva(c, E1_MIGS.find((x) => x.id === "350000")!);
      expect(p1).toMatchObject(com350 ? { t: 0, g: {}, sp: null, se: null } : { t: 74, g: G7272, sp: null, se: null });
      expect(await auditoria(c, v.slot)).toEqual([]);
      expect(await auditoria(c, m!)).toEqual([]);
      expect(await lerLinhas(c, m!)).toEqual([]);
      // 2) o card sobe depois com 74 SEM confirma_sobra: nada a copiar da vaga — maior resto, sem marca e sem auditoria
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74]])])]);
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      expect(await auditoria(c, m!)).toEqual([]);
      expect(await auditoria(c, v.slot)).toEqual([]);
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null }); // o plano espelha o card
      // 3) o `_arvore` volta a pedir a confirmação junto de um card SEM ela: o card manda (maior resto), a vaga não ganha marca
      await salvaPlano(c, B, v.col, arvoreComVaga(await arvoreDe(c, v.col), v.slot, fx, "vA", 74, G7272, true), [cardIn(v, m!, [matT1(fx, [["vA", 74]])])]);
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 74, g: G7274, sp: null, se: null });
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ sp: null, se: null });
      expect(await auditoria(c, m!)).toEqual([]);
      // controle: a confirmação pelo `_cards` (o gravador do card audita) vale — marca + 1 linha de auditoria, e o plano a espelha (o total muda antes: 74 já gravado e reenviado igual é linha inalterada, sem DML)
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 72]])])]);
      await salvaPlano(c, A, v.col, await arvoreDe(c, v.col), [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, true]])])]);
      expect((await lerLinhas(c, m!))[0]).toMatchObject({ t: 74, g: G7272, sp: A });
      expect(await auditoria(c, m!)).toHaveLength(1);
      expect((await variantesDoSlot(c, v.slot))[0]).toMatchObject({ t: 74, g: G7272, sp: A });
    });
  });

  /** O Salvar VELHO do plano (aba antiga/API): `salvar_plan_tecido(uuid, jsonb, integer)` — o wrapper chama o core que apaga e reinsere as variantes. */
  async function salvaPlanoVelho(c: PgClient, u: string, col: string, arvore: unknown): Promise<string> {
    await como(c, u);
    return (await um<{ r: string }>(c, `SELECT public.salvar_plan_tecido($1::uuid, $2::jsonb, null::integer) AS r`, [col, J(arvore)])).r;
  }
  it("I2 (Ruling 74): o Salvar VELHO do plano mexendo numa vaga MANTÉM as marcas das outras e as da própria se a grade não mudou; grade mudada perde a sobra (sem recusar); o autor do total segue o total", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenarioPlano(c); // vaga COM card
      const v1 = await vaga(c, null, { col: v.col, slotIndex: 1, prop: PROP_1233 });
      const v2 = await vaga(c, null, { col: v.col, slotIndex: 2, prop: PROP_1233 });
      // o caminho novo confirma a sobra (74 = 8/16/24/24) nas 3 vagas: a do card pelo `_cards`, as 2 sem card pelo `_arvore`
      let arv = arvoreComVaga(await arvoreDe(c, v.col), v1.slot, fx, "vA", 74, G7272, true);
      arv = arvoreComVaga(arv, v2.slot, fx, "vA", 74, G7272, true);
      await salvaPlano(c, A, v.col, arv, [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, true]])])]);
      const foto = async () => ({ card: (await variantesDoSlot(c, v.slot))[0], v1: (await variantesDoSlot(c, v1.slot))[0], v2: (await variantesDoSlot(c, v2.slot))[0], linha: (await lerLinhas(c, m!))[0] });
      const f0 = await foto();
      for (const k of ["card", "v1", "v2"] as const) expect(f0[k], k).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      expect(f0.linha).toMatchObject({ sp: A, tp: A });
      const naudit = async () => (await auditoria(c, v.slot)).length + (await auditoria(c, v1.slot)).length + (await auditoria(c, v2.slot)).length + (await auditoria(c, m!)).length;
      expect(await naudit()).toBe(3); // card (Grade), v1 e v2 (Plan. Tecido)

      // 1) o Salvar velho (outra pessoa) mexe SÓ na vaga 2 sem tocar na grade (um campo de plano): as marcas das 3 vagas ficam IGUAIS (quem, quando e o autor do total)
      const a1 = await arvoreDe(c, v.col);
      todosSlots(a1).find((x) => x.id === v2.slot)!.usar_estoque = true;
      await salvaPlanoVelho(c, B, v.col, a1);
      expect((await um<{ u: boolean }>(c, `SELECT usar_estoque AS u FROM public.plan_tecido_slots WHERE id = $1`, [v2.slot])).u).toBe(true); // o Salvar velho gravou
      const f1 = await foto();
      expect(f1).toEqual(f0);
      expect(await naudit()).toBe(3);

      // 2) o Salvar velho muda o TOTAL da vaga 2 para 72 (Σ, sem sobra): a marca dela some e o autor do total passa a ser quem salvou (B); as outras 2 ficam como estavam
      await salvaPlanoVelho(c, B, v.col, arvoreComVaga(await arvoreDe(c, v.col), v2.slot, fx, "vA", 72, G7272));
      const f2 = await foto();
      expect(f2.v2).toMatchObject({ t: 72, sp: null, se: null, tp: B });
      expect(f2.v1).toEqual(f0.v1);
      expect(f2.card).toEqual(f0.card);
      expect(f2.linha).toEqual(f0.linha);

      // 3) o Salvar velho muda a vaga 2 para uma NOVA sobra (75 → sobram 3) SEM confirmação: NÃO recusa (como antes), grava e fica sem marca; `confirma_sobra` no `_arvore` do Salvar velho não confirma nada
      await salvaPlanoVelho(c, A, v.col, arvoreComVaga(await arvoreDe(c, v.col), v2.slot, fx, "vA", 75, G7272, true));
      const f3 = await foto();
      expect(f3.v2).toMatchObject({ t: 75, g: G7272, sp: null, se: null, tp: A });
      expect(f3.v1).toEqual(f0.v1);
      expect(f3.card).toEqual(f0.card);

      // 4) o Salvar velho muda só os TAMANHOS da vaga 1 (mesmo total 74, agora 8/16/25/25 = Σ): a confirmação some (não é mais a forma da sobra), o autor do total (mesmo total) fica
      await salvaPlanoVelho(c, B, v.col, arvoreComVaga(await arvoreDe(c, v.col), v1.slot, fx, "vA", 74, G7274));
      const f4 = await foto();
      expect(f4.v1).toMatchObject({ t: 74, g: G7274, sp: null, se: null, tp: A });
      expect(f4.v1.te).toEqual(f0.v1.te);
      expect(f4.card).toEqual(f0.card);
      expect(f4.linha).toEqual(f0.linha);

      // nenhum dos Salvar velhos auditou nada (a restauração não é confirmação nova)
      expect(await naudit()).toBe(3);
      // o Salvar NOVO continua recusando a sobra mudada sem confirmar numa vaga SEM card (`_recusar`): a vaga 2 (75, sem marca) reenviada igual passa; 76 recusa
      const arv76 = arvoreComVaga(await arvoreDe(c, v.col), v2.slot, fx, "vA", 76, G7272);
      const e = await tenta(c, () => salvaPlano(c, A, v.col, arv76, [cardIn(v, m!, [matT1(fx, [["vA", 74, undefined, true]])])]));
      expect(e).toMatchObject({ code: "P0001", msg: `sobra_nao_confirmada: vaga ${v2.slot} v1 total 76 sobra 4` });
    });
  });


  // ───────────────────────────────────────────── CAD / EXPLOSÃO nos TAMANHOS ─────────────────────────────────────────────
  it("Explosão de card 74/8-16-24-24 → cad_grades.grade_total_planejada/real = 72; o consumo de aviamento do CAD = consumo × 72", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      await bloco(c, m, fx, ["v1a"]);
      // card com a sobra confirmada (como o Sheet gravaria) + 1 aviamento no BOM com consumo 2
      await como(c, A);
      await c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'recusa')`, [m, J([linha(1, 74, G7272, true)])]);
      const avi = (await um<{ id: string }>(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, 'ITEST E1D2 avi', 1) RETURNING id`, [T])).id;
      await semJwt(c, async () => {
        // o gate de etapa le a posicao DERIVADA quando a chave do kanban automatico esta ligada (a unica porta de escrita da chave e a GUC da RPC): desliga ANTES de pôr o status
        await c.query("SELECT set_config('app.kanban_chave', 'rpc', true)");
        await c.query(`UPDATE public.tenant_config SET kanban_automatico = false, explosao_envio_status = NULL WHERE tenant_id = $1`, [T]);
        await c.query("SELECT set_config('app.kanban_chave', '', true)");
        await c.query(`INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo) VALUES ($1, $2, 1, 2)`, [m, avi]);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'aprovado', status_planejamento = 'aprovado' WHERE id = $1`, [m]);
      });
      await comoUsuario(c, A);
      const cad = (await um<{ id: string }>(c, `SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null) AS id`, [m])).id;
      const cg = (await c.query(`SELECT variante_numero AS v, grade_total_planejada AS tp, grade_total_real AS tr, grades_planejadas AS g FROM public.cad_grades WHERE cad_id = $1`, [cad])).rows;
      expect(cg).toEqual([{ v: 1, tp: 72, tr: 72, g: G7272 }]);
      const ca = (await c.query(`SELECT consumo, quantidade_enviar AS qe, quantidade_separar AS qs FROM public.cad_aviamentos WHERE cad_id = $1`, [cad])).rows;
      expect(ca).toHaveLength(1);
      expect(Number(ca[0].qe)).toBe(144); // 2 x 72 (nao 2 x 74)
      expect(Number(ca[0].qs)).toBe(144);
    });
  });

  it("correção (passo 7): card com sobra confirmada 74 / tamanhos 72 e CAD ainda não cortado → cad_grades recebe 72 com os tamanhos; a lista não acusa o CAD nem a cópia do plano", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cenarioSheet(c);
      await bloco(c, m, fx, ["v1a"]);
      await como(c, A);
      await c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'recusa')`, [m, J([linha(1, 74, G7272, true)])]);
      const v = await vaga(c, m, { prop: PROP_1233 });
      await derivaSub(c, m);
      // CAD nao cortado, com a linha da cor 1 ainda "velha" (total 10 / tamanhos 10)
      const cad = await semJwt(c, async () => {
        const id = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, m])).id;
        const ct = (await um<{ id: string }>(c, `INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id`, [id, fx.art])).id;
        await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)`, [ct, fx.vt.v1a]);
        await c.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grade_total_planejada, grades_reais, grade_total_real) VALUES ($1, 1, '{"34|PPP":10}'::jsonb, 10, '{"34|PPP":10}'::jsonb, 10)`, [id]);
        return id;
      });
      await semJwt(c, () => c.query(`SELECT public._e1_correcao_card($1::uuid)`, [m]));
      const cg = (await c.query(`SELECT variante_numero AS v, grade_total_planejada AS tp, grade_total_real AS tr, grades_planejadas AS g, grades_reais AS gr FROM public.cad_grades WHERE cad_id = $1`, [cad])).rows;
      expect(cg).toEqual([{ v: 1, tp: 72, tr: 72, g: G7272, gr: G7272 }]);
      expect((await lerLinhas(c, m))[0]).toMatchObject({ t: 74, g: G7272, sp: A }); // a correcao NAO refaz a sobra confirmada
      const lista = (await c.query(`SELECT grupos FROM public._e1_correcao_lista_core(ARRAY[$1]::uuid[])`, [m])).rows;
      // o card coerente (confirmado) nao entra com CAD/PLANO/G1/G3 (a lista so devolve card com algum grupo)
      for (const l of lista) {
        const gr = l.grupos as string[];
        for (const x of ["CAD", "PLANO", "G1", "G3"]) expect(gr, x).not.toContain(x);
      }
      expect(v.slot).toBeTruthy();
    });
  });

  // ───────────────────────────────────────────── a MIGRATION: ACL, só catálogo, idempotente, volta, guarda ─────────────────────────────────────────────
  it("ida: as 16 funções no md5 'depois' registrado; as 2 novas e as 13 internas só service_role (o RPC velho do plano mantém authenticated); só ASCII nos textos novos; nenhuma trava de tabela nova", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "170000");
      await aplicaE1(c, "175000");
      const regs = E1_MD5["176000"];
      for (const [sig, par] of Object.entries(regs)) if (par.antes) expect(await md5Fn(c, sig), `${sig} antes`).toBe(par.antes);
      for (const s of NOVAS) expect(await md5Fn(c, s)).toBeNull();
      const locks = async (): Promise<string[]> =>
        (await c.query(`SELECT cl.relname || ':' || l.mode AS x FROM pg_locks l JOIN pg_class cl ON cl.oid = l.relation WHERE l.pid = pg_backend_pid() AND cl.relnamespace = 'public'::regnamespace AND cl.relkind IN ('r','p','i') AND l.mode <> 'AccessShareLock' ORDER BY 1`)).rows.map((r) => r.x as string);
      const antes = await locks();
      await aplicarArquivo(c, MIG);
      const depois = await locks();
      expect(depois.filter((x) => !antes.includes(x))).toEqual([]); // so funcoes: nenhuma trava de tabela alem da leitura (a validacao do corpo de uma funcao SQL le as tabelas)
      for (const [sig, par] of Object.entries(regs)) expect(await md5Fn(c, sig), sig).toBe(par.depois);
      for (const s of NOVAS) expect(await aclDe(c, s)).toEqual(ACL_INTERNA);
      for (const s of REDEF_INTERNAS) expect(await aclDe(c, s), s).toEqual(ACL_INTERNA);
      expect(REDEF_INTERNAS).toHaveLength(13);
      expect(await aclDe(c, SIG_PT)).toEqual(ACL_RPC); // a ACL do RPC publico foi PRESERVADA (CREATE OR REPLACE) — nenhum GRANT novo
      expect(await um<{ a: boolean; b: boolean; d: boolean }>(c, "SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS a, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS b, has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS d", [SIG_PT])).toEqual({ a: false, b: true, d: true });
      for (const s of NOVAS) {
        const d = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [s])).d;
        expect(d).toMatch(ASCII);
        expect(await um<{ x: boolean; y: boolean }>(c, "SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS x, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS y", [s])).toEqual({ x: false, y: false });
      }
      expect(await e1Viva(c, M176)).toBe(true);
      // as funcoes novas ASCII (so escape \u dentro de literal): o texto `_e1_audit_sobra` leva os acentos por escape
      const aud = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_AUDIT])).d;
      expect(aud).toContain("\\u00e7");
    });
  });

  it("Ruling 72 / M5: função de public que CITA um nome da 175000 (_e1_sobra, _e1_sobra_aceita, _e1_destrinchar_mr, _e1_pesos_reduzidos) é função que o CHAMA — comentário não cita o que não usa (os _down antigos varrem o prosrc); e nenhum GRANT novo ao cliente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const nomes = ["_e1_sobra", "_e1_sobra_aceita", "_e1_destrinchar_mr", "_e1_pesos_reduzidos"];
      const sigs = Object.keys(E1_MD5["176000"]);
      for (const sig of sigs) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        for (const n of nomes) {
          if (new RegExp(`(?<![A-Za-z0-9_])${n}(?![A-Za-z0-9_])`).test(src)) expect(src, `${sig} cita ${n} sem chamar`).toMatch(new RegExp(`public\\.${n}\\(`));
        }
      }
      // a 176000 não acrescenta NENHUM GRANT: o cliente não tem escrita em modelo_grades/plan_tecido_variantes (achado de segurança do coordenador)
      for (const t of ["modelo_grades", "plan_tecido_variantes"]) {
        const g = (await c.query(`SELECT privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = $1 AND grantee = 'authenticated' AND privilege_type IN ('INSERT','UPDATE','DELETE')`, [t])).rows;
        expect(g, t).toEqual([]);
      }
    });
  });

  it("idempotente (a 2ª ida não muda nada) e volta: _down devolve os 14 ANTES (inclusive o RPC velho do plano, aa2d348e) e derruba as 2 novas; ida de novo; _down idempotente", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "170000");
      await aplicaE1(c, "175000");
      const regs = E1_MD5["176000"];
      const snap = async () => Object.fromEntries(await Promise.all(Object.keys(regs).map(async (s) => [s, await md5Fn(c, s)])));
      const antes = await snap();
      expect(antes[SIG_PT]).toBe("aa2d348e246d1f2c22a6605721a5d009"); // o RPC velho do plano antes da 176000 = o da Modularidade (o pino do e1-salvar-unico)
      await aplicarArquivo(c, MIG);
      const d1 = await snap();
      await aplicarArquivo(c, MIG); // 2a ida: idempotente
      expect(await snap()).toEqual(d1);
      await aplicarArquivo(c, DOWN);
      const v1 = await snap();
      expect(v1).toEqual(antes);
      for (const s of NOVAS) expect(await md5Fn(c, s)).toBeNull();
      await aplicarArquivo(c, DOWN); // _down idempotente
      expect(await snap()).toEqual(antes);
      await aplicarArquivo(c, MIG);
      expect(await snap()).toEqual(d1);
      expect(await e1Viva(c, M176)).toBe(true);
      // o harness volta tudo LIFO (176000 -> 175000 -> ...) e aplica de novo
      await voltaE1SePreciso(c, "170000");
      expect(await e1Viva(c, M176)).toBe(false);
      await aplicaE1(c, "176000");
      expect(await e1Viva(c, M176)).toBe(true);
    });
  });

  it("guardas: sem a 175000 a ida recusa (e1b8_dep); dependência alterada recusa; função nova com outro texto recusa; _down recusa se outra função usa as novas", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "170000");
      await aplicaE1(c, "170000");
      const e0 = await tenta(c, () => aplicarArquivo(c, MIG)); // sem a 175000: `_e1_destrinchar` no texto de antes
      expect(e0?.msg).toMatch(/e1b8_dep: public\._e1_(destrinchar|sobra_aceita|dist_refazer)/);
      await aplicaE1(c, "175000");
      // dependencia alterada (a conta do maior resto da 175000 com um comentario a mais)
      const d = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure('public._e1_sobra(integer,jsonb,text[],text)')) AS d")).d;
      await c.query(d.replace("AS $function$", "AS $function$ /* alterado */"));
      const e1 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(e1?.msg).toMatch(/e1b8_dep: public\._e1_sobra\(integer/);
      await c.query(d);
      for (const s of NOVAS) expect(await md5Fn(c, s)).toBeNull();
      // viva; função nova com outro texto: recusa a 2a ida
      await aplicarArquivo(c, MIG);
      const a = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_AUDIT])).d;
      await c.query(a.replace("AS $function$", "AS $function$ /* alterado */"));
      const e2 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(e2?.msg).toMatch(/e1b8_dep: public\._e1_audit_sobra/);
      await c.query(a);
      // outra funcao de public que usa a nova: o _down recusa e nada muda
      await c.query(`CREATE FUNCTION public._e1d2_usa() RETURNS void LANGUAGE sql AS $$ SELECT public._e1_audit_sobra(NULL, 'x', 'x', NULL, 1, NULL, 1, 1, NULL) $$`);
      const snap = await md5Fn(c, SIG_APLICAR);
      const e3 = await tenta(c, () => aplicarArquivo(c, DOWN));
      expect(e3?.msg).toMatch(/e1b8_down: ainda usam as funcoes da 176000: _e1d2_usa/);
      expect(await md5Fn(c, SIG_APLICAR)).toBe(snap);
      await c.query(`DROP FUNCTION public._e1d2_usa()`);
      await aplicarArquivo(c, DOWN);
      for (const s of NOVAS) expect(await md5Fn(c, s)).toBeNull();
    });
  });
});
