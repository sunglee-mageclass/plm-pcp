// E1 — REVISÃO FINAL (16/dez), I1: a COR DISTRIBUÍDA por loja nunca vira sobra, também pelo caminho do SHEET (achado M2 da D3, adiado e nunca feito), e a guarda do Plan. Tecido
// "a vaga que JÁ tem card não cria outro". Migration 20261231176000_e1_sobra_gravar (REGERADA por gen_b8.py: `_e1_grade_gravar` 10a02665 → 9c07d68e, `_plan_tecido_criar_card_core` 58e929b6 → 2ac12f0c → 4fc98f6c (N1: a trava da coleção antes da vaga; ver e1-criar-card-travas)).
//   · cenário real: a pessoa A abre o Sheet do card; a pessoa B distribui a cor por loja no Plan. Tecido e salva; A digita 74 em 1-2-3-3 (a tela dela não viu a distribuição) e confirma o diálogo da sobra →
//     antes: o servidor gravava 8/16/24/24 + marca e a derivação do plano refazia a distribuição com total 74 (plano/Direcionamento 74 × CAD/ficha 72); agora = P0001 `grade_nao_fecha: v1 total 74 soma 72` (a MESMA
//     recusa do caminho do Plan. Tecido, `_e1_card_gravar_do_plano`) e NADA grava.
//   · `_plan_tecido_criar_card_core` com `slot_id` de vaga que já tem card = P0001 `vaga_ja_tem_card:` (antes sobrescrevia o vínculo e deixava o card antigo órfão); nada criado, vínculo intacto.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a 175000 + a 176000 são aplicadas DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i). O Sheet roda como o PAPEL
// `authenticated` com um usuário COMUM (JWT com uid) — o caminho real do gatilho das marcas.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicaE1 } from "./e1-helpers";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const A = USER_TESTE; // o Sheet
const B = "e1d20000-0000-4000-8000-0000000000b2"; // quem distribui no Plan. Tecido
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 em 1-2-3-3 (soma 72, sobram 2)
const LOJA_1 = "11111111-1111-4111-8111-111111111111";
const LOJA_2 = "22222222-2222-4222-8222-222222222222";
// 72 por loja: metade em cada (Σ por tamanho = G7272), no formato que o Salvar do Plan. Tecido grava
const DIST_72 = {
  [LOJA_1]: { base: 36, grades: { "34|PPP": 4, "36|PP": 8, "38|P": 12, "40|M": 12, "42|G": 0, "44|GG": 0 }, manuais: [] },
  [LOJA_2]: { base: 36, grades: { "34|PPP": 4, "36|PP": 8, "38|P": 12, "40|M": 12, "42|G": 0, "44|GG": 0 }, manuais: [] },
};

