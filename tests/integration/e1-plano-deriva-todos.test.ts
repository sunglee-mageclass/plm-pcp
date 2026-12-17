// E1 / Debugger 2ª rodada (C-054, 17/dez): migration 20261231350000_e1_plano_deriva_todos (+ `_down` em supabase/rollback/) = o SALVAR do Plan. Tecido DERIVA o plano de TODO card interno da coleção (não só os de `_cards`) e NÃO
// carimba autor falso nas vagas que a aba não tocou. Achado: uma aba com a lista de cards VELHA manda a cor de um card que ela não tocou com o pç/a grade de ANTES; o Salvar único apaga e reinsere TODAS as variantes como a aba mandou e só
// derivava (card → plano) os de `_cards`. Resultado: plano da vaga = 18 enquanto o card = 74 confirmado (a PRÉVIA DO PEDIDO lê o plano: −67,2 m) e `grade_total_por` = quem salvou a aba velha (autor FALSO: ele nunca tocou na vaga).
// A 350000 redefine 2 funções (`_e1_plano_marcas_aplicar`: vaga com card de fora de `_cards` devolve as 4 colunas da foto, sem carimbar/limpar/recusar; `_salvar_plan_tecido_cards_core`: passa a lista de `_cards` na chave `_cards` da foto e
// deriva TODO card interno da coleção com vaga no plano).
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration é aplicada DENTRO da txn pelo harness (aplicarArquivo: sem BEGIN/COMMIT, NUNCA \i) e a cópia NÃO a recebe de forma permanente por este arquivo. O Plan. Tecido
// chama o core do Salvar único como postgres com o JWT de um usuário da loja (os gatilhos leem auth.uid()), como o e1-sobra-gravar.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, aplicaE1Deriva, voltaE1SePreciso, e1Viva, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const M350 = E1_MIGS.find((m) => m.id === "350000")!;
const M340 = E1_MIGS.find((m) => m.id === "340000")!;
const M176 = E1_MIGS.find((m) => m.id === "176000")!;
const M160 = E1_MIGS.find((m) => m.id === "160000")!;
const MIG = M350.mig;
const DOWN = M350.down;
const SIG_M = "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)";
const SIG_C = "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)";
const SIG_DERIVAR = "public._e1_plano_derivar(uuid)";
const SIG_CORE = "public._salvar_plan_tecido_core(uuid,jsonb,integer)";
const ANTES_M = E1_MD5["350000"][SIG_M].antes!;
const DEPOIS_M = E1_MD5["350000"][SIG_M].depois;
const ANTES_C = E1_MD5["350000"][SIG_C].antes!;
const DEPOIS_C = E1_MD5["350000"][SIG_C].depois;
const ACL_INTERNA = ["postgres=X/postgres", "service_role=X/postgres"];
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
// o ÚNICO literal acentuado do texto das funções (o RAISE do core, parte do md5 do ANTES e do DEPOIS: byte a byte)
const LITERAL_ACENTUADO = "'Coleção não encontrada ou sem permissão.'";
const ASCII = /^[\x00-\x7F]*$/;

