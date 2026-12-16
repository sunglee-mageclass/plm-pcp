// E1 — grade única do card, T3 (BANCO): migration 20261231150000_e1_derivar_plano (+ inverso em supabase/rollback/) = 1 função NOVA + 1 redefinição, só catálogo:
//   NOVA   public._e1_dist_refazer(jsonb,integer,jsonb,text[],text) — P1 = A (desenho 9): redistribuição por loja de UMA cor do Tecido 1 (IMMUTABLE INVOKER; EXECUTE só service_role);
//   REDEF. public._e1_plano_derivar(uuid) — o STUB da T2 vira a DERIVAÇÃO da cópia do plano (plan_tecido_materiais/_variantes + plan_tecido_slots.proporcoes) a partir do card
//          (desenho 5.4; R5/R5b/R5c/R6): só card interno, só escreve na cópia do plano (nenhuma tabela do card), só reescreve a vaga se o desejado DIFERE do gravado, 1 bump do
//          Plan. Tecido por plano e só se algo mudou. Quem a chama (a `_e1_grade_gravar` e os 3 cores de BOM) já existe desde a T2.
//          Correção 1/5 (rulings 23, 24, 27): trava `colecoes FOR UPDATE` + releitura antes de escrever (2 conexões reais, no fim do arquivo), a entretela fica FORA da derivação,
//          a cor só planejada nunca entra no atendimento do forro.
//          Correção 2/5 (ruling 29 + menores): o replicar do Plan. Tecido (140000) trava a `colecoes` de destino SEMPRE antes de tocar `plan_tecido` — 3 testes de 2 conexões reais no fim
//          do arquivo (replicar com revBase nulo × Salvar do Plan. Tecido/derivação, nos 2 sentidos); vagas de planos diferentes travam na ordem fixa colecao_id, slot_index, id.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida é aplicada DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i) quando o arquivo existe e
// a cópia ainda não a tem. As `_e1_*` têm EXECUTE só para service_role: o teste as chama como postgres; o ponta a ponta roda a RPC pública como o papel `authenticated`.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { CASOS_DIST_REFAZER, GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const M150 = E1_MIGS[2];
const MIG = M150.mig;
const DOWN = M150.down;

const SIG_DER = "public._e1_plano_derivar(uuid)";
const SIG_REF = "public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)";
const SIG_REPLICAR = "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)";
const ACL = ["postgres=X/postgres", "service_role=X/postgres"];
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };

// LIFO (delta da sobra): com o ensaio `E1_TXN=1` (ou a cópia com as migrations seguintes) vivas, o que vem DEPOIS da 150000 sai antes de aplicá-la — estes casos pinam o texto da 150000.
const viva = async (c: PgClient) => {
  await voltaE1SePreciso(c, "150000");
  await aplicaE1(c, "150000");
};
// [D2, correção 1, I3 da revisão] os casos de COMPORTAMENTO rodam com a cadeia VIVA ATÉ O TOPO (176000: a conta nova da sobra, a gravação com confirmação, as marcas): é o texto que vai para produção. SÓ os pinos
// de texto/guarda DESTA migration usam `viva` (LIFO ao nível dela, acima) — direto ou por `prepara(c, true)`. A trava (180000) sai: os casos semeiam grade incoerente DE PROPÓSITO.
const vivaTopo = async (c: PgClient) => {
  await voltaE1SePreciso(c, "176000");
  await aplicaE1(c, "176000");
};
const reg = () => E1_MD5["150000"] ?? {};
const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

/** Prepara a txn: a cadeia viva até o topo (`nivel` = LIFO ao nível da 150000, só para os pinos) e a grade de tamanhos da loja FIXA (a conta única lê tenant_config.tamanhos_grade). */
async function prepara(c: PgClient, nivel = false): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await (nivel ? viva(c) : vivaTopo(c));
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
}

type CardOpts = { origem?: string; oc?: boolean; prop?: unknown; tipo?: string; enviadoCad?: boolean };
/** Cria o card num SAVEPOINT…RELEASE (o `rev` das filhas é contado FORA do savepoint — limite (iii) da T5 do CLAUDE.md). */
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b3_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo, enviado_cad)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id`,
        [T, `ITEST-E1B3 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", o.oc ?? false, J(o.prop ?? PROP_1111), o.tipo ?? "letra", o.enviadoCad ?? false],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1b3_card");
    return id;
  });
}

// ───────────────────────────────────────────── fixture de BOM (Tecido 1 + forro + entretela) ─────────────────────────────────────────────
type Fx = { art: string; art2: string; artF: string; artF2: string; artE: string; cor: Record<string, string>; vt: Record<string, string>; nome: Record<string, string> };
type Papel = "t1" | "t1b" | "forro" | "forro2" | "ent";
/** artigos + cores + variantes de tecido (cada variante com a cor dada e o artigo do papel); como postgres, sem JWT. */
async function fixture(c: PgClient, cores: string[], variantes: [string, string, Papel?][]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = async (n: string) => id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1B3 ${n}`]);
    const a = { t1: await art("t1"), t1b: await art("t1b"), forro: await art("forro"), forro2: await art("forro2"), ent: await art("ent") };
    const cor: Record<string, string> = {};
    for (const n of cores) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B3 cor ${n}`]);
    const vt: Record<string, string> = {};
    const nome: Record<string, string> = {};
    for (const [n, corN, papel] of variantes) {
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, a[papel ?? "t1"], n, cor[corN]]);
      nome[vt[n]] = n;
    }
    return { art: a.t1, art2: a.t1b, artF: a.forro, artF2: a.forro2, artE: a.ent, cor, vt, nome };
  });
}
/** Bloco do BOM com as variantes nas `ordem`s dadas (pode ter "buraco"): [variante, ordem, lista de complementa]. */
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
/** colecao → plan_tecido → subcolecao → linha → vaga COM o card (modelo_id). `slotIndex` ordena as vagas. */
async function vaga(c: PgClient, m: string, o: { col?: string; slotIndex?: number; prop?: unknown } = {}): Promise<Vaga> {
  return semJwt(c, async () => {
    // a cadeia INTEIRA (colecao, plano, vaga) nasce num SAVEPOINT…RELEASE: o rev da colecao so conta o que e escrito fora do nivel de topo da txn do teste (limite (iii) da T5 do
    // CLAUDE.md) - o INSERT em plan_tecido ja bumpa a colecao, e se isso fosse no topo o bump da derivacao seria pulado (xmin = xid de topo)
    await c.query("SAVEPOINT e1b3_vaga");
    const col = o.col ?? (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B3 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) ON CONFLICT (colecao_id) DO UPDATE SET colecao_id = excluded.colecao_id RETURNING id`, [T, col])).id;
    const sub = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
    const lin = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
    const slot = (
      await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, 'vaga E1B3', $4, $5::jsonb) RETURNING id`, [
        T, lin, o.slotIndex ?? 0, m, J(o.prop ?? null),
      ])
    ).id;
    await c.query("RELEASE SAVEPOINT e1b3_vaga");
    return { col, plan, slot };
  });
}
/** Material do plano (a cópia) com as cores: [variante|null (planejada), pc, extras]. */
type VarPlano = { vt: string | null; cor?: string; t?: number; g?: Record<string, number>; ordem?: number; oculta?: boolean; atende?: string[] | null; dist?: unknown };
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
type Lido = { tipo: string; numero: number; artigo: string | null; ordem: number; consumo: number; loss: number; vars: { n: string; ordem: number; t: number; g: Record<string, number>; atende: string[] | null; oculta: boolean; dist: Record<string, unknown>; mult: number }[] };
/** A cópia do plano da vaga (materiais por `ordem`; cores por `ordem`); a cor é o nome da fixture (planejada = `plan:<cor_id>`); `atende` em nomes. */
async function plano(c: PgClient, fx: Fx, slot: string): Promise<Lido[]> {
  const corNome = Object.fromEntries(Object.entries(fx.cor).map(([n, id]) => [id, n]));
  const r = await c.query(
    `SELECT pm.tipo, pm.numero, pm.artigo_id AS artigo, pm.ordem, pm.consumo::float AS consumo, pm.loss_percent::float AS loss,
            coalesce((SELECT jsonb_agg(jsonb_build_object('vt', pv.variante_tecido_id, 'cor', pv.cor_id, 'ordem', pv.ordem, 't', pv.grade_total, 'g', pv.grades, 'atende', pv.atende, 'oculta', pv.oculta,
                                                          'dist', pv.distribuicao, 'mult', pv.multiplicador) ORDER BY pv.ordem)
                        FROM public.plan_tecido_variantes pv WHERE pv.material_id = pm.id), '[]'::jsonb) AS vars
       FROM public.plan_tecido_materiais pm WHERE pm.slot_id = $1 ORDER BY pm.ordem, pm.tipo, pm.numero`,
    [slot],
  );
  return r.rows.map((m) => ({
    tipo: m.tipo,
    numero: m.numero,
    artigo: m.artigo === fx.art ? "t1" : m.artigo === fx.art2 ? "t1b" : m.artigo === fx.artF ? "forro" : m.artigo === fx.artF2 ? "forro2" : m.artigo === fx.artE ? "ent" : m.artigo,
    ordem: m.ordem,
    consumo: m.consumo,
    loss: m.loss,
    vars: (m.vars as { vt: string | null; cor: string | null; ordem: number; t: number; g: Record<string, number>; atende: string[] | null; oculta: boolean; dist: Record<string, unknown>; mult: string | number }[]).map((v) => ({
      n: v.vt ? fx.nome[v.vt] : `plan:${v.cor ? corNome[v.cor] ?? v.cor : ""}`,
      ordem: v.ordem,
      t: v.t,
      g: v.g,
      atende: v.atende ? v.atende.map((id) => fx.nome[id] ?? id) : null,
      oculta: v.oculta,
      dist: v.dist,
      mult: Number(v.mult),
    })),
  }));
}
/** Resumo curto de uma cópia: "tipo-numero": [[cor, pc], …]. */
const pcs = (p: Lido[]) => Object.fromEntries(p.map((m) => [`${m.tipo}${m.numero}`, m.vars.map((v) => [v.n, v.t])]));