const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1i1_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1i1_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1i1_t");
    await c.query("RELEASE SAVEPOINT e1i1_t");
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
/** Usuário COMUM da loja com Planejamento + Desenvolvimento + Plan. Tecido (e os módulos ligados). */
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
async function como(c: PgClient, id: string): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, role: "authenticated" })]);
}
async function novoCard(c: PgClient): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1i1_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', true, $3::jsonb, 'letra') RETURNING id`,
        [T, `ITEST-E1I1 ${Math.random().toString(36).slice(2, 8)}`, J(PROP_1233)],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1i1_card");
    return id;
  });
}
type Fx = { art: string; vt: Record<string, string>; nomeCor: Record<string, string> };
async function fixture(c: PgClient): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const suf = Math.random().toString(36).slice(2, 8); // a txn pode montar 2+ cenarios: nomes unicos
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1I1 t1 ${suf}`]);
    const vt: Record<string, string> = {};
    const nomeCor: Record<string, string> = {};
    for (const n of ["a", "b"]) {
      nomeCor[n] = `ITEST E1I1 cor ${n} ${suf}`;
      const cor = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, nomeCor[n]]);
      vt[`v${n}`] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `v${n}`, cor]);
    }
    return { art, vt, nomeCor };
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
type Vaga = { col: string; slot: string };
/** colecao → plan_tecido → subcolecao → linha → vaga (com o card `m`, ou sem: `m = null`). */
async function vaga(c: PgClient, m: string | null, o: { col?: string; slotIndex?: number } = {}): Promise<Vaga> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1i1_vaga");
    const col = o.col ?? (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1I1 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) ON CONFLICT (colecao_id) DO UPDATE SET colecao_id = excluded.colecao_id RETURNING id`, [T, col])).id;
    const sub = (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 LIMIT 1`, [plan])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
    const lin = (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 LIMIT 1`, [sub])).rows[0]?.id
      ?? (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
    const slot = (
      await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, 'vaga E1I1', $4, $5::jsonb) RETURNING id`, [
        T, lin, o.slotIndex ?? 0, m, J(PROP_1233),
      ])
    ).id;
    if (m) await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
    await c.query("RELEASE SAVEPOINT e1i1_vaga");
    return { col, slot };
  });
}
/** A cópia do plano da vaga: Tecido 1 com a cor `vt` (72 = 8/16/24/24), DISTRIBUÍDA por loja (`dist`) ou não (`{}`). Como o Salvar do Plan. Tecido a deixaria. */
async function planoDaVaga(c: PgClient, fx: Fx, slot: string, vt: string, dist: unknown): Promise<void> {
  await semJwt(c, async () => {
    await c.query("SAVEPOINT e1i1_plano");
    const mid = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, ordem) VALUES ($1, $2, $3, 'tecido', 1, 1, 0) RETURNING id`, [T, slot, fx.art])).id;
    await c.query(
      `INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grades, grade_total, oculta, distribuicao)
       VALUES ($1, $2, $3, 1, 1, $4::jsonb, 72, false, $5::jsonb)`,
      [T, mid, fx.vt[vt], J(G7272), J(dist)],
    );
    await c.query("RELEASE SAVEPOINT e1i1_plano");
  });
}

type Saida = { ok: true } | { ok: false; code: string; msg: string };
/** O Salvar do Sheet (`salvar_card_planejamento`: BOM e/ou CAD na MESMA chamada) como `authenticated`. */
async function salvaCard(c: PgClient, u: string, m: string, o: { bom?: unknown; cad?: unknown }): Promise<Saida> {
  const SQL = `select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
  await c.query("SAVEPOINT e1i1_scp");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
    await c.query(SQL, [m, J(o.bom ?? null), J(o.cad ?? null)]);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT e1i1_scp");
    return { ok: true };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1i1_scp");
    await c.query("RELEASE SAVEPOINT e1i1_scp");
    const er = e as { code?: string; message?: string };
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const tec = (fx: Fx, vars: string[] = ["va"]) => ({ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1, loss_percent: 0, variantes: vars.map((n) => fx.vt[n]) });
const linha = (v: number, t: number, g: Record<string, number>, confirma?: boolean, extra: Record<string, unknown> = {}) => ({
  variante_numero: v, grade_total: t, grades: g, ...(confirma === undefined ? {} : { confirma_sobra: confirma }), ...extra,
});
const cadPayload = (fx: Fx, grades: unknown[], vars: string[] = ["va"]) => ({
  tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
    variantes: vars.map((n, i) => ({ variante_tecido_id: fx.vt[n], ordem: i + 1, multiplicador: 1, quantidade_folhas: 0, metragem_planejada: 0, metragem_enviada: 0 })) }],
  grades, aviamentos: [], etiquetas: [], proporcoes: PROP_1233, observacoes_molde: null, data_previsao_corte: null,
});
type Lin = { v: number; g: Record<string, number>; t: number; id: string; sp: string | null; se: Date | null };
const lerLinhas = async (c: PgClient, m: string): Promise<Lin[]> =>
  (await c.query(`SELECT id, variante_numero AS v, grades AS g, grade_total AS t, sobra_confirmada_por AS sp, sobra_confirmada_em AS se FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [m])).rows;