const A = USER_TESTE; // quem confirma
const B = "e1d20000-0000-4000-8000-0000000000b2"; // a outra pessoa da loja (a aba velha)
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // 74 em 1-2-3-3: soma 72, sobram 2
const G18 = { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 }; // 18 em 1-2-3-3 (exato, sem sobra)
const G27 = { "34|PPP": 3, "36|PP": 6, "38|P": 9, "40|M": 9, "42|G": 0, "44|GG": 0 }; // 27 (exato)
const G36 = { "34|PPP": 4, "36|PP": 8, "38|P": 12, "40|M": 12, "42|G": 0, "44|GG": 0 }; // 36 (exato)
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const aclDe = async (c: PgClient, sig: string): Promise<string[]> =>
  (await um<{ a: string[] | null }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a ?? [];
const atribDe = async (c: PgClient, sig: string): Promise<string> =>
  (await um<{ a: string }>(c, "SELECT p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a;

type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT p350_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT p350_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT p350_t");
    await c.query("RELEASE SAVEPOINT p350_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

/** A E1 até a 176000 viva; a 350000 aplicada (ou, com `sem350`, DESFEITA = o estado de hoje na cópia); a grade de tamanhos da Loja Teste FIXA. */
async function prepara(c: PgClient, o: { sem350?: boolean } = {}): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await aplicaE1(c, "176000");
  await voltaE1SePreciso(c, "340000"); // só a 350000 vem depois da 340000: se a cópia/gancho a trouxe, desfaz (LIFO) — e a aplica de novo abaixo
  if (!o.sem350) await aplicarArquivo(c, MIG);
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
}

// ───────────────────────────────────────────── usuários, cards, fixtures (o mesmo palco do e1-sobra-gravar) ─────────────────────────────────────────────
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
async function novoCard(c: PgClient, o: { prop?: unknown } = {}): Promise<string> {
  return semJwt(c, async () =>
    (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', false, $3::jsonb, 'letra') RETURNING id`,
        [T, `ITEST-E1P350 ${Math.random().toString(36).slice(2, 8)}`, J(o.prop ?? PROP_1233)],
      )
    ).id,
  );
}
type Fx = { art: string; cor: Record<string, string>; vt: Record<string, string> };
async function fixture(c: PgClient): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1P350 t1', 'metro', 10) RETURNING id`, [T]);
    const cor: Record<string, string> = {};
    for (const n of ["azul", "verde"]) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1P350 cor ${n}`]);
    const vt: Record<string, string> = {};
    for (const [nome, corN] of [["vA", "azul"], ["vV", "verde"]]) vt[nome] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, nome, cor[corN]]);
    return { art, cor, vt };
  });
}
/** Bloco do BOM (Tecido 1) com a variante vA na `ordem` 1 — como postgres, sem JWT. */
async function bloco(c: PgClient, m: string, fx: Fx): Promise<void> {
  await semJwt(c, async () => {
    const mt = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo) VALUES ($1, $2, 1, 'tecido', 1) RETURNING id`, [m, fx.art])).id;
    await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)`, [mt, fx.vt.vA]);
  });
}
type Linha = { v: number; g: Record<string, number>; t: number; sp: string | null; se: Date | null; tp: string | null; te: Date | null };
const lerLinhas = async (c: PgClient, m: string): Promise<Linha[]> =>
  (
    await c.query(
      `SELECT variante_numero AS v, grades AS g, grade_total AS t, sobra_confirmada_por AS sp, sobra_confirmada_em AS se, grade_total_por AS tp, grade_total_em AS te FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`,
      [m],
    )
  ).rows;
type Vaga = { col: string; plan: string; slot: string };
async function vaga(c: PgClient, m: string | null, o: { col?: string; slotIndex?: number } = {}): Promise<Vaga> {
  return semJwt(c, async () => {
    const col = o.col ?? (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1P350 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) ON CONFLICT (colecao_id) DO UPDATE SET colecao_id = excluded.colecao_id RETURNING id`, [T, col])).id;
    const sub = (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 LIMIT 1`, [plan])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
    const lin = (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 LIMIT 1`, [sub])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
    const slot = (
      await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, 'vaga E1P350', $4, $5::jsonb) RETURNING id`, [
        T, lin, o.slotIndex ?? 0, m, J(PROP_1233),
      ])
    ).id;
    if (m) await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
    return { col, plan, slot };
  });
}
async function derivaSub(c: PgClient, m: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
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
const cardIn = (v: Vaga, m: string, materiais: unknown[]) => ({ slot_id: v.slot, modelo_id: m, proporcoes: null, confirmar: false, materiais });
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
/** A árvore da TELA de uma aba com a lista de cards VELHA: a vaga do card mostra a cor com o pç/os tamanhos de ANTES (o "vivo vence" do merge usa o card em cache) e sem nenhuma marca. */
function arvoreVelhaDe(a: Arvore, slotId: string, total: number, g: Record<string, number>): Arvore {
  const sl = todosSlots(a).find((x) => x.id === slotId)!;
  const va = (sl.materiais as { variantes: Record<string, unknown>[] }[])[0].variantes[0];
  va.grade_total = total;
  va.grades = g;
  for (const k of ["sobra_confirmada_por", "sobra_confirmada_em", "grade_total_por", "grade_total_em", "confirma_sobra"]) delete va[k];
  return a;
}
/** A árvore de uma vaga SEM card com 1 cor (vA) no Tecido 1 — o que a tela manda no `_arvore`. */
function arvoreComVaga(a: Arvore, slotId: string, fx: Fx, t: number, g: Record<string, number>): Arvore {
  const sl = todosSlots(a).find((x) => x.id === slotId)!;
  sl.materiais = [
    { tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: 1, loss_percent: 0, ordem: 0,
      variantes: [{ variante_tecido_id: fx.vt.vA, cor_id: fx.cor.azul, cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: g, grade_total: t }] },
  ];
  return a;
}

/** 2 cards (R e S) na MESMA coleção, cada um com a cor vA e uma vaga; os dois em 18 (exato). Depois A confirma R = 74 (8/16/24/24, sobram 2): a marca do card R é de A. */
async function cenario(c: PgClient, o: { semConfirmarR?: boolean } = {}) {
  await prepara(c);
  return montaCenario(c, o);
}
async function montaCenario(c: PgClient, o: { semConfirmarR?: boolean } = {}) {
  await usuario(c, A, "E1P350 Ana");
  await usuario(c, B, "E1P350 Beto");
  const fx = await fixture(c);
  const R = await novoCard(c);
  const S = await novoCard(c);
  await bloco(c, R, fx);
  await bloco(c, S, fx);
  const vR = await vaga(c, R);
  const vS = await vaga(c, S, { col: vR.col, slotIndex: 1 });
  await derivaSub(c, R);
  await derivaSub(c, S);
  const col = vR.col;
  // estado inicial: os dois cards em 18 (a aba de A e a de B enxergam o mesmo)
  await salvaPlano(c, A, col, await arvoreDe(c, col), [cardIn(vR, R, [matT1(fx, [["vA", 18]])]), cardIn(vS, S, [matT1(fx, [["vA", 18]])])]);
  if (!o.semConfirmarR) {
    // A (a aba em dia) muda R para 74 e CONFIRMA a sobra pela proporção
    await salvaPlano(c, A, col, await arvoreDe(c, col), [cardIn(vR, R, [matT1(fx, [["vA", 74, undefined, true]])])]);
  }
  return { fx, R, S, vR, vS, col };
}

describe.skipIf(!RODA)("E1 Debugger 2ª rodada — C-054: o Salvar do Plan. Tecido deriva o plano de TODO card da coleção e não carimba autor falso (20261231350000)", () => {
  // ───────────────────────────────────────────── RED → GREEN: os passos do Debugger (verificacao-C050-C051-C054) ─────────────────────────────────────────────
  it("RED (o estado de hoje, SEM a 350000): A confirma R = 74; a aba VELHA de B (lista de cards desatualizada: R = 18) salva o card S → o plano de R volta a 18 SEM marca e com `grade_total_por` = B (que nunca tocou em R); o card R segue 74 de A", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem350: true });
      expect(await e1Viva(c, M350)).toBe(false);
      const { fx, R, S, vR, vS, col } = await montaCenario(c);
      const [cardR0] = await lerLinhas(c, R);
      expect(cardR0).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 74, g: G7272, sp: A, tp: A }); // o plano de R = o card (a derivação do Salvar de A)
      // a aba de B: a árvore do banco (rev em dia) com R como o card VELHO dela mostra (18); ela só mexe no S (27)
      const arvB = arvoreVelhaDe(await arvoreDe(c, col), vR.slot, 18, G18);
      await salvaPlano(c, B, col, arvB, [cardIn(vS, S, [matT1(fx, [["vA", 27]])])]);
      const [pvR] = await variantesDoSlot(c, vR.slot);
      expect(pvR).toMatchObject({ t: 18, g: G18, sp: null, se: null, tp: B }); // o DEFEITO: plano 18 sem marca, autor FALSO = B
      expect((await lerLinhas(c, R))[0]).toEqual(cardR0); // o card nao mudou: 74 de A
      expect((await variantesDoSlot(c, vS.slot))[0]).toMatchObject({ t: 27, g: G27 });
    });
  });

  it("GREEN (com a 350000): os MESMOS passos → o plano de R fica IGUAL ao card (74, 8/16/24/24, marca e autor de A), nenhuma linha do plano com autor B, e S = 27 nos dois lados", async () => {
    await withTx(async (c) => {
      const { fx, R, S, vR, vS, col } = await cenario(c);
      expect(await e1Viva(c, M350)).toBe(true);
      const [cardR0] = await lerLinhas(c, R);
      expect(cardR0).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      const arvB = arvoreVelhaDe(await arvoreDe(c, col), vR.slot, 18, G18);
      const r = await salvaPlano(c, B, col, arvB, [cardIn(vS, S, [matT1(fx, [["vA", 27]])])]);
      expect(r.pulados).toEqual([]);
      const [pvR] = await variantesDoSlot(c, vR.slot);
      expect(pvR).toMatchObject({ t: 74, g: G7272, sp: A, tp: A }); // o card manda: pç, tamanhos, quem confirmou e quem colocou o total
      expect(pvR.se).toEqual(cardR0.se);
      expect(pvR.te).toEqual(cardR0.te);
      expect((await lerLinhas(c, R))[0]).toEqual(cardR0); // o card R intocado
      expect((await variantesDoSlot(c, vS.slot))[0]).toMatchObject({ t: 27, g: G27 });
      expect((await lerLinhas(c, S))[0]).toMatchObject({ t: 27, g: G27, tp: B }); // o autor de S (que B TOCOU) é B
      expect((await variantesDoSlot(c, vS.slot))[0].tp).toBe(B);
      // nenhuma variante do plano da coleção com autor B fora da vaga que B tocou (S)
      const falsos = await um<{ n: number }>(
        c,
        `SELECT count(*)::int AS n FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id JOIN public.plan_tecido_slots s ON s.id = pm.slot_id
          WHERE s.id = $1 AND pv.grade_total_por = $2`,
        [vR.slot, B],
      );
      expect(falsos.n).toBe(0);
      // a árvore devolvida já traz a vaga R derivada (a tela relê o 74)
      const slotR = todosSlots(r.arvore).find((s) => s.id === vR.slot)!;
      expect((slotR.materiais as { variantes: Record<string, unknown>[] }[])[0].variantes[0]).toMatchObject({ grade_total: 74, sobra_confirmada_por: A, grade_total_por: A });
    });
  });

  // ───────────────────────────────────────────── CONTROLES ─────────────────────────────────────────────
  it("controle — Salvar normal (B muda R para 36 pelo `_cards`, a árvore em dia): o card e o plano de R = 36 com B como autor do total; S (não tocado) segue igual ao card e o autor de S não muda", async () => {
    await withTx(async (c) => {
      const { fx, R, S, vR, vS, col } = await cenario(c);
      const [cardS0] = await lerLinhas(c, S);
      const [pvS0] = await variantesDoSlot(c, vS.slot);
      await salvaPlano(c, B, col, await arvoreDe(c, col), [cardIn(vR, R, [matT1(fx, [["vA", 36]])])]);
      expect((await lerLinhas(c, R))[0]).toMatchObject({ t: 36, g: G36, sp: null, tp: B });
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 36, g: G36, sp: null, tp: B });
      expect((await lerLinhas(c, S))[0]).toEqual(cardS0);
      expect((await variantesDoSlot(c, vS.slot))[0]).toMatchObject({ t: pvS0.t, g: pvS0.g, tp: pvS0.tp });
    });
  });

  it("controle — vaga SEM card: o autor do total muda para quem salvou (B), como sempre (o `_cards` vazio não tira o carimbo de quem tocou numa vaga sem card)", async () => {
    await withTx(async (c) => {
      const { fx, vR, col } = await cenario(c);
      const vSem = await vaga(c, null, { col, slotIndex: 2 });
      await salvaPlano(c, A, col, arvoreComVaga(await arvoreDe(c, col), vSem.slot, fx, 18, G18), []);
      expect((await variantesDoSlot(c, vSem.slot))[0]).toMatchObject({ t: 18, tp: A });
      await salvaPlano(c, B, col, arvoreComVaga(await arvoreDe(c, col), vSem.slot, fx, 27, G27), []);
      expect((await variantesDoSlot(c, vSem.slot))[0]).toMatchObject({ t: 27, g: G27, tp: B });
      // a vaga do card R (74 de A) segue igual ao card no mesmo Salvar
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 74, sp: A, tp: A });
    });
  });

  it("controle — card PULADO (lançado) que a aba velha não tocou também volta a ser o card; o `pulados` do retorno só lista os de `_cards`", async () => {
    await withTx(async (c) => {
      const { fx, R, S, vR, vS, col } = await cenario(c);
      await semJwt(c, () => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [R]));
      const r = await salvaPlano(c, B, col, arvoreVelhaDe(await arvoreDe(c, col), vR.slot, 18, G18), [cardIn(vS, S, [matT1(fx, [["vA", 27]])])]);
      expect(r.pulados).toEqual([]);
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
      // e o card travado DENTRO de `_cards` segue pulado (nada escreve nele) e o plano dele volta a ser o card
      const r2 = await salvaPlano(c, B, col, arvoreVelhaDe(await arvoreDe(c, col), vR.slot, 18, G18), [cardIn(vR, R, [matT1(fx, [["vA", 18]])])]);
      expect(r2.pulados).toEqual([{ modelo_id: R, motivo: "lancado" }]);
      expect((await lerLinhas(c, R))[0]).toMatchObject({ t: 74, sp: A });
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 74, g: G7272, sp: A, tp: A });
    });
  });

  it("controle — vaga cujo card é de OUTRA coleção (o 'card saiu'): NÃO é derivada e segue a regra de sempre (o autor do total = quem salvou); o card dela não é tocado", async () => {
    await withTx(async (c) => {
      const { fx, col } = await cenario(c, { semConfirmarR: true });
      const X = await novoCard(c);
      await bloco(c, X, fx);
      const vX = await vaga(c, X, { col, slotIndex: 3 });
      const outra = (await um<{ id: string }>(c, `SELECT id FROM public.colecoes WHERE tenant_id = $1 AND id <> $2 ORDER BY created_at LIMIT 1`, [T, col])).id;
      await semJwt(c, () => c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [X, outra]));
      await salvaPlano(c, B, col, arvoreComVaga(await arvoreDe(c, col), vX.slot, fx, 36, G36), []);
      expect((await variantesDoSlot(c, vX.slot))[0]).toMatchObject({ t: 36, g: G36, tp: B }); // nao derivada (o card e de outra colecao): o que a aba mandou, com o autor de sempre
      expect(await lerLinhas(c, X)).toEqual([]);
    });
  });

  it("controle — Salvar em ESTADO COERENTE: a derivação dos outros cards não faz DML (as mesmas linhas inseridas/atualizadas/apagadas com e sem a 350000)", async () => {
    await withTx(async (c) => {
      // `plan_rev` não serve de medida aqui (o rev sobe 1x por transação e a txn do teste já escreveu a coleção): conta as linhas escritas no plano por `pg_stat_xact_user_tables`
      const escritas = async () =>
        (
          await c.query(
            `SELECT relname || ':' || n_tup_ins || '/' || n_tup_upd || '/' || n_tup_del AS k FROM pg_stat_xact_user_tables
              WHERE relname IN ('plan_tecido', 'plan_tecido_slots', 'plan_tecido_materiais', 'plan_tecido_variantes') ORDER BY relname`,
          )
        ).rows.map((r) => r.k as string);
      const delta = (a: string[], b: string[]) => b.map((x, i) => { const [ia, ua, da] = a[i].split(":")[1].split("/").map(Number); const [ib, ub, db] = x.split(":")[1].split("/").map(Number); return `${x.split(":")[0]}:${ib - ia}/${ub - ua}/${db - da}`; });
      // 1) sem a 350000: as linhas escritas por um Salvar com a árvore em dia e `_cards` vazio (só o core apaga e reinsere)
      await prepara(c, { sem350: true });
      const m1 = await montaCenario(c);
      const e0 = await escritas();
      await salvaPlano(c, B, m1.col, await arvoreDe(c, m1.col), []);
      const sem = delta(e0, await escritas());
      // 2) com a 350000, no MESMO estado coerente (as derivações dos 2 cards são só leitura)
      await aplicarArquivo(c, MIG);
      const e1 = await escritas();
      await salvaPlano(c, B, m1.col, await arvoreDe(c, m1.col), []);
      const com = delta(e1, await escritas());
      expect(sem.join("|")).toMatch(/plan_tecido_variantes:[1-9]/); // o core reinseriu as variantes (a medida enxerga escrita)
      expect(com).toEqual(sem);
    });
  });

  it("controle — o Salvar VELHO do plano (`salvar_plan_tecido`, sem a chave `_cards`) fica como era: carimba o autor do total de quem salvou também na vaga COM card", async () => {
    await withTx(async (c) => {
      const { vR, col } = await cenario(c);
      await como(c, B);
      const arv = arvoreVelhaDe(await arvoreDe(c, col), vR.slot, 18, G18);
      await um(c, `SELECT public.salvar_plan_tecido($1::uuid, $2::jsonb, null::integer) AS r`, [col, J(arv)]);
      // o Salvar velho NAO deriva depois: o plano fica como a aba mandou (18) e o autor do total mudado = B (o comportamento da 176000, sem a chave `_cards` na foto)
      expect((await variantesDoSlot(c, vR.slot))[0]).toMatchObject({ t: 18, sp: null, tp: B });
    });
  });

  // ───────────────────────────────────────────── a migration ─────────────────────────────────────────────
  it("ida: as 2 funções nascem no DEPOIS registrado (md5), mesma ACL/atributos, 1 assinatura por nome, DEFINER/search_path; e1Viva; a 2ª ida é no-op; a 160000 segue viva (a cadeia 160000 → 176000 → 350000 do md5E1Sucessor)", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem350: true });
      expect(await md5Fn(c, SIG_M)).toBe(ANTES_M);
      expect(await md5Fn(c, SIG_C)).toBe(ANTES_C);
      expect(await e1Viva(c, M350)).toBe(false);
      const antes = { m: await aclDe(c, SIG_M), c: await aclDe(c, SIG_C), am: await atribDe(c, SIG_M), ac: await atribDe(c, SIG_C) };
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_M)).toBe(DEPOIS_M);
      expect(await md5Fn(c, SIG_C)).toBe(DEPOIS_C);
      expect({ m: await aclDe(c, SIG_M), c: await aclDe(c, SIG_C), am: await atribDe(c, SIG_M), ac: await atribDe(c, SIG_C) }).toEqual(antes);
      expect(antes.m).toEqual(ACL_INTERNA); // só service_role (REVOKE de PUBLIC/anon/authenticated da 176000 segue)
      expect(antes.c).toEqual(ACL_INTERNA);
      expect(antes.am.startsWith("truev")).toBe(true); // DEFINER + volatile
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_e1_plano_marcas_aplicar', '_salvar_plan_tecido_cards_core')")).n).toBe(2);
      expect(await e1Viva(c, M350)).toBe(true);
      expect(await e1Viva(c, M160)).toBe(true); // `_salvar_plan_tecido_cards_core` é o sentinela da 160000: o sucessor encadeado a mantém viva
      expect(md5E1Sucessor(SIG_C, E1_MD5["160000"][SIG_C].depois)).toEqual([E1_MD5["160000"][SIG_C].depois, E1_MD5["176000"][SIG_C].depois, DEPOIS_C]);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_M)).toBe(DEPOIS_M);
      expect(await md5Fn(c, SIG_C)).toBe(DEPOIS_C);
    });
  });

  it("travas da ida: só catálogo — NENHUMA trava de tabela nova (nada em public, nada em auth/storage/realtime) e nenhum dado muda", async (ctx) => {
    await withTx(async (c) => {
      await prepara(c, { sem350: true });
      if (await e1Viva(c, M350)) ctx.skip("350000 ainda viva depois do _down?");
      const locks = async () =>
        (
          await c.query(
            `SELECT n.nspname || '.' || c.relname || '|' || l.mode AS k FROM pg_locks l JOIN pg_class c ON c.oid = l.relation JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND l.mode <> 'AccessShareLock' AND c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') ORDER BY 1`,
          )
        ).rows.map((r) => r.k as string);
      const contagens = async () => (await um<{ a: number; b: number; c: number }>(c, "SELECT (SELECT count(*) FROM public.plan_tecido_variantes)::int AS a, (SELECT count(*) FROM public.modelo_grades)::int AS b, (SELECT count(*) FROM public.modelos)::int AS c"));
      const antes = await locks();
      const n0 = await contagens();
      await aplicarArquivo(c, MIG);
      expect((await locks()).filter((k) => !antes.includes(k))).toEqual([]);
      expect(await contagens()).toEqual(n0);
    });
  });

  it("volta: o _down devolve o ANTES das 2 funções (md5 da 176000, mesma ACL/atributos); idempotente; a ida de novo religa; e1Viva acompanha", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await e1Viva(c, M350)).toBe(true);
      const antes = { m: await aclDe(c, SIG_M), c: await aclDe(c, SIG_C), am: await atribDe(c, SIG_M), ac: await atribDe(c, SIG_C) };
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_M)).toBe(ANTES_M);
      expect(await md5Fn(c, SIG_C)).toBe(ANTES_C);
      expect(ANTES_M).toBe(E1_MD5["176000"][SIG_M].depois);
      expect(ANTES_C).toBe(E1_MD5["176000"][SIG_C].depois);
      expect({ m: await aclDe(c, SIG_M), c: await aclDe(c, SIG_C), am: await atribDe(c, SIG_M), ac: await atribDe(c, SIG_C) }).toEqual(antes);
      expect(await e1Viva(c, M350)).toBe(false);
      expect(await e1Viva(c, M160)).toBe(true);
      expect(await e1Viva(c, M176)).toBe(true);
      await aplicarArquivo(c, DOWN); // idempotente
      expect(await md5Fn(c, SIG_C)).toBe(ANTES_C);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_M)).toBe(DEPOIS_M);
      expect(await md5Fn(c, SIG_C)).toBe(DEPOIS_C);
      expect(await e1Viva(c, M350)).toBe(true);
    });
  });

  it("LIFO: o 176000_down RECUSA com a 350000 viva (guarda md5 das 2 funções) e passa depois do 350000_down; voltaE1SePreciso desfaz a 350000 ANTES de tudo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const d176 = M176.down;
      const recusa = await tenta(c, () => aplicarArquivo(c, d176));
      expect(recusa?.code).toBe("P0001");
      expect(recusa?.msg).toMatch(/e1b8_down: .*(_e1_plano_marcas_aplicar|_salvar_plan_tecido_cards_core).* com texto inesperado/);
      await aplicarArquivo(c, DOWN);
      await voltaE1SePreciso(c, "176000"); // o resto da cadeia (330000/340000/180000) sai na ordem LIFO; a 350000 já saiu
      expect(await tenta(c, () => aplicarArquivo(c, d176))).toBeNull();
    });
    await withTx(async (c) => {
      await prepara(c);
      await voltaE1SePreciso(c);
      for (const m of E1_MIGS) expect(await e1Viva(c, m), m.id).toBe(false);
    });
  });

  it("guarda da ida: dependência com texto diferente (cada uma das 2), função com outro texto = P0001 deriva350_dep/deriva350_fn e NADA muda; o _down recusa função com texto de outra frente (deriva350_down)", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem350: true });
      for (const sig of [SIG_DERIVAR, SIG_CORE]) {
        await c.query("SAVEPOINT p350_g");
        await c.query(`ALTER FUNCTION ${sig} SET work_mem = '8MB'`); // muda o pg_get_functiondef = outro md5
        const f = await tenta(c, () => aplicarArquivo(c, MIG));
        expect(f, sig).toMatchObject({ code: "P0001", msg: expect.stringContaining(`deriva350_dep: ${sig} com texto inesperado`) });
        await c.query("ROLLBACK TO SAVEPOINT p350_g");
        await c.query("RELEASE SAVEPOINT p350_g");
      }
      expect(await md5Fn(c, SIG_C)).toBe(ANTES_C);
      for (const sig of [SIG_M, SIG_C]) {
        await c.query("SAVEPOINT p350_g2");
        await c.query(`ALTER FUNCTION ${sig} SET work_mem = '8MB'`);
        expect(await tenta(c, () => aplicarArquivo(c, MIG)), sig).toMatchObject({ code: "P0001", msg: expect.stringContaining(`deriva350_fn: ${sig} com texto inesperado`) });
        expect(await tenta(c, () => aplicarArquivo(c, DOWN)), sig).toMatchObject({ code: "P0001", msg: expect.stringContaining(`deriva350_down: ${sig} com texto inesperado`) });
        await c.query("ROLLBACK TO SAVEPOINT p350_g2");
        await c.query("RELEASE SAVEPOINT p350_g2");
      }
      expect(await md5Fn(c, SIG_M)).toBe(ANTES_M);
    });
  });

  it("registro: E1_MIGS traz a 350000 depois da 340000; E1_MD5['350000'] = o texto aplicado (e o do cabeçalho ACCEPTED-MD5 do arquivo e do _down); arquivos só com o literal acentuado das funções, 1 BEGIN/1 COMMIT; o _down tem o ANTES", async () => {
    await withTx(async (c) => {
      const ids = E1_MIGS.map((m) => m.id);
      expect(ids.indexOf("350000")).toBe(ids.indexOf("340000") + 1);
      expect(M350.sentinela).toBe(SIG_M);
      expect(M340.id < M350.id).toBe(true);
      const mig = lerArq(MIG);
      const down = lerArq(DOWN);
      for (const md of [ANTES_M, ANTES_C, DEPOIS_M, DEPOIS_C]) expect(mig).toContain(md);
      expect(down).toContain(ANTES_M);
      expect(down).toContain(ANTES_C);
      for (const [nome, t] of [["mig", mig], ["down", down]] as const) {
        expect(ASCII.test(t.split(LITERAL_ACENTUADO).join("")), `${nome} nao-ASCII fora do literal do RAISE do core`).toBe(true);
        expect((t.match(/^BEGIN;$/gm) ?? []).length, nome).toBe(1);
        expect((t.match(/^COMMIT;$/gm) ?? []).length, nome).toBe(1);
      }
      // o texto DENTRO dos arquivos = o aplicado: o _down aplicado dá o md5 ANTES e a ida dá o DEPOIS
      await prepara(c);
      expect(await md5Fn(c, SIG_M)).toBe(DEPOIS_M);
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_C)).toBe(ANTES_C);
      expect(md5E1Sucessor(SIG_M, DEPOIS_M)).toEqual([DEPOIS_M]);
    });
  });

  it("gancho E1_DERIVA_TXN (aplicaE1Deriva): a E1 padrão (até a 176000) + a 350000 vivas nesta txn; 2ª chamada no-op; a trava (180000) NÃO é trazida junto", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "340000");
      const viva180 = await e1Viva(c, E1_MIGS.find((m) => m.id === "180000")!);
      await aplicaE1Deriva(c);
      expect(await e1Viva(c, M350)).toBe(true);
      expect(await md5Fn(c, SIG_M)).toBe(DEPOIS_M);
      await aplicaE1Deriva(c);
      expect(await md5Fn(c, SIG_C)).toBe(DEPOIS_C);
      expect(await e1Viva(c, E1_MIGS.find((m) => m.id === "180000")!)).toBe(viva180); // o gancho não traz nem tira a trava
    });
  });
});