/** Semente DIRETA em modelo_grades (como postgres, sem JWT). */
async function semeia(c: PgClient, m: string, linhas: { v: number; g: Record<string, number>; t: number | null }[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, $4)`, [m, l.v, J(l.g), l.t]);
  });
}
type Aviso = { tipo: string; modelo_id: string; nome: string; variante_tecido_id: string; cor: string };
const deriva = async (c: PgClient, m: string): Promise<Aviso[]> => (await um<{ r: Aviso[] }>(c, `SELECT public._e1_plano_derivar($1::uuid) AS r`, [m])).r;
type Gravou = { refeitas: unknown[]; avisos: Aviso[] };
async function grava(c: PgClient, m: string, linhas: unknown, prop: unknown = null, inc = "recusa"): Promise<Gravou> {
  return (await um<{ r: Gravou }>(c, `SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, $3::jsonb, $4::text) AS r`, [m, J(linhas), J(prop), inc])).r;
}
const linhaCard = (v: number, g: Record<string, number>) => ({ variante_numero: v, grades: g });
const gradeCard = async (c: PgClient, m: string) =>
  Object.fromEntries((await c.query(`SELECT variante_numero AS v, grade_total AS t FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m])).rows.map((r) => [r.v, r.t]));
/** ctid de TODA a cópia do plano da vaga (materiais + cores) + o do slot: prova "nenhuma DML". */
const fotoPlano = async (c: PgClient, slot: string): Promise<string[]> =>
  (
    await c.query(
      `SELECT 'pm:' || pm.ctid::text AS x FROM public.plan_tecido_materiais pm WHERE pm.slot_id = $1
       UNION ALL SELECT 'pv:' || pv.ctid::text FROM public.plan_tecido_materiais pm JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id WHERE pm.slot_id = $1
       UNION ALL SELECT 'sl:' || ctid::text FROM public.plan_tecido_slots WHERE id = $1
       ORDER BY 1`,
      [slot],
    )
  ).rows.map((r) => r.x);
/** ctid de TODO o BOM do card: prova "a derivação não escreve em modelo_tecidos/modelo_tecido_variantes". */
const fotoBom = async (c: PgClient, m: string): Promise<string[]> =>
  (
    await c.query(
      `SELECT 'mt:' || mt.ctid::text AS x FROM public.modelo_tecidos mt WHERE mt.modelo_id = $1
       UNION ALL SELECT 'mtv:' || mtv.ctid::text FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1
       ORDER BY 1`,
      [m],
    )
  ).rows.map((r) => r.x);
const revsDe = async (c: PgClient, col: string) => (await um<{ plan_rev: number; otb_rev: number }>(c, `SELECT plan_rev, otb_rev FROM public.colecoes WHERE id = $1`, [col]));
/** Versão física da linha do plano (xmin; cada Salvar do teste roda no PRÓPRIO savepoint, então um UPDATE novo troca o xmin; `updated_at` não serve: now() é o da txn inteira). */
const updatedAt = async (c: PgClient, plan: string) => (await um<{ u: string }>(c, `SELECT xmin::text AS u FROM public.plan_tecido WHERE id = $1`, [plan])).u;