const nAuditorias = async (c: PgClient, registro: string): Promise<number> =>
  Number((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM public.audit_log WHERE registro_id = $1 AND acao = 'confirmar_sobra'`, [registro])).n);
const planoDaCor = async (c: PgClient, slot: string) =>
  (
    await c.query(
      `SELECT pv.grade_total AS t, pv.grades AS g, pv.distribuicao AS d, pv.sobra_confirmada_em AS se
         FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 1 ORDER BY pv.ordem`,
      [slot],
    )
  ).rows as { t: number; g: Record<string, number>; d: Record<string, unknown>; se: Date | null }[];

describe.skipIf(!RODA)("E1 revisão final I1 — cor distribuída por loja nunca vira sobra no servidor (Sheet) + a vaga que já tem card não cria outro (20261231176000)", () => {
  async function cenario(c: PgClient, dist: unknown) {
    await prepara(c);
    await usuario(c, A, "E1I1 Ana");
    await usuario(c, B, "E1I1 Beto");
    const fx = await fixture(c);
    const m = await novoCard(c);
    await bloco(c, m, fx, ["va"]);
    const v = await vaga(c, m);
    await planoDaVaga(c, fx, v.slot, "va", dist);
    return { fx, m, v };
  }

  it("Sheet: 2 pessoas — B distribuiu a cor por loja; A digita 74 em 1-2-3-3 e confirma a sobra → P0001 grade_nao_fecha, NADA grava (linha, marca, auditoria) e o plano/distribuição ficam como estão", async () => {
    await withTx(async (c) => {
      const { fx, m, v } = await cenario(c, DIST_72);
      const antes = await planoDaCor(c, v.slot);
      const r = await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } });
      expect(r).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await lerLinhas(c, m)).toEqual([]);
      expect(await nAuditorias(c, m)).toBe(0);
      expect(await planoDaCor(c, v.slot)).toEqual(antes); // a distribuição por loja segue somando 72 (nada foi refeito com 74)
      // o Salvar do CAD (Explosão), o 2º chamador do gravador: a mesma recusa, sozinho ou junto do BOM (o BOM grava primeiro)
      const g = [linha(1, 74, G7272, true)];
      expect(await salvaCard(c, A, m, { cad: cadPayload(fx, g) })).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await salvaCard(c, A, m, { bom: { tecidos: [tec(fx)], aviamentos: [], grades: g }, cad: cadPayload(fx, g) })).toMatchObject({ ok: false, code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await lerLinhas(c, m)).toEqual([]);
      expect(await nAuditorias(c, m)).toBe(0);
    });
  });

  it("Sheet: o mesmo na cor SEM distribuição grava a marca normalmente (controle); a cor distribuída aceita o total que FECHA (72 = Σ, sem marca) e o 74 sem confirmar segue sendo sobra_nao_confirmada", async () => {
    await withTx(async (c) => {
      // controle: distribuição vazia = cor comum → a confirmação vale (o comportamento da D2 não mudou)
      const livre = await cenario(c, {});
      const ok = await salvaCard(c, A, livre.m, { bom: { tecidos: [tec(livre.fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } });
      expect(ok).toEqual({ ok: true });
      expect(await lerLinhas(c, livre.m)).toMatchObject([{ v: 1, t: 74, g: G7272, sp: A }]);
      expect(await nAuditorias(c, livre.m)).toBe(1);
      // cor distribuída (outra vaga/card na mesma txn): 72 = Σ passa sem marca
      const dist = await cenario(c, DIST_72);
      const r72 = await salvaCard(c, A, dist.m, { bom: { tecidos: [tec(dist.fx)], aviamentos: [], grades: [linha(1, 72, G7272)] } });
      expect(r72).toEqual({ ok: true });
      expect(await lerLinhas(c, dist.m)).toMatchObject([{ v: 1, t: 72, g: G7272, sp: null, se: null }]);
      // 74 sem confirmar: a rede de sempre (o diálogo da sobra); a recusa da distribuição só vem quando a marca ia nascer
      const sem = await salvaCard(c, A, dist.m, { bom: { tecidos: [tec(dist.fx)], aviamentos: [], grades: [linha(1, 74, G7272)] } });
      expect(sem).toMatchObject({ ok: false, code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
    });
  });

  it("gravador direto: modo PC (sem tamanhos) com confirma_sobra e a cópia de uma marca (copia_de) também são recusados na cor distribuída; sem a distribuição passam (marca nova / marca copiada)", async () => {
    await withTx(async (c) => {
      const livre = await cenario(c, {});
      // uma origem com a sobra confirmada (74) para a cópia
      expect(await salvaCard(c, A, livre.m, { bom: { tecidos: [tec(livre.fx)], aviamentos: [], grades: [linha(1, 74, G7272, true)] } })).toEqual({ ok: true });
      const origem = (await lerLinhas(c, livre.m))[0];
      const dist = await cenario(c, DIST_72);
      await como(c, A);
      const pc = (conf?: boolean) => J([{ variante_numero: 1, grade_total: 74, ...(conf === undefined ? {} : { confirma_sobra: conf }) }]);
      const copia = J([{ variante_numero: 1, grade_total: 74, grades: G7272, copia_de: { tabela: "modelo_grades", id: origem.id } }]);
      const grava = (m: string, linhas: string | null) => () => c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null::jsonb, 'recusa')`, [m, linhas]);
      // cor distribuída: PC confirmado e cópia = grade_nao_fecha (PC: a soma dos tamanhos da conta nova = 72)
      expect(await tenta(c, grava(dist.m, pc(true)))).toMatchObject({ code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await tenta(c, grava(dist.m, copia))).toMatchObject({ code: "P0001", msg: "grade_nao_fecha: v1 total 74 soma 72" });
      expect(await lerLinhas(c, dist.m)).toEqual([]);
      // sem a distribuição (outro card, mesma origem de cópia): PC confirmado = marca nova; cópia = marca ORIGINAL
      const livre2 = await cenario(c, {});
      await como(c, A);
      expect(await tenta(c, grava(livre2.m, pc(true)))).toBeNull();
      expect(await lerLinhas(c, livre2.m)).toMatchObject([{ v: 1, t: 74, g: G7272, sp: A }]);
      const livre3 = await cenario(c, {});
      await como(c, B);
      expect(await tenta(c, grava(livre3.m, copia))).toBeNull();
      const [l3] = await lerLinhas(c, livre3.m);
      expect(l3).toMatchObject({ v: 1, t: 74, g: G7272, sp: A }); // a marca original (de A), não a de B
      expect(l3.se).toEqual(origem.se);
    });
  });

  it("Plan. Tecido: criar card de vaga que JÁ tem card → P0001 vaga_ja_tem_card, nada criado e o vínculo da vaga intacto; criar 2× seguidas da MESMA vaga sem card: a 2ª recusa e o 1º card fica", async () => {
    await withTx(async (c) => {
      const { m, v } = await cenario(c, DIST_72);
      await como(c, B);
      const nomes = async () => Number((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST-E1I1 criado'`, [T])).n);
      const vinculo = async (slot: string) => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.plan_tecido_slots WHERE id = $1`, [slot])).m;
      const criar = (slot: string) => () => c.query(`SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m`, [T, v.col, J({ slot_id: slot, nome: "ITEST-E1I1 criado", materiais: [] })]);
      // vaga COM card (a de `cenario`)
      const e1 = await tenta(c, criar(v.slot));
      expect(e1).toMatchObject({ code: "P0001", msg: "vaga_ja_tem_card: a vaga ja tem um card" });
      expect(e1!.msg).toMatch(/^[\x00-\x7F]*$/); // ASCII: o PostgREST devolve P0001 como 400, mas a regra da casa vale para toda mensagem nova
      expect(await nomes()).toBe(0);
      expect(await vinculo(v.slot)).toBe(m);
      // vaga SEM card: a 1ª cria e liga; a 2ª (a outra aba / o clique duplo) recusa e o vínculo continua no 1º
      const v2 = await vaga(c, null, { col: v.col, slotIndex: 1 });
      expect(await tenta(c, criar(v2.slot))).toBeNull();
      const primeiro = await vinculo(v2.slot);
      expect(primeiro).not.toBeNull();
      expect(await nomes()).toBe(1);
      expect(await tenta(c, criar(v2.slot))).toMatchObject({ code: "P0001", msg: "vaga_ja_tem_card: a vaga ja tem um card" });
      expect(await vinculo(v2.slot)).toBe(primeiro);
      expect(await nomes()).toBe(1);
    });
  });
});