type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1b3_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1b3_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1b3_t");
    await c.query("RELEASE SAVEPOINT e1b3_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const G = (n: number, m = n) => ({ "34|PPP": n, "36|PP": m });

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe.skipIf(!RODA)("E1 T3 — a cópia do plano derivada do card (_e1_plano_derivar) e a redistribuição por loja (_e1_dist_refazer)", () => {
  // ───────────────────────────────────────────── o exemplo do desenho (5.4) ─────────────────────────────────────────────
  it("exemplo do desenho 5.4: AZUL 40 + VERDE 60, forro BRANCO atende os dois = 100; Planejamento muda AZUL p/ 50 → card 50, plano 50, forro 110", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "branco"], [["vA", "azul"], ["vV", "verde"], ["fB", "branco", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]], fx.art, 1.5, 3);
      await bloco(c, m, fx, "forro", 1, [["fB", 1, ["vA", "vV"]]], fx.artF, 0.8);
      const v = await vaga(c, m);
      // 1ª gravação do Planejamento: AZUL 40 (20+20) e VERDE 60 (30+30) → a cópia do plano nasce do card (a vaga não tinha NADA)
      const r1 = await grava(c, m, [linhaCard(1, G(20)), linhaCard(2, G(30))]);
      expect(r1.avisos).toEqual([]);
      expect(await gradeCard(c, m)).toEqual({ 1: 40, 2: 60 });
      let p = await plano(c, fx, v.slot);
      expect(pcs(p)).toEqual({ tecido1: [["vA", 40], ["vV", 60]], forro1: [["fB", 100]] });
      expect(p.map((x) => [x.tipo, x.numero, x.artigo, x.ordem, x.consumo, x.loss])).toEqual([["tecido", 1, "t1", 0, 1.5, 3], ["forro", 1, "forro", 1, 0.8, 0]]);
      expect(p[0].vars.map((x) => [x.ordem, x.g, x.oculta, x.atende])).toEqual([[1, G(20), false, null], [2, G(30), false, null]]);
      // forro BRANCO atende AZUL e VERDE (cor base diferente = lista à mão) → `atende` = a lista; tamanhos = Σ das atendidas
      expect(p[1].vars[0]).toMatchObject({ n: "fB", ordem: 1, t: 100, g: G(50), atende: ["vA", "vV"], oculta: false, dist: {} });
      // o Planejamento muda AZUL para 50: card 50 (= a soma dos tamanhos), plano 50, forro BRANCO 110 (= 50 + 60)
      const r2 = await grava(c, m, [linhaCard(1, G(25)), linhaCard(2, G(30))]);
      expect(r2.avisos).toEqual([]);
      expect(await gradeCard(c, m)).toEqual({ 1: 50, 2: 60 });
      p = await plano(c, fx, v.slot);
      expect(pcs(p)).toEqual({ tecido1: [["vA", 50], ["vV", 60]], forro1: [["fB", 110]] });
      expect(p[1].vars[0]).toMatchObject({ t: 110, g: G(55) });
    });
  });

  it("T1/T2 trocados no plano (BLUSA MARIENE) → plano renumerado pelo BOM (a unique de (vaga, tipo, número) não atrapalha; as cores levam o que é delas)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "lilas"], [["x1", "azul"], ["x2", "verde"], ["y1", "rosa", "t1b"], ["y2", "lilas", "t1b"]]);
      const m = await novoCard(c);
      // BOM: Tecido 1 = artigo Y (y1, y2) e Tecido 2 = artigo X (x1, x2) — o plano tem o CONTRÁRIO
      await bloco(c, m, fx, "tecido", 1, [["y1", 1, null], ["y2", 2, null]], fx.art2, 2);
      await bloco(c, m, fx, "tecido", 2, [["x1", 1, null], ["x2", 2, null]], fx.art, 0.5);
      await semeia(c, m, [{ v: 1, g: G(5), t: 10 }, { v: 2, g: G(7), t: 14 }]);
      const v = await vaga(c, m);
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "x1", t: 99, g: G(99) }, { vt: "x2", t: 1 }], { artigo: fx.art, consumo: 9, ordem: 0 });
      await matPlano(c, fx, v.slot, "tecido", 2, [{ vt: "y1", t: 5 }, { vt: "y2", t: 6 }], { artigo: fx.art2, consumo: 8, ordem: 1 });
      expect(await deriva(c, m)).toEqual([]);
      const p = await plano(c, fx, v.slot);
      expect(p.map((x) => [x.tipo, x.numero, x.artigo, x.ordem, x.consumo])).toEqual([["tecido", 1, "t1b", 0, 2], ["tecido", 2, "t1", 1, 0.5]]);
      // Tecido 1 = o artigo Y com a grade do CARD (por `ordem`); Tecido 2 = o artigo X: pç = o que o plano tinha (sem ligação → mantido)
      expect(p[0].vars.map((x) => [x.n, x.ordem, x.t, x.g])).toEqual([["y1", 1, 10, G(5)], ["y2", 2, 14, G(7)]]);
      expect(p[1].vars.map((x) => [x.n, x.ordem, x.t])).toEqual([["x1", 1, 99], ["x2", 2, 1]]);
      // idempotente: a 2ª derivação não escreve (ctid da cópia igual)
      const f0 = await fotoPlano(c, v.slot);
      expect(await deriva(c, m)).toEqual([]);
      expect(await fotoPlano(c, v.slot)).toEqual(f0);
    });
  });

  it("só-no-plano mantido: oculta, cor planejada sem variante, cor 0 pç do mesmo artigo ficam DEPOIS das do card (ordem 3..); cor com pç > 0 que o card não tem cai", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa", "cinza", "preto", "lilas"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"], ["vC", "cinza"], ["vP", "preto"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: G(10), t: 20 }, { v: 2, g: G(20), t: 40 }]);
      const v = await vaga(c, m);
      await matPlano(c, fx, v.slot, "tecido", 1, [
        { vt: "vA", t: 5 }, // do card: o card manda
        { vt: "vR", oculta: true, t: 0 }, // só do plano: oculta → fica
        { vt: null, cor: "lilas", t: 7, g: { "34|PPP": 7 } }, // só do plano: planejada (sem variante real) → fica
        { vt: "vC", t: 0 }, // só do plano: 0 pç ("não usada") → fica
        { vt: "vP", t: 30, g: { "34|PPP": 30 } }, // só do plano: pç > 0, não oculta, o card não tem → cai
      ]);
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(p).toHaveLength(1);
      expect(p[0].vars.map((x) => [x.n, x.ordem, x.t, x.oculta])).toEqual([
        ["vA", 1, 20, false], ["vV", 2, 40, false], // as do card, na ordem do card
        ["vR", 3, 0, true], ["plan:lilas", 4, 7, false], ["vC", 5, 0, false], // as só-do-plano, na ordem em que estavam
      ]);
      // reverso (mão dupla): o Planejamento devolve ao card a cor que o plano tinha como oculta/"não usada" → o plano a mostra com o pç do card e a marca de oculta SAI
      await semJwt(c, async () => {
        const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [m])).id;
        await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 3, 1)`, [mt, fx.vt.vR]);
      });
      await semeia(c, m, [{ v: 3, g: G(2), t: 4 }]);
      await deriva(c, m);
      expect((await plano(c, fx, v.slot))[0].vars.map((x) => [x.n, x.ordem, x.t, x.oculta])).toEqual([
        ["vA", 1, 20, false], ["vV", 2, 40, false], ["vR", 3, 4, false], ["plan:lilas", 4, 7, false], ["vC", 5, 0, false],
      ]);
    });
  });

  it("cor de artigo que saiu do bloco cai: a só-do-plano (0 pç) de outro artigo some; a do mesmo artigo (e a planejada) fica; a do card continua", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["vX", "rosa", "t1b"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: G(5), t: 10 }]);
      const v = await vaga(c, m);
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 3 }, { vt: "vV", t: 0 }, { vt: "vX", t: 0 }, { vt: null, cor: "rosa", t: 0 }]);
      await deriva(c, m);
      expect((await plano(c, fx, v.slot))[0].vars.map((x) => [x.n, x.ordem, x.t])).toEqual([["vA", 1, 10], ["vV", 2, 0], ["plan:rosa", 3, 0]]); // vX (artigo t1b) saiu do bloco
      // o card agora TEM um substituto (variante de outro artigo no mesmo bloco): a cor do artigo substituto passa a ser "do bloco" e a só-do-plano dele fica
      await semJwt(c, async () => {
        const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [m])).id;
        await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 2, 1)`, [mt, fx.vt.vX]);
      });
      await deriva(c, m);
      // (a planejada "rosa" foi ADOTADA pela cor real vX: mesma cor, única dos dois lados; sobra a vV do mesmo artigo, 0 pç)
      expect((await plano(c, fx, v.slot))[0].vars.map((x) => [x.n, x.t])).toEqual([["vA", 10], ["vX", 0], ["vV", 0]]);
    });
  });

  it("forro sem ligação no card → pç do plano mantido; derivação não faz DML em modelo_tecido_variantes/modelo_tecidos (card com custo fechado deriva sem 42501)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "branco", "lilas"], [["vA", "azul"], ["vV", "verde"], ["fB", "branco", "forro"], ["fL", "lilas", "forro"], ["fA", "azul", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      // forro: fB (cor sem par e SEM lista) · fL (cor sem par, lista vazia no BOM) · fA (cor base = azul, sem lista → o automático a liga ao azul)
      await bloco(c, m, fx, "forro", 1, [["fB", 1, null], ["fL", 2, null], ["fA", 3, null]], fx.artF, 1);
      await semeia(c, m, [{ v: 1, g: G(10), t: 20 }, { v: 2, g: G(20), t: 40 }]);
      const v = await vaga(c, m);
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 1 }, { vt: "vV", t: 1 }]);
      await matPlano(c, fx, v.slot, "forro", 1, [{ vt: "fB", t: 7, g: { "34|PPP": 7 } }, { vt: "fL", t: 9 }, { vt: "fA", t: 3 }], { artigo: fx.artF, ordem: 1 });
      // o card tem custo FECHADO e quem salva é um usuário (JWT): se a derivação escrevesse no BOM, o trg_aab_custo_fechado daria 42501
      await semJwt(c, () => c.query(`UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'ITEST' WHERE id = $1`, [m]));
      const bom0 = await fotoBom(c, m);
      await comoUsuario(c, USER_TESTE);
      const e = await tenta(c, () => deriva(c, m));
      expect(e).toBeNull();
      expect(await fotoBom(c, m)).toEqual(bom0);
      expect((await plano(c, fx, v.slot)).find((x) => x.tipo === "forro")!.vars.map((x) => [x.n, x.t])).toEqual([
        ["fB", 7], // sem ligação (nem à mão nem por cor base): o pç que o plano tinha FICA
        ["fL", 9],
        ["fA", 20], // cor base = azul: o automático a liga ao azul → 20
      ]);
      // o BOM segue SEM ligação gravada (a gravação da ligação é do `_e1_card_ligar_forros`, chamado só por quem decidiu "não travado")
      const compl = (await c.query(`SELECT count(*)::int AS n FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mtv.complementa_variante_ids IS NOT NULL`, [m])).rows[0].n;
      expect(compl).toBe(0);
    });
  });

  it("complementa ≠ automático → plano.atende = lista (espelho atendeDoBom); = automático ou mesma cor base sem ambiguidade → NULL; id que não é do T1 é ignorado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "branco"], [["vA1", "azul"], ["vA2", "azul", "t1b"], ["vV", "verde"], ["fA", "azul", "forro"], ["fV", "verde", "forro"], ["fB", "branco", "forro"], ["gA", "azul", "forro2"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA1", 1, null], ["vA2", 2, null], ["vV", 3, null]]);
      // fA: lista = [vA1, vA2] = o automático (as 2 de cor azul) → NULL · fV: lista [vA1] (cor base diferente) → lista · fB: [vV, vA2] (≠ automático) → lista, na ordem do card
      await bloco(c, m, fx, "forro", 1, [["fA", 1, ["vA1", "vA2"]], ["fV", 2, ["vA1"]], ["fB", 3, ["vV", "vA2"]]], fx.artF);
      // gA (2º forro, cor azul) com a lista PARCIAL [vA1]: mesma cor base, sem outra azul no bloco → NULL (o automático a faria atender as 2 azuis)
      await bloco(c, m, fx, "forro", 2, [["gA", 1, ["vA1"]]], fx.artF2);
      await semeia(c, m, [{ v: 1, g: G(10), t: 20 }, { v: 2, g: G(5), t: 10 }, { v: 3, g: G(1), t: 2 }]);
      const v = await vaga(c, m);
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      const f1 = p.find((x) => x.tipo === "forro" && x.numero === 1)!;
      const f2 = p.find((x) => x.tipo === "forro" && x.numero === 2)!;
      expect(f1.vars.map((x) => [x.n, x.atende])).toEqual([["fA", null], ["fV", ["vA1"]], ["fB", ["vV", "vA2"]]]);
      expect(f2.vars.map((x) => [x.n, x.atende])).toEqual([["gA", null]]);
      // pç = Σ das atendidas, lendo o `atende` do plano com a regra da tela (lista à mão primeiro; o automático leva as azuis que sobraram): fV leva vA1 (20); fB leva vV + vA2 (12);
      // fA (automático) leva as azuis ainda livres = nenhuma (vA1 e vA2 já foram pedidas à mão) → sem atender ninguém: mantém o pç do plano (0)
      expect(f1.vars.map((x) => [x.n, x.t])).toEqual([["fA", 0], ["fV", 20], ["fB", 12]]);
    });
  });

  it("forro que só atendia a cor que saiu do card (0 pç, 'não usada' no plano) passa a 0; consumo = CAD > 0 senão BOM; perda = a do card; a entretela do plano NÃO é apagada (ruling 24)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "branco"], [["vA", "azul"], ["vV", "verde"], ["fA", "azul", "forro"], ["eV", "verde", "ent"], ["fB", "branco", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vV", 1, null]], fx.art, 1.2, 4);
      await bloco(c, m, fx, "forro", 1, [["fA", 1, null], ["fB", 2, null]], fx.artF, 0.6, 0);
      await bloco(c, m, fx, "entretela", 1, [["eV", 1, null]], fx.artE, 0.3, 2);
      await semeia(c, m, [{ v: 1, g: G(10), t: 20 }]);
      // CAD com consumo 1,35 no Tecido 1 (vence o BOM, 1,2) e 0 no forro (o BOM vale)
      await semJwt(c, async () => {
        const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, m])).id;
        await c.query(`INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad) VALUES ($1, $2, 1, 'tecido', 1.35), ($1, $3, 1, 'forro', 0)`, [cad, fx.art, fx.artF]);
      });
      const v = await vaga(c, m);
      // o plano tem o AZUL "não usado" (0 pç, real, mesmo artigo) no T1, o forro fA tinha 40 (atendia o azul) e uma ENTRETELA com dados que o card não tem igual
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vV", t: 20 }, { vt: "vA", t: 0 }], { consumo: 1 });
      await matPlano(c, fx, v.slot, "forro", 1, [{ vt: "fA", t: 40 }, { vt: "fB", t: 9 }], { artigo: fx.artF, ordem: 1 });
      await matPlano(c, fx, v.slot, "entretela", 1, [{ vt: "eV", t: 5 }], { artigo: fx.artE, consumo: 9, ordem: 2 });
      const idEnt = async () => (await c.query(`SELECT id FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'entretela'`, [v.slot])).rows.map((r) => r.id);
      const ent0 = await idEnt();
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(p.map((x) => [x.tipo, x.numero, x.artigo, x.consumo, x.loss])).toEqual([["tecido", 1, "t1", 1.35, 4], ["forro", 1, "forro", 0.6, 0], ["entretela", 1, "ent", 9, 0]]);
      expect(pcs(p)).toEqual({
        tecido1: [["vV", 20], ["vA", 0]], // a "não usada" fica depois da do card
        forro1: [["fA", 0], ["fB", 9]], // fA atende (por cor base) o azul "não usado" → Σ = 0; fB sem par → o pç do plano
        entretela1: [["eV", 5]], // a entretela do plano fica EXATAMENTE como estava (a derivação não a conhece nem a apaga)
      });
      expect(await idEnt()).toEqual(ent0); // a mesma linha (não foi apagada e recriada)
    });
  });

  it("entretela (ruling 24): o bloco de entretela do card NÃO vai ao plano, e sozinho não reescreve nada nem sobe o bump; o que o plano tem de entretela sobrevive a uma reescrita da vaga", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["eA", "azul", "ent"], ["xV", "verde", "forro2"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      await bloco(c, m, fx, "entretela", 1, [["eA", 1, null]], fx.artE, 0.3, 2);
      await bloco(c, m, fx, "entretela", 2, [["eA", 1, null]], fx.artE, 0.4, 0);
      await semeia(c, m, [{ v: 1, g: G(5), t: 10 }]);
      const v = await vaga(c, m);
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 10, g: G(5), }], { ordem: 0 });
      await deriva(c, m); // 1ª: o plano nasce igual ao card (cor_id, proporção…)
      // o plano já é igual ao card no que a derivação cuida (tecido 1); o card tem 2 blocos de entretela que o plano não tem → nada a fazer: nenhuma DML, nenhum bump, nenhuma entretela criada
      const f0 = await fotoPlano(c, v.slot);
      const r0 = await revsDe(c, v.col);
      const u0 = await updatedAt(c, v.plan);
      expect(await deriva(c, m)).toEqual([]);
      expect(await fotoPlano(c, v.slot)).toEqual(f0);
      expect(await revsDe(c, v.col)).toEqual(r0);
      expect(await updatedAt(c, v.plan)).toBe(u0);
      expect((await plano(c, fx, v.slot)).map((x) => x.tipo)).toEqual(["tecido"]);
      // com uma entretela JÁ no plano e uma mudança de verdade no tecido (pç do card): reescreve a vaga e a entretela fica (mesma linha) — e o forro/tecido de outro tipo da lista nunca vira entretela
      await matPlano(c, fx, v.slot, "entretela", 3, [{ vt: "eA", t: 3 }], { artigo: fx.artE, consumo: 7, ordem: 5 });
      const ent0 = (await c.query(`SELECT id FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'entretela'`, [v.slot])).rows.map((r) => r.id);
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = 12 WHERE modelo_id = $1 AND variante_numero = 1`, [m, J(G(6))]));
      expect(await deriva(c, m)).toEqual([]);
      const p = await plano(c, fx, v.slot);
      expect(p.map((x) => `${x.tipo}${x.numero}`)).toEqual(["tecido1", "entretela3"]);
      expect(pcs(p)).toEqual({ tecido1: [["vA", 12]], entretela3: [["eA", 3]] });
      expect((await c.query(`SELECT id FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'entretela'`, [v.slot])).rows.map((r) => r.id)).toEqual(ent0);
    });
  });

  it("cor só PLANEJADA (sem variante real) no T1 do plano nunca entra no atendimento do forro (ruling 27); a 'não usada' REAL entra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "lilas"], [["vV", "verde"], ["vA", "azul"], ["fL", "lilas", "forro"], ["fA", "azul", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vV", 1, null]]);
      await bloco(c, m, fx, "forro", 1, [["fL", 1, null], ["fA", 2, null]], fx.artF);
      await semeia(c, m, [{ v: 1, g: G(10), t: 20 }]);
      const v = await vaga(c, m);
      // T1 do plano: a do card (vV 20) + a "não usada" REAL azul (0 pç) + uma LILÁS só planejada (sem variante real) com 7 pç
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vV", t: 20 }, { vt: "vA", t: 0 }, { vt: null, cor: "lilas", t: 7, g: { "34|PPP": 7 } }]);
      await matPlano(c, fx, v.slot, "forro", 1, [{ vt: "fL", t: 9 }, { vt: "fA", t: 40 }], { artigo: fx.artF, ordem: 1 });
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(pcs(p).forro1).toEqual([
        ["fL", 9], // a lilás do T1 é só planejada: o forro lilás NÃO a atende (seria 7) e sem ligação mantém o pç do plano
        ["fA", 0], // a azul "não usada" é REAL: o forro azul a atende → 0
      ]);
      expect(p.find((x) => x.tipo === "forro")!.vars.map((x) => x.atende)).toEqual([null, null]);
      expect(pcs(p).tecido1).toEqual([["vV", 20], ["vA", 0], ["plan:lilas", 7]]); // a planejada continua no T1 do plano
    });
  });

  it("T1 com buraco nas ordens do card (2 e 4): o plano numera 1..n e a grade vem da `ordem` do card; ordem das cores = a do card", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vV", 4, null], ["vA", 2, null], ["vR", 7, null]]); // inserido fora de ordem
      await semeia(c, m, [{ v: 2, g: G(3), t: 6 }, { v: 4, g: G(4), t: 8 }]); // a ordem 7 (rosa) não tem grade
      const v = await vaga(c, m);
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(p[0].vars.map((x) => [x.n, x.ordem, x.t])).toEqual([["vA", 1, 6], ["vV", 2, 8], ["vR", 3, 0]]);
    });
  });

  // ───────────────────────────────────────────── distribuição por loja (P1 = A) ─────────────────────────────────────────────
  it.each(CASOS_DIST_REFAZER)("_e1_dist_refazer: $nome", async (caso) => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await um<{ r: unknown }>(c, `SELECT public._e1_dist_refazer($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r`, [J(caso.dist), caso.total, J(caso.proporcoes), caso.tamanhos, caso.tipo]);
      expect(r.r).toEqual(caso.esperado);
      // total = soma das lojas; nenhuma loja com pç 0; manuais sempre vazio
      const lojas = Object.values(r.r as Record<string, { pc: number; grades: Record<string, number>; manuais: string[] }>);
      if (lojas.length > 0) expect(lojas.reduce((s, l) => s + l.pc, 0)).toBe(caso.total);
      for (const l of lojas) {
        expect(Object.values(l.grades).reduce((s, q) => s + q, 0)).toBe(l.pc);
        expect(l.manuais).toEqual([]);
      }
    });
  });

  it("cor distribuída: Planejamento muda o total → distribuição refeita + aviso distribuicao_refeita (card e cor nomeados); fechando, não mexe; 2ª derivação = nenhuma DML", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 25, "36|PP": 25, "38|P": 25, "40|M": 25 }, t: 100 }, { v: 2, g: G(10), t: 20 }]);
      const v = await vaga(c, m);
      const LA = "11111111-1111-4111-8111-111111111111";
      const LB = "22222222-2222-4222-8222-222222222222";
      const q4 = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
      const distAntes = { [LA]: { base: 15, grades: q4(15), manuais: [] }, [LB]: { base: 10, grades: q4(10), manuais: [] } };
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 100, g: q4(25), dist: distAntes }, { vt: "vV", t: 20, g: G(10) }]);
      // o card AZUL = 100 e as lojas somam 100 (por tamanho: 25 cada) → fecha: nada refeito, a distribuição fica como está (formato antigo)
      expect(await deriva(c, m)).toEqual([]);
      expect((await plano(c, fx, v.slot))[0].vars[0].dist).toEqual(distAntes);
      // o Planejamento muda AZUL para 120 (30 cada): refaz — A 72 / B 48, formato novo (com `pc`)
      const r = await grava(c, m, [linhaCard(1, { "34|PPP": 30, "36|PP": 30, "38|P": 30, "40|M": 30 }), linhaCard(2, G(10))]);
      expect(r.avisos).toEqual([{ tipo: "distribuicao_refeita", modelo_id: m, nome: expect.stringMatching(/^ITEST-E1B3/), variante_tecido_id: fx.vt.vA, cor: "ITEST E1B3 cor azul" }]);
      const p = await plano(c, fx, v.slot);
      expect(p[0].vars[0]).toMatchObject({ t: 120, g: q4(30) });
      expect(p[0].vars[0].dist).toEqual({
        [LA]: { base: 18, pc: 72, grades: q4(18), manuais: [] },
        [LB]: { base: 12, pc: 48, grades: q4(12), manuais: [] },
      });
      // a cor VERDE (sem distribuição) não ganha nenhuma; a 2ª derivação não avisa nem escreve
      expect(p[0].vars[1].dist).toEqual({});
      const f0 = await fotoPlano(c, v.slot);
      expect(await deriva(c, m)).toEqual([]);
      expect(await fotoPlano(c, v.slot)).toEqual(f0);
      // só os TAMANHOS mudam (mesmo total 120: tira 10 do PPP e põe no GG... aqui, do 34 para o 36): também refaz (a soma das lojas por tamanho já não fecha com o card)
      const r2 = await grava(c, m, [linhaCard(1, { "34|PPP": 20, "36|PP": 40, "38|P": 30, "40|M": 30 }), linhaCard(2, G(10))]);
      expect(r2.avisos).toHaveLength(0); // as lojas já eram a conta única (18 cada): refazer dá o MESMO resultado → nada mudou na distribuição
      expect((await plano(c, fx, v.slot))[0].vars[0].g).toEqual({ "34|PPP": 20, "36|PP": 40, "38|P": 30, "40|M": 30 }); // mas o card manda nos tamanhos da cor
      // o card zera a cor (sem linha de grade): a distribuição some com o aviso
      const r3 = await grava(c, m, [linhaCard(2, G(10))]);
      expect(r3.avisos.map((a) => a.variante_tecido_id)).toEqual([fx.vt.vA]);
      expect((await plano(c, fx, v.slot))[0].vars[0]).toMatchObject({ t: 0, dist: {} });
    });
  });

  // ───────────────────────────────────────────── bump, DML e leitores ─────────────────────────────────────────────
  it("plan_rev e otb_rev sobem exatamente 1 num salvar_card_planejamento de card com vaga; 0 quando nada muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const U = "e1b30000-0000-4000-8000-0000000000a1";
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E1B3 comum', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U, T, `${U}@teste`]);
      await semJwt(c, async () => {
        for (const mod of ["criacao", "entrada_saida"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U]);
        for (const pg of ["criacao_planejamento", "criacao_desenvolvimento"]) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U, T, pg]);
      });
      const fx = await fixture(c, ["a", "b"], [["v1a", "a"], ["v1b", "b"]]);
      const m = await novoCard(c);
      const v = await vaga(c, m);
      const SQL = `select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
      const salva = async (bom: unknown) => {
        await c.query("SAVEPOINT e1b3_scp");
        try {
          await c.query("SET LOCAL ROLE authenticated");
          await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
          await c.query(SQL, [m, J(bom), null]);
          await c.query("RESET ROLE");
          await c.query("RELEASE SAVEPOINT e1b3_scp");
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT e1b3_scp");
          await c.query("RELEASE SAVEPOINT e1b3_scp");
          throw e;
        }
      };
      const tec = { artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12, variantes: [fx.vt.v1a, fx.vt.v1b] };
      const grade = [{ variante_numero: 1, grades: { "34|PPP": 5, "36|PP": 5 }, grade_total: 10 }, { variante_numero: 2, grades: { "34|PPP": 2, "36|PP": 3 }, grade_total: 5 }];
      const r0 = await revsDe(c, v.col);
      const u0 = await updatedAt(c, v.plan);
      await salva({ tecidos: [tec], aviamentos: [], grades: grade });
      const r1 = await revsDe(c, v.col);
      expect([r1.plan_rev - r0.plan_rev, r1.otb_rev - r0.otb_rev]).toEqual([1, 1]);
      expect(pcs(await plano(c, fx, v.slot))).toEqual({ tecido1: [["v1a", 10], ["v1b", 5]] });
      expect(await updatedAt(c, v.plan)).not.toBe(u0);
      // o MESMO Salvar de novo: a cópia do plano já é igual ao card → nenhuma DML nela e o Plan. Tecido não sobe (`rev` de card sobe, o do plano não)
      const f0 = await fotoPlano(c, v.slot);
      const u1 = await updatedAt(c, v.plan);
      await salva({ tecidos: [tec], aviamentos: [], grades: grade });
      const r2 = await revsDe(c, v.col);
      expect([r2.plan_rev - r1.plan_rev, r2.otb_rev - r1.otb_rev]).toEqual([0, 0]);
      expect(await fotoPlano(c, v.slot)).toEqual(f0);
      expect(await updatedAt(c, v.plan)).toBe(u1);
      // mudar o pç de uma cor: +1 de novo, 1 só (várias linhas do plano mudam na MESMA txn, 1 bump por transação)
      await salva({ tecidos: [tec], aviamentos: [], grades: [{ ...grade[0], grades: { "34|PPP": 6, "36|PP": 6 }, grade_total: 12 }, grade[1]] });
      const r3 = await revsDe(c, v.col);
      expect([r3.plan_rev - r2.plan_rev, r3.otb_rev - r2.otb_rev]).toEqual([1, 1]);
    });
  });

  it("vaga já igual = nenhuma DML (e nenhum bump); 2 derivações na mesma txn não somam; card sem vaga e card de revenda/importado = [] sem escrever", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"], [["vA", "azul"], ["vV", "verde"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await semeia(c, m, [{ v: 1, g: G(5), t: 10 }, { v: 2, g: G(6), t: 12 }]);
      const v = await vaga(c, m, { prop: { "34|PPP": 9 } }); // a vaga nasce com OUTRA proporção
      await deriva(c, m);
      const f0 = await fotoPlano(c, v.slot);
      const rv0 = await revsDe(c, v.col);
      const u0 = await updatedAt(c, v.plan);
      expect(await deriva(c, m)).toEqual([]);
      expect(await fotoPlano(c, v.slot)).toEqual(f0);
      expect(await revsDe(c, v.col)).toEqual(rv0);
      expect(await updatedAt(c, v.plan)).toBe(u0);
      // sem vaga: nada
      const sem = await novoCard(c);
      expect(await deriva(c, sem)).toEqual([]);
      // revenda/importado (mesmo com vaga e BOM): [] e a cópia do plano fica como está (a T2 já os chama; a derivação não faz NADA para eles)
      for (const origem of ["revenda", "importado"]) {
        const o = await novoCard(c, { origem });
        await bloco(c, o, fx, "tecido", 1, [["vA", 1, null]]);
        await semeia(c, o, [{ v: 1, g: { UN: 4 }, t: 4 }]);
        const vo = await vaga(c, o);
        await matPlano(c, fx, vo.slot, "tecido", 1, [{ vt: "vV", t: 77 }]);
        const fo = await fotoPlano(c, vo.slot);
        const ro = await revsDe(c, vo.col);
        expect(await deriva(c, o)).toEqual([]);
        expect(await fotoPlano(c, vo.slot)).toEqual(fo);
        expect(await revsDe(c, vo.col)).toEqual(ro);
        expect((await plano(c, fx, vo.slot))[0].vars.map((x) => [x.n, x.t])).toEqual([["vV", 77]]);
      }
    });
  });

  it("necessidade (_plan_tecido_nec_variante_core) = consumo × pç do card depois da derivação (e a reserva do card lê o mesmo pç)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "branco"], [["vA", "azul"], ["vV", "verde"], ["fB", "branco", "forro"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]], fx.art, 1.5, 0);
      await bloco(c, m, fx, "forro", 1, [["fB", 1, ["vA", "vV"]]], fx.artF, 0.75, 0);
      const v = await vaga(c, m);
      await grava(c, m, [linhaCard(1, G(20)), linhaCard(2, G(30))]); // 40 e 60
      const nec = async () =>
        Object.fromEntries(
          (await c.query(`SELECT variante_tecido_id AS vt, nec_m::float AS n FROM public._plan_tecido_nec_variante_core($1::uuid, $2::uuid, NULL)`, [T, v.col])).rows.map((r) => [fx.nome[r.vt], r.n]),
        );
      expect(await nec()).toEqual({ vA: 1.5 * 40, vV: 1.5 * 60, fB: 0.75 * 100 });
      // o Planejamento muda AZUL para 50 → a necessidade acompanha o card (e o forro, 110)
      await grava(c, m, [linhaCard(1, G(25)), linhaCard(2, G(30))]);
      expect(await nec()).toEqual({ vA: 1.5 * 50, vV: 1.5 * 60, fB: 0.75 * 110 });
    });
  });

  it("proporcoes da vaga = do card (vaga com outra proporção ou sem; a tela lê `coalesce(vaga, card)`: iguais); proporção do card mudou → a vaga acompanha", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c, { prop: { "34|PPP": 1, "36|PP": 2 } });
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      const v = await vaga(c, m, { prop: { "34|PPP": 9, "40|M": 1 } });
      const lerProp = async () => ({
        vaga: (await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).p,
        arvore: ((await um<{ a: { subcolecoes: { linhas: { slots: { proporcoes: unknown }[] }[] }[] } }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [v.col])).a).subcolecoes[0].linhas[0].slots[0].proporcoes,
      });
      await deriva(c, m);
      expect(await lerProp()).toEqual({ vaga: { "34|PPP": 1, "36|PP": 2 }, arvore: { "34|PPP": 1, "36|PP": 2 } });
      // o card muda a proporção (a gravação única grava `_proporcoes` no card e deriva): a vaga acompanha
      await grava(c, m, [linhaCard(1, G(6))], { "34|PPP": 1, "36|PP": 1, "38|P": 3 });
      expect(await lerProp()).toEqual({ vaga: { "34|PPP": 1, "36|PP": 1, "38|P": 3 }, arvore: { "34|PPP": 1, "36|PP": 1, "38|P": 3 } });
    });
  });

  it("ordem estável (Ruling 8): a derivação não mexe em slot_index nem reordena vagas; blocos em (tecido, forro) × número (a entretela fica fora, ruling 24); cores na ordem do card; árvore igual em 2 leituras", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["fR", "rosa", "forro"], ["gR", "rosa", "forro2"], ["eV", "verde", "ent"]]);
      const m = await novoCard(c);
      // blocos criados fora de ordem de propósito
      await bloco(c, m, fx, "entretela", 1, [["eV", 1, null]], fx.artE);
      await bloco(c, m, fx, "forro", 2, [["gR", 1, null]], fx.artF2);
      await bloco(c, m, fx, "forro", 1, [["fR", 1, null]], fx.artF);
      await bloco(c, m, fx, "tecido", 1, [["vV", 2, null], ["vA", 1, null]]);
      await semeia(c, m, [{ v: 1, g: G(2), t: 4 }, { v: 2, g: G(3), t: 6 }]);
      const v = await vaga(c, m, { slotIndex: 4 });
      const outro = await novoCard(c);
      const v2 = await semJwt(c, async () => {
        const lin = (await um<{ l: string }>(c, `SELECT linha_ref_id AS l FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).l;
        return (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, 1, 'outra vaga', $3) RETURNING id`, [T, lin, outro])).id;
      });
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(p.map((x) => `${x.tipo}${x.numero}:${x.ordem}`)).toEqual(["tecido1:0", "forro1:1", "forro2:2"]); // a entretela do card não vai ao plano
      expect(p[0].vars.map((x) => x.n)).toEqual(["vA", "vV"]);
      expect((await um<{ i: number }>(c, `SELECT slot_index AS i FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).i).toBe(4);
      expect((await um<{ i: number }>(c, `SELECT slot_index AS i FROM public.plan_tecido_slots WHERE id = $1`, [v2])).i).toBe(1);
      const arv = async () => JSON.stringify((await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [v.col])).a);
      const a1 = await arv();
      await deriva(c, m);
      expect(await arv()).toBe(a1);
      const ids = JSON.parse(a1).subcolecoes[0].linhas[0].slots.map((s: { id: string }) => s.id);
      expect(ids).toEqual([v2, v.slot]); // por slot_index (1, 4)
    });
  });

  it("rascunho do plano sem artigo e sem bloco no card fica (renumerado se o número colidir); material COM artigo e sem bloco no card cai; cor planejada de mesma cor+apelido adota a variante real do card", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"], [["vA", "azul"], ["vV", "verde"], ["vX", "rosa", "forro"], ["vZ", "rosa", "forro2"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null], ["vV", 2, null]]);
      await bloco(c, m, fx, "forro", 2, [["vX", 1, null]], fx.artF);
      await semeia(c, m, [{ v: 1, g: G(3), t: 6 }, { v: 2, g: G(4), t: 8 }]);
      const v = await vaga(c, m);
      const LOJA = "11111111-1111-4111-8111-111111111111";
      const dist = { [LOJA]: { base: 3, grades: { "34|PPP": 3 }, manuais: [] } };
      // plano: T1 com a cor VERDE como "planejada" (cor verde, sem variante) com distribuição · "forro 1" do artigo do card (casa pelo ARTIGO com o forro 2 do card: o plano é renumerado)
      // · um forro 3 de OUTRO artigo (o card não tem: cai) · um rascunho "forro 2" SEM artigo (o número 2 é do card agora: vira o 3)
      await matPlano(c, fx, v.slot, "tecido", 1, [{ vt: "vA", t: 6 }, { vt: null, cor: "verde", t: 8, dist }], { ordem: 0 });
      await matPlano(c, fx, v.slot, "forro", 1, [{ vt: "vX", t: 5 }], { artigo: fx.artF, ordem: 1 });
      await matPlano(c, fx, v.slot, "forro", 3, [{ vt: "vZ", t: 5 }], { artigo: fx.artF2, ordem: 2 });
      await matPlano(c, fx, v.slot, "forro", 2, [{ vt: null, cor: "rosa", t: 1 }], { artigo: null, ordem: 3 });
      await deriva(c, m);
      const p = await plano(c, fx, v.slot);
      expect(p.map((x) => `${x.tipo}${x.numero}:${x.artigo}:${x.ordem}`)).toEqual(["tecido1:t1:0", "forro2:forro:1", "forro3:null:2"]);
      // a planejada VERDE foi ADOTADA pela cor real do card (mesma cor, única dos dois lados): leva a distribuição que tinha; o pç é o do card (8) e a distribuição (3) é refeita para 8
      expect(p[0].vars.map((x) => [x.n, x.ordem, x.t])).toEqual([["vA", 1, 6], ["vV", 2, 8]]);
      expect(p[0].vars[1].dist).toEqual({ [LOJA]: { base: 2, pc: 8, grades: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2 }, manuais: [] } });
      expect(p[1].vars.map((x) => [x.n, x.t])).toEqual([["vX", 5]]); // sem ligação: o pç do plano fica
      expect(p[2].vars.map((x) => [x.n, x.t])).toEqual([["plan:rosa", 1]]); // o rascunho, com a cor planejada que tinha
    });
  });

  // ───────────────────────────────────────────── contrato do objeto ─────────────────────────────────────────────
  it("ACL e atributos: _e1_plano_derivar DEFINER (volátil) e _e1_dist_refazer INVOKER IMMUTABLE, search_path=public, EXECUTE só service_role; nenhuma sobrecarga; md5 = E1_MD5", async () => {
    await withTx(async (c) => {
      await viva(c);
      const r = reg();
      expect(Object.keys(r).sort()).toEqual([SIG_DER, SIG_REF].sort());
      for (const [sig, sd, vol] of [[SIG_DER, true, "v"], [SIG_REF, false, "i"]] as const) {
        const p = await um<{ acl: string[]; sd: boolean; vol: string; cfg: string[] | null; anon: boolean; auth: boolean; sr: boolean; publico: boolean; ret: string }>(
          c,
          `SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl, p.prosecdef AS sd, p.provolatile::text AS vol, p.proconfig AS cfg,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr, EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=%') AS publico,
                  p.prorettype::regtype::text AS ret
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(p, sig).toEqual({ acl: ACL, sd, vol, cfg: ["search_path=public"], anon: false, auth: false, sr: true, publico: false, ret: "jsonb" });
        // o md5 vivo é o da 150000 OU o de uma migration POSTERIOR da frente que redefine a assinatura (delta da sobra: a 175000 redefine `_e1_dist_refazer`, a 176000 a `_e1_plano_derivar`)
        expect(md5E1Sucessor(sig, r[sig].depois), sig).toContain(await md5Fn(c, sig));
      }
      expect(r[SIG_DER].antes).toBe(E1_MD5["140000"][SIG_DER].depois); // o ANTES da derivação = o stub da T2
      expect(r[SIG_REF].antes).toBeNull();
      const n = Number((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_e1_plano_derivar', '_e1_dist_refazer')`)).n);
      expect(n).toBe(2);
      // o que a T2 chama continua o que era (esta migration não redefine nenhum core nem a gravação única)
      // (a `_e1_card_ligar_forros` pode ja estar no texto da 160000 - T4, ruling 28: md5E1Sucessor aceita o DEPOIS dela; as outras seguem exatamente o da 140000)
      for (const s of Object.keys(E1_MD5["140000"]).filter((x) => x !== SIG_DER)) expect(md5E1Sucessor(s, E1_MD5["140000"][s].depois), s).toContain(await md5Fn(c, s));
    });
  });

  it("trava: SÓ catálogo (nenhuma trava de tabela de public além de AccessShare, nada em auth/storage/realtime, nenhum AccessExclusive)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c, "140000"); // parte do estado de ANTES (o stub) para a ida ter o que criar/trocar
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      for (const s of [SIG_DER, SIG_REF]) expect(await md5Fn(c, s), s).toBe(reg()[s].depois);
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novas.filter((t) => t.nsp === "public" && t.mode !== "AccessShareLock")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock")).toEqual([]);
    });
  });

  it("idempotente e volta: ida 2× / _down 2× / ida; o _down devolve o STUB da T2 (md5 do E1_MD5 140000) e tira a _e1_dist_refazer; nenhuma outra função do public muda", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c, "140000");
      const r = reg();
      const qtd = async () => Number((await um<{ n: string }>(c, "SELECT count(*)::text AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace")).n);
      const base = await qtd();
      expect(await md5Fn(c, SIG_DER)).toBe(r[SIG_DER].antes);
      expect(await md5Fn(c, SIG_REF)).toBeNull();
      await aplicarArquivo(c, MIG);
      expect(await qtd()).toBe(base + 1);
      for (const s of [SIG_DER, SIG_REF]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      await aplicarArquivo(c, MIG); // idempotente: tudo no DEPOIS → nada muda
      expect(await qtd()).toBe(base + 1);
      for (const s of [SIG_DER, SIG_REF]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      await aplicarArquivo(c, DOWN);
      expect(await qtd()).toBe(base);
      expect(await md5Fn(c, SIG_DER)).toBe(r[SIG_DER].antes);
      expect(await md5Fn(c, SIG_REF)).toBeNull();
      // o stub de volta: a ACL e os atributos intactos e a derivação não faz nada (devolve [])
      const fx = await fixture(c, ["azul"], [["vA", "azul"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["vA", 1, null]]);
      const v = await vaga(c, m);
      expect(await deriva(c, m)).toEqual([]);
      expect(await plano(c, fx, v.slot)).toEqual([]);
      await aplicarArquivo(c, DOWN); // idempotente: 2ª vez = no-op
      expect(await qtd()).toBe(base);
      await aplicarArquivo(c, MIG);
      for (const s of [SIG_DER, SIG_REF]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      // a T1 e a T2 (as 4 + 6 funções) não foram tocadas em nenhum passo (a derivação é a única que esta migration troca)
      for (const id of ["130000", "140000"]) for (const s of Object.keys(E1_MD5[id]).filter((x) => x !== SIG_DER)) expect(await md5Fn(c, s), s).toBe(E1_MD5[id][s].depois);
      // e com a derivação viva a 140000 recusa o próprio _down (LIFO)
      const e = await tenta(c, () => aplicarArquivo(c, E1_MIGS[1].down));
      expect(e?.msg).toMatch(/e1b2_down.*_e1_plano_derivar/);
    });
  });

  it("guarda: derivação com texto alheio, _e1_dist_refazer com texto alheio, dependência da T1/T2 mexida e estado misto → P0001 (nada muda); o _down também recusa texto alheio", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await viva(c);
      const r = reg();
      const tentar = async (arq: string) => tenta(c, () => aplicarArquivo(c, arq));
      const def = async (sig: string) => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      // (1) a derivação com outro texto: a ida e o _down recusam
      const dDer = await def(SIG_DER);
      await c.query(dDer.replace("v_avisos jsonb := '[]'::jsonb;", "v_avisos jsonb := '[]'::jsonb; /* alterado */"));
      const alterado = await md5Fn(c, SIG_DER);
      expect(alterado).not.toBe(r[SIG_DER].depois);
      const e1 = await tentar(MIG);
      expect(e1?.code).toBe("P0001");
      expect(e1?.msg).toMatch(/e1b3_dep/);
      const e1d = await tentar(DOWN);
      expect(e1d?.code).toBe("P0001");
      expect(e1d?.msg).toMatch(/e1b3_down.*_e1_plano_derivar/);
      expect(await md5Fn(c, SIG_DER)).toBe(alterado);
      await c.query(dDer);
      expect(await md5Fn(c, SIG_DER)).toBe(r[SIG_DER].depois);
      // (2) a _e1_dist_refazer com outro texto
      const dRef = await def(SIG_REF);
      await c.query(dRef.replace("v_pcs jsonb := '{}'::jsonb;", "v_pcs jsonb := '{}'::jsonb; /* alterado */"));
      const e2 = await tentar(MIG);
      expect(e2?.msg).toMatch(/e1b3_dep/);
      const e2d = await tentar(DOWN);
      expect(e2d?.msg).toMatch(/e1b3_down.*_e1_dist_refazer/);
      await c.query(dRef);
      // (3) estado misto: a nova ausente com a derivação no DEPOIS
      await c.query(`DROP FUNCTION ${SIG_REF}`);
      const e3 = await tentar(MIG);
      expect(e3?.msg).toMatch(/e1b3_dep: estado inesperado/);
      await aplicarArquivo(c, DOWN); // o _down aceita estado parcial: termina o que falta
      expect(await md5Fn(c, SIG_DER)).toBe(r[SIG_DER].antes);
      // (4) dependência da T1 mexida (`_e1_destrinchar` com outro texto): a ida recusa
      await c.query("SET LOCAL check_function_bodies = off");
      const SIG_DEP = "public._e1_destrinchar(integer,jsonb,text[],text)";
      const dDep = await def(SIG_DEP);
      await c.query(dDep.replace("AS $function$", "AS $function$ /* alterado */"));
      const e4 = await tentar(MIG);
      expect(e4?.msg).toMatch(/e1b3_dep: public\._e1_destrinchar/);
      expect(await md5Fn(c, SIG_DER)).toBe(r[SIG_DER].antes);
      expect(await md5Fn(c, SIG_REF)).toBeNull();
    });
  });
});


// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 2 conexões REAIS (ruling 23): a derivação trava a `colecoes` do plano (FOR UPDATE, como o Salvar do Plan. Tecido) ANTES de tocar a vaga, relê e recalcula. COMMIT real na cópia
// (a 2ª sessão não enxerga txn aberta): semente committada com o marcador abaixo e APAGADA no fim (cada teste no `finally`; um `beforeAll` varre sobra de rodada interrompida).
// Usa a função VIVA da cópia (a 150000 tem de estar aplicada com o md5 de E1_MD5; o teste NUNCA aplica migration). Só na cópia local.
const MARCA = "ITEST-E1B3-CONC";
const LOJA_A = "11111111-1111-4111-8111-111111111111";
const LOJA_B = "22222222-2222-4222-8222-222222222222";
const Q = (n: number) => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });
/** a distribuição da cor AZUL como o Salvar do Plan. Tecido a deixa depois de uma correção À MÃO (células ≠ calculadas); Σ por tamanho = 5 = o do card (não pede refazer). */
const DIST_CALCULADA = { [LOJA_A]: { base: 3, grades: Q(3), manuais: [] }, [LOJA_B]: { base: 2, grades: Q(2), manuais: [] } };
const DIST_A_MAO = {
  [LOJA_A]: { base: 3, grades: { "34|PPP": 4, "36|PP": 3, "38|P": 3, "40|M": 2 }, manuais: ["34|PPP", "40|M"] },
  [LOJA_B]: { base: 2, grades: { "34|PPP": 1, "36|PP": 2, "38|P": 2, "40|M": 3 }, manuais: ["34|PPP", "40|M"] },
};
type Semente = { fx: Fx; m: string; col: string; plan: string; slot: string; ids: string[] };

describe.skipIf(!RODA)("E1 T3 — trava da `colecoes` na derivação (ruling 23): 2 conexões reais, COMMIT real na cópia (limpo no fim)", () => {
  let admin: Client;

  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl()!, ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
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
  /** Semente COMMITTADA: card interno (T1 azul 20 + verde 40, proporção 1-1-1-1), a vaga dele no plano e a cópia do plano IGUAL ao card, com a cor azul distribuída por loja. */
  async function semeia2(): Promise<Semente> {
    const suf = Math.random().toString(36).slice(2, 8);
    const id = async (sql: string, p: unknown[]) => (await admin.query(sql, p)).rows[0].id as string;
    const cor: Record<string, string> = {};
    for (const n of ["azul", "verde", "rosa", "lilas"]) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} cor ${n} ${suf}`]);
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `${MARCA} art ${suf}`]);
    const vt: Record<string, string> = {};
    const nome: Record<string, string> = {};
    for (const [n, c] of [["vA", "azul"], ["vV", "verde"], ["vR", "rosa"]]) {
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `${MARCA} ${n} ${suf}`, cor[c]]);
      nome[vt[n]] = n;
    }
    const m = await id(`INSERT INTO public.modelos (tenant_id, nome, origem, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', $3::jsonb, 'letra') RETURNING id`, [T, `${MARCA} card ${suf}`, J(PROP_1111)]);
    const mt = await id(`INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [m, art]);
    await admin.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1), ($1, $3, 2, 1)`, [mt, vt.vA, vt.vV]);
    await admin.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 20), ($1, 2, $3::jsonb, 40)`, [m, J(Q(5)), J(Q(10))]);
    const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} col ${suf}`]);
    const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
    const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan]);
    const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub]);
    const slot = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, 0, 'vaga conc', $3) RETURNING id`, [T, lin, m]);
    const fx: Fx = { art, art2: art, artF: art, artF2: art, artE: art, cor, vt, nome };
    await matPlano(admin, fx, slot, "tecido", 1, [{ vt: "vA", cor: "azul", t: 20, g: Q(5), dist: DIST_CALCULADA }, { vt: "vV", cor: "verde", t: 40, g: Q(10) }]);
    const s: Semente = { fx, m, col, plan, slot, ids: [m, col, plan, slot, art, ...Object.values(vt), ...Object.values(cor)] };
    expect(await deriva(admin, m)).toEqual([]); // a derivação normaliza o que faltar (proporção da vaga…) e não acha nada a avisar
    return s;
  }
  async function limpa(s: Semente): Promise<void> {
    const ig = (p: Promise<unknown>) => p.catch(() => {});
    await ig(admin.query(`DELETE FROM public.colecoes WHERE id = $1`, [s.col])); // cascata: plano, subcoleção, linha, vaga, materiais, cores
    await ig(admin.query(`DELETE FROM public.modelos WHERE id = $1`, [s.m])); // cascata: BOM, grade, filas
    await ig(admin.query(`DELETE FROM public.variantes_tecido WHERE artigo_id = $1`, [s.fx.art]));
    await ig(admin.query(`DELETE FROM public.artigos WHERE id = $1`, [s.fx.art]));
    await ig(admin.query(`DELETE FROM public.cores WHERE id = ANY($1::uuid[])`, [Object.values(s.fx.cor)]));
    await ig(admin.query(`DELETE FROM public.audit_log WHERE registro_id = ANY($1::uuid[]) OR dados::text LIKE $2`, [s.ids, `%${MARCA}%`]));
  }
  /** O que o Salvar do Plan. Tecido faz na ordem dele DEPOIS de travar a colecao: plan_tecido -> vaga (apaga e regrava), com a edição que o usuário fez NA TELA. */
  async function planoSalva(b: Client, s: Semente, dist: unknown): Promise<void> {
    await b.query(`UPDATE public.plan_tecido SET updated_at = now() WHERE id = $1`, [s.plan]);
    await b.query(`DELETE FROM public.plan_tecido_materiais WHERE slot_id = $1`, [s.slot]);
    await matPlano(b, s.fx, s.slot, "tecido", 1, [
      { vt: "vA", cor: "azul", t: 20, g: Q(5), dist },
      { vt: "vV", cor: "verde", t: 40, g: Q(10) },
      { vt: "vR", cor: "rosa", t: 0, oculta: true }, // cor escondida (só do plano)
      { vt: null, cor: "lilas", t: 7, g: { "34|PPP": 7 } }, // cor planejada, sem variante real (só do plano)
    ]);
  }
  const lerT1 = async (s: Semente) => (await plano(admin, s.fx, s.slot))[0].vars;
  const mudaCard = (a: Client, s: Semente) => a.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = 50 WHERE modelo_id = $1 AND variante_numero = 2`, [s.m, J({ "34|PPP": 13, "36|PP": 13, "38|P": 12, "40|M": 12 })]);

  beforeAll(async () => {
    admin = await conectar();
    const vivo = (await um<{ d: string | null; r: string | null }>(
      admin,
      `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS d, md5(pg_get_functiondef(to_regprocedure($2))) AS r`,
      [SIG_DER, SIG_REF],
    ));
    if (!md5E1Sucessor(SIG_DER, reg()[SIG_DER].depois).includes(vivo.d ?? "") || !md5E1Sucessor(SIG_REF, reg()[SIG_REF].depois).includes(vivo.r ?? "")) {
      throw new Error(`a 20261231150000 não está aplicada na cópia com o texto do repositório (derivar ${vivo.d}, refazer ${vivo.r}) — aplique-a (o teste nunca aplica migration)`);
    }
    const rep = await md5Fn(admin, SIG_REPLICAR);
    if (rep !== E1_MD5["140000"][SIG_REPLICAR].depois) {
      throw new Error(`a 20261231140000 não está aplicada na cópia com o texto do repositório (replicar ${rep}; ruling 29) — aplique-a (o teste nunca aplica migration)`);
    }
    const u = await admin.query(`SELECT id FROM public.users WHERE tenant_id = $1 ORDER BY created_at LIMIT 1`, [T]);
    if (!u.rows[0]) throw new Error("os testes do replicar (ruling 29) precisam de um usuário da loja de teste em public.users (get_user_tenant_id) — nenhum encontrado");
    userLoja = u.rows[0].id as string;
    // sobra de rodada interrompida
    await admin.query(`DELETE FROM public.colecoes WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.variantes_tecido WHERE nome_variante LIKE $1`, [`${MARCA}%`]);
    await admin.query(`DELETE FROM public.artigos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
    await admin.query(`DELETE FROM public.cores WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]);
  });
  afterAll(async () => {
    if (admin) await admin.end().catch(() => {});
  });

  it("Salvar do Plan. Tecido SEGURA a colecao e grava ANTES: a derivação do card espera, RELÊ e mantém a célula à mão, a cor oculta e a só-planejada; sem deadlock (40P01)", async () => {
    const s = await semeia2();
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(b);
      await b.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]); // o Salvar do Plan. Tecido (com _rev_base) começa assim
      const pidA = await abre(a);
      await mudaCard(a, s); // o Planejamento muda a cor VERDE para 50 (o card)
      const pa = a.query(`SELECT public._e1_plano_derivar($1::uuid) AS r`, [s.m]); // detecta (sem trava), há o que escrever → pede a trava da colecao
      await esperaBloqueada(pidA); // espera ANTES de tocar plan_tecido
      await planoSalva(b, s, DIST_A_MAO); // o Salvar do Plan. Tecido faz plan_tecido -> vaga (na ordem dele) e commita
      await b.query("COMMIT");
      const ra = await pa; // sem erro: nenhuma das duas foi vítima de deadlock
      expect(ra.rows[0].r).toEqual([]);
      await a.query("COMMIT");
      const t1 = await lerT1(s);
      expect(t1.map((x) => [x.n, x.ordem, x.t, x.oculta])).toEqual([["vA", 1, 20, false], ["vV", 2, 50, false], ["vR", 3, 0, true], ["plan:lilas", 4, 7, false]]);
      expect(t1[0].dist).toEqual(DIST_A_MAO); // a célula corrigida à mão sobreviveu (leitura velha a teria apagado)
      expect(t1[1].g).toEqual({ "34|PPP": 13, "36|PP": 13, "38|P": 12, "40|M": 12 }); // e a mudança do card entrou
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  it("ordem inversa: a derivação do card segura a colecao e grava; o Salvar do Plan. Tecido espera, passa depois e o que ele grava vence; sem deadlock; a próxima derivação converge sem perder a edição", async () => {
    const s = await semeia2();
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(a);
      await mudaCard(a, s);
      expect((await a.query(`SELECT public._e1_plano_derivar($1::uuid) AS r`, [s.m])).rows[0].r).toEqual([]); // grava e SEGURA a colecao até o COMMIT
      const pidB = await abre(b);
      const pb = b.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]);
      await esperaBloqueada(pidB);
      await a.query("COMMIT");
      await pb; // B passou: nenhuma vítima
      await planoSalva(b, s, DIST_A_MAO); // o Salvar do Plan. Tecido grava o dele (mesmo com a vV ainda em 40 na tela dele)
      await b.query("COMMIT");
      expect((await lerT1(s)).map((x) => [x.n, x.t])).toEqual([["vA", 20], ["vV", 40], ["vR", 0], ["plan:lilas", 7]]);
      // a derivação seguinte (o card segue em 50) corrige só o que difere: a edição do Plan. Tecido continua
      expect(await deriva(admin, s.m)).toEqual([]);
      const t1 = await lerT1(s);
      expect(t1.map((x) => [x.n, x.t, x.oculta])).toEqual([["vA", 20, false], ["vV", 50, false], ["vR", 0, true], ["plan:lilas", 7, false]]);
      expect(t1[0].dist).toEqual(DIST_A_MAO);
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  it("sem mudança = sem trava e sem bump: com a colecao segurada por outra sessão, a derivação do card que não muda nada responde na hora (lock_timeout 1 s) e não sobe o plan_rev", async () => {
    const s = await semeia2();
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(b);
      await b.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]);
      await abre(a);
      await a.query("SET LOCAL lock_timeout = '1s'");
      const antes = await revsDe(admin, s.col);
      expect((await a.query(`SELECT public._e1_plano_derivar($1::uuid) AS r`, [s.m])).rows[0].r).toEqual([]); // 55P03 se pedisse a trava
      await a.query("COMMIT");
      await b.query("ROLLBACK");
      expect(await revsDe(admin, s.col)).toEqual(antes);
    } finally {
      await fecha(a, b);
      await limpa(s);
    }
  }, 60_000);

  // ─────────────────────────────── ruling 29: o REPLICAR do Plan. Tecido (revBase NULO = coleção que não é a aberta) ───────────────────────────────
  // O gatilho trg_colab_bump (AFTER ROW em plan_tecido) faz UPDATE colecoes: quem escreve em plan_tecido ANTES de travar a colecao anda na ordem INVERSA (plan_tecido -> colecoes) da do
  // Salvar do Plan. Tecido e da derivação (colecoes -> plan_tecido) = deadlock 40P01. A 140000 passa a travar a colecao de destino SEMPRE (só a comparação do rev fica condicional).
  type Origem = { id: string; nome: string };
  /** O replicar roda com o JWT de um usuário da loja (gatilhos leem get_user_tenant_id): usa um usuário que JÁ é da loja de teste (nada é escrito em `users`). Vale só para a txn aberta. */
  let userLoja = "";
  const comoLoja = (c: Client) => c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
  /** O replicar numa conexão sozinha (autocommit): txn própria com o JWT da loja. */
  async function replicaSozinho(o: Origem, s: Semente, rev: number | null): Promise<{ origem_modelo_id: string; novo_modelo_id: string }[]> {
    await admin.query("BEGIN");
    try {
      await comoLoja(admin);
      const r = (await admin.query(replicarSql, [T, s.col, o.id, rev])).rows[0].r;
      await admin.query("COMMIT");
      return r;
    } catch (e) {
      await admin.query("ROLLBACK").catch(() => {});
      throw e;
    }
  }
  /** Card ORIGEM (interno, 1 bloco de tecido com a cor azul, grade 20 pç) numa coleção QUALQUER (sem vaga); o replicar o copia para a coleção da semente. Nome com o marcador: a cópia leva o mesmo nome. */
  async function semeiaOrigem(s: Semente): Promise<Origem> {
    const nome = `${MARCA} origem ${Math.random().toString(36).slice(2, 8)}`;
    const id = async (sql: string, p: unknown[]) => (await admin.query(sql, p)).rows[0].id as string;
    const o = await id(`INSERT INTO public.modelos (tenant_id, nome, origem, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', $3::jsonb, 'letra') RETURNING id`, [T, nome, J(PROP_1111)]);
    const mt = await id(`INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [o, s.fx.art]);
    await admin.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)`, [mt, s.fx.vt.vA]);
    await admin.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 20)`, [o, J(Q(5))]);
    return { id: o, nome };
  }
  /** Apaga a origem E as cópias que o replicar criou (mesmo nome); roda ANTES do `limpa(s)` (as cópias têm `colecao_id` da coleção da semente). */
  async function limpaOrigem(o: Origem): Promise<void> {
    await admin.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome = $2`, [T, o.nome]).catch(() => {});
    await admin.query(`DELETE FROM public.audit_log WHERE dados::text LIKE $1`, [`%${o.nome}%`]).catch(() => {});
  }
  const replicarSql = `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], $4::integer) AS r`;
  /** Dispara o replicar numa conexão e devolve a promessa JÁ com o erro capturado (sem "unhandled rejection" se a conexão for a vítima de um deadlock). */
  const dispara = (c: Client, s: Semente, o: Origem, rev: number | null = null) =>
    c.query(replicarSql, [T, s.col, o.id, rev]).then(
      (r) => ({ r: r.rows[0].r as { origem_modelo_id: string; novo_modelo_id: string; slot_id: string }[], e: null as { code?: string; message?: string } | null }),
      (e) => ({ r: null, e: e as { code?: string; message?: string } }),
    );
  const dispara2 = (c: Client, m: string) =>
    c.query(`SELECT public._e1_plano_derivar($1::uuid) AS r`, [m]).then(
      (r) => ({ r: r.rows[0].r as unknown[], e: null as { code?: string; message?: string } | null }),
      (e) => ({ r: null, e: e as { code?: string; message?: string } }),
    );
  const nVagas = async (s: Semente) =>
    (await um<{ n: number }>(admin, `SELECT count(*)::int AS n FROM public.plan_tecido_slots sl JOIN public.plan_tecido_linhas l ON l.id = sl.linha_ref_id JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id WHERE ps.plan_id = $1`, [s.plan])).n;

  it("replicar (revBase nulo) vs Salvar do Plan. Tecido que JÁ segura a colecao: o replicar espera SEM segurar plan_tecido, o Salvar grava e commita sem deadlock (40P01), e o replicar passa depois sem perder a edição", async () => {
    const s = await semeia2();
    const o = await semeiaOrigem(s);
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(b);
      await b.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]); // o Salvar do Plan. Tecido (com _rev_base) começa assim
      const pidA = await abre(a);
      await comoLoja(a);
      const pa = dispara(a, s, o); // revBase = null: a tela manda isto ao replicar para uma coleção que NÃO é a aberta
      await esperaBloqueada(pidA); // espera a trava da colecao (no texto antigo: já tinha escrito plan_tecido e o gatilho pedia a colecao)
      await planoSalva(b, s, DIST_A_MAO); // o Salvar faz plan_tecido -> vaga e commita (no texto antigo: espera o replicar = deadlock)
      await b.query("COMMIT");
      const ra = await pa;
      expect(ra.e?.message ?? null).toBeNull(); // nenhuma das duas foi vítima de 40P01
      expect(ra.r).toHaveLength(1);
      await a.query("COMMIT");
      const t1 = await lerT1(s);
      expect(t1.map((x) => [x.n, x.ordem, x.t, x.oculta])).toEqual([["vA", 1, 20, false], ["vV", 2, 40, false], ["vR", 3, 0, true], ["plan:lilas", 4, 7, false]]);
      expect(t1[0].dist).toEqual(DIST_A_MAO); // a edição do Salvar sobreviveu ao replicar
      expect(await nVagas(s)).toBe(2); // e o card replicado entrou no plano (vaga nova)
    } finally {
      await fecha(a, b);
      await limpaOrigem(o); // ANTES: as cópias do replicar apontam para a coleção (FK) — sem apagá-las a `limpa` não consegue apagar a coleção
      await limpa(s);
    }
  }, 60_000);

  it("ordem inversa: o replicar (revBase nulo) segura a colecao e grava; a derivação de um card da mesma coleção espera, passa depois e aplica o que mudou; sem deadlock", async () => {
    const s = await semeia2();
    const o = await semeiaOrigem(s);
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(a);
      await comoLoja(a);
      const ra = await a.query(replicarSql, [T, s.col, o.id, null]); // grava e SEGURA a colecao (e a linha do plano) até o COMMIT
      expect(ra.rows[0].r).toHaveLength(1);
      const pidB = await abre(b);
      await mudaCard(b, s); // o Planejamento muda a cor VERDE para 50
      const pb = dispara2(b, s.m); // detecta (sem trava), há o que escrever → pede a trava da colecao
      await esperaBloqueada(pidB);
      await a.query("COMMIT");
      const rb = await pb;
      expect(rb.e?.message ?? null).toBeNull();
      expect(rb.r).toEqual([]);
      await b.query("COMMIT");
      expect((await lerT1(s)).map((x) => [x.n, x.t])).toEqual([["vA", 20], ["vV", 50]]); // a derivação aplicou o 50 do card
      expect(await nVagas(s)).toBe(2); // e o card replicado está no plano
    } finally {
      await fecha(a, b);
      await limpaOrigem(o); // ANTES: as cópias do replicar apontam para a coleção (FK) — sem apagá-las a `limpa` não consegue apagar a coleção
      await limpa(s);
    }
  }, 60_000);

  it("o replicar com revBase NULO trava a colecao ANTES de tocar plan_tecido: enquanto espera a trava, NÃO segura a linha do plano; a comparação do rev continua condicional (rev velho = P0409; rev certo e nulo passam)", async () => {
    const s = await semeia2();
    const o = await semeiaOrigem(s);
    const a = await conectar();
    const b = await conectar();
    try {
      await abre(b);
      await b.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]);
      const pidA = await abre(a);
      await comoLoja(a);
      const pa = dispara(a, s, o);
      await esperaBloqueada(pidA);
      // a linha do plano está LIVRE: se o replicar tivesse escrito em plan_tecido primeiro (texto antigo), esta trava falharia (55P03) — a colecao não entra (FOR UPDATE só em plan_tecido, sem gatilho)
      await admin.query("BEGIN");
      try {
        await admin.query("SET LOCAL lock_timeout = '0'");
        const livre = await admin.query(`SELECT 1 FROM public.plan_tecido WHERE id = $1 FOR UPDATE NOWAIT`, [s.plan]).then(() => null, (e: { code?: string }) => e.code ?? "erro");
        expect(livre).toBeNull();
      } finally {
        await admin.query("ROLLBACK");
      }
      await b.query("ROLLBACK");
      const ra = await pa;
      expect(ra.e?.message ?? null).toBeNull();
      await a.query("COMMIT");
      // a trava otimista segue condicional ao rev
      const rev = (await revsDe(admin, s.col)).plan_rev;
      const velho = await replicaSozinho(o, s, rev + 99).then(() => null, (e: { code?: string; message?: string }) => e);
      expect(velho?.code).toBe("P0409");
      expect(velho?.message).toMatch(/conflito_versao/);
      expect(await replicaSozinho(o, s, rev)).toHaveLength(1); // rev certo passa
      expect(await replicaSozinho(o, s, null)).toHaveLength(1); // nulo passa
      expect(await nVagas(s)).toBe(4); // original + 3 replicados
    } finally {
      await fecha(a, b);
      await limpaOrigem(o); // ANTES: as cópias do replicar apontam para a coleção (FK) — sem apagá-las a `limpa` não consegue apagar a coleção
      await limpa(s);
    }
  }, 60_000);
});
