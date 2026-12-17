// E1 / re-revisão do Deploy A (I-1, 17/dez): migration 20261231340000_e1_proporcao_marca (+ `_down` e `_down_drop` em supabase/rollback/) = a GUARDA DA PROPORÇÃO NO SERVIDOR. A confirmação da sobra vale só para
// aquele (total, proporção) (spec E1 §13.2); a trava (180000) só dispara em `modelo_grades`, então mudar `modelos.proporcoes` SOZINHO (PostgREST, aba velha, Sheet só com o cabeçalho) deixava uma cor com marca que só valia
// para a proporção de antes (Debugger C-009/C-015). A 340000 cria `fn_e1_proporcao_marca()` + o CONSTRAINT TRIGGER ADIADO `trg_e1_proporcao_marca` (AFTER UPDATE OF proporcoes ON modelos): no COMMIT ele RELÊ a linha viva
// e recusa (P0001, `grade_nao_fecha: v<n> total <t> soma <s>`) SÓ quando uma cor com marca tem total ≠ soma e `_e1_sobra_aceita` já não aceita a forma com a proporção final.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration é aplicada DENTRO da txn pelo harness (aplicarArquivo: sem BEGIN/COMMIT, NUNCA \i) e a cópia NÃO a recebe de forma permanente.
// ⚠️ NENHUM `withTx` dá COMMIT, então o gatilho ADIADO nunca dispara sozinho: cada cenário faz a ação E o `SET CONSTRAINTS trg_e1_proporcao_marca IMMEDIATE` (o "COMMIT" simulado) DENTRO do MESMO SAVEPOINT — um evento
// enfileirado num savepoint liberado sobreviveria a um `ROLLBACK TO` posterior e contaminaria o passo seguinte — e volta a `DEFERRED` no fim (senão o Salvar legítimo seguinte, que grava o cabeçalho ANTES do BOM, seria
// recusado por nós mesmos). O ramo "passa" também dispara o IMMEDIATE (sem isso não provaria nada).
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, aplicaE1Proporcao, voltaE1SePreciso, e1Viva, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const M340 = E1_MIGS.find((m) => m.id === "340000")!;
const M330 = E1_MIGS.find((m) => m.id === "330000")!;
const MIG = M340.mig;
const DOWN = M340.down;
const DROP = DOWN.replace(/_down\.sql$/, "_down_drop.sql");
const SIG = "public.fn_e1_proporcao_marca()";
const GATILHO = "trg_e1_proporcao_marca";
const DEPOIS = E1_MD5["340000"][SIG].depois;
const ACL = ["postgres=X/postgres", "service_role=X/postgres"];
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const NEUTRA = /NEUTRA ([0-9a-f]{32})/.exec(lerArq(MIG))![1];
const DEF_GATILHO = `CREATE CONSTRAINT TRIGGER ${GATILHO} AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()`;

const A = USER_TESTE; // quem confirma/salva
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const PROP_2466 = { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 }; // a MESMA proporção reduzida (pesos 1-2-3-3)
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // 74 em 1-2-3-3: soma 72, sobram 2
const G18 = { "34|PPP": 18, "36|PP": 18, "38|P": 18, "40|M": 18, "42|G": 0, "44|GG": 0 }; // 74 (ou 72) em 1-1-1-1: soma 72
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const ASCII = /^[\x00-\x7F]*$/;
const REFUSA = "grade_nao_fecha: v1 total 74 soma 72";

const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const aclDe = async (c: PgClient, sig: string): Promise<string[]> =>
  (await um<{ a: string[] | null }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a ?? [];
const gatilhoDef = async (c: PgClient): Promise<string | null> =>
  (await c.query(`SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text AS d FROM pg_trigger t WHERE t.tgname = $1 AND t.tgrelid = 'public.modelos'::regclass AND NOT t.tgisinternal`, [GATILHO])).rows[0]?.d ?? null;

type Falha = { code: string; msg: string } | null;
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT p340_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT p340_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT p340_t");
    await c.query("RELEASE SAVEPOINT p340_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
/** O "COMMIT" simulado: dispara os eventos ADIADOS da txn agora e volta a DEFERRED. SÓ dentro do savepoint de `comitando`. */
async function comita(c: PgClient): Promise<void> {
  await c.query(`SET CONSTRAINTS ${GATILHO} IMMEDIATE`);
  await c.query(`SET CONSTRAINTS ${GATILHO} DEFERRED`);
}
/** `acao` + o COMMIT simulado no MESMO savepoint: se o COMMIT recusar, a ação inteira (e o evento enfileirado) volta junto. null = passou. */
async function comitando(c: PgClient, acao: () => Promise<void>): Promise<Falha> {
  return tenta(c, async () => {
    await acao();
    await comita(c);
  });
}

/** Em TODOS os casos: a E1 até a trava VIVA; a 340000 aplicada (ou, com `sem340`, DESFEITA = o estado de hoje na cópia). */
async function prepara(c: PgClient, o: { sem340?: boolean } = {}): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await aplicaE1(c, "180000");
  await voltaE1SePreciso(c, "330000"); // se a cópia já tiver a 340000 viva, desfaz (LIFO) — e a aplica de novo abaixo
  if (o.sem340) {
    // Cópia com a 340000 APLICADA de vez: `voltaE1SePreciso` só roda o `_down` (FREIO: função NEUTRA, gatilho FICA). O estado "de hoje" (função e gatilho AUSENTES) pede também o `_down_drop`, aqui dentro da txn revertida.
    const resta = await um<{ r: boolean }>(c, `SELECT to_regprocedure($1) IS NOT NULL OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = $2 AND tgrelid = 'public.modelos'::regclass) AS r`, [SIG, GATILHO]);
    if (resta.r) {
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DROP);
    }
  } else {
    await aplicarArquivo(c, MIG);
  }
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
}

// ───────────────────────────────────────────── usuários, cards, fixtures (o mesmo palco do e1-sobra-gravar) ─────────────────────────────────────────────
async function usuario(c: PgClient, id: string, nome: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
    await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, role = 'user'`, [id, T, `${id}@teste`, nome]);
    for (const mod of ["criacao", "entrada_saida", "otb"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
    for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido"]) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [id, T, pg]);
  });
}
async function novoCard(c: PgClient, o: { prop?: unknown; origem?: string } = {}): Promise<string> {
  return semJwt(c, async () =>
    (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, $3, true, $4::jsonb, 'letra') RETURNING id`,
        [T, `ITEST-P340 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", J(o.prop ?? PROP_1233)],
      )
    ).id,
  );
}
type Fx = { art: string; vt: Record<string, string> };
async function fixture(c: PgClient, vars: string[]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST P340 t1', 'metro', 10) RETURNING id`, [T]);
    const vt: Record<string, string> = {};
    for (const n of vars) {
      const cor = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST P340 cor ${n}`]);
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, n, cor]);
    }
    return { art, vt };
  });
}
type Saida = { ok: true } | { ok: false; code: string; msg: string };
/** O Sheet (`salvar_card_planejamento`) como o PAPEL `authenticated` com um usuário COMUM: o caminho real do gatilho das marcas. */
async function salvaCard(c: PgClient, u: string, m: string, o: { bom?: unknown; cad?: unknown; header?: unknown }): Promise<Saida> {
  const SQL = `select public.salvar_card_planejamento($1::uuid, $2::jsonb, null::int, $3::jsonb, null::jsonb, $4::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
  await c.query("SAVEPOINT p340_scp");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
    await c.query(SQL, [m, J(o.header ?? null), J(o.bom ?? null), J(o.cad ?? null)]);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT p340_scp");
    return { ok: true };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT p340_scp");
    await c.query("RELEASE SAVEPOINT p340_scp");
    const er = e as { code?: string; message?: string };
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
/** O Salvar do Sheet + o COMMIT simulado no mesmo savepoint. Se o Salvar em si falhar o erro sobe COM a mensagem dele (nunca passa calado por "nenhum evento"). */
const salvaECommita = (c: PgClient, m: string, o: Parameters<typeof salvaCard>[3]): Promise<Falha> =>
  comitando(c, async () => {
    const r = await salvaCard(c, A, m, o);
    if (!r.ok) throw Object.assign(new Error(`SALVAR RECUSOU: ${r.msg}`), { code: r.code });
  });
const tec = (fx: Fx, vars: string[] = ["v1a"]) => ({ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1, loss_percent: 0, variantes: vars.map((n) => fx.vt[n]) });
const linha = (v: number, t: number, g: Record<string, number>, confirma?: boolean) => ({ variante_numero: v, grade_total: t, grades: g, ...(confirma === undefined ? {} : { confirma_sobra: confirma }) });
const bom = (fx: Fx, grades: unknown[], vars: string[] = ["v1a"]) => ({ tecidos: [tec(fx, vars)], aviamentos: [], grades });
const cadPayload = (fx: Fx, grades: unknown[], prop: unknown) => ({
  tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
    variantes: [{ variante_tecido_id: fx.vt.v1a, ordem: 1, multiplicador: 1, quantidade_folhas: 0, metragem_planejada: 0, metragem_enviada: 0 }] }],
  grades, aviamentos: [], etiquetas: [], proporcoes: prop, observacoes_molde: null, data_previsao_corte: null,
});
type Linha = { v: number; t: number; g: Record<string, number>; sp: string | null; se: Date | null };
const linhas = async (c: PgClient, m: string): Promise<Linha[]> =>
  (await c.query(`SELECT variante_numero AS v, grade_total AS t, grades AS g, sobra_confirmada_por AS sp, sobra_confirmada_em AS se FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [m])).rows;
const propDe = async (c: PgClient, m: string): Promise<unknown> => (await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p;
/** `UPDATE modelos SET proporcoes` como o PostgREST faria (papel `authenticated`, claims do usuário; RLS pela loja) — e o COMMIT simulado AINDA como `authenticated`. */
async function apiUpdateProporcao(c: PgClient, m: string, prop: unknown): Promise<Falha> {
  const f = await comitando(c, async () => {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: A, role: "authenticated" })]);
    const r = await c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(prop)]);
    expect(r.rowCount, "o UPDATE pela API tem de achar o card (RLS da loja)").toBe(1);
    await c.query(`SET CONSTRAINTS ${GATILHO} IMMEDIATE`);
    await c.query(`SET CONSTRAINTS ${GATILHO} DEFERRED`);
    await c.query("RESET ROLE");
  });
  await c.query("RESET ROLE");
  return f;
}
/** Linha de sobra DIRETA em modelo_grades (postgres, sem JWT, gatilhos de usuário desligados): o estado "marca que já não vale" que a trava não deixa nascer pelos gravadores. */
async function semeiaDireto(c: PgClient, m: string, l: { v: number; g: Record<string, number>; t: number; marca: boolean }): Promise<void> {
  await semJwt(c, async () => {
    await c.query("SET LOCAL session_replication_role = 'replica'");
    try {
      await c.query(
        `INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, sobra_confirmada_por, sobra_confirmada_em) VALUES ($1, $2, $3::jsonb, $4, $5, $6)`,
        [m, l.v, J(l.g), l.t, l.marca ? A : null, l.marca ? new Date() : null],
      );
    } finally {
      await c.query("SET LOCAL session_replication_role = 'origin'");
    }
  });
}
/** Card interno com a cor 1 JÁ CONFIRMADA pelo caminho real (Sheet: 74 em 1-2-3-3, 8/16/24/24, sobram 2). */
async function cardComMarca(c: PgClient, o: { sem340?: boolean; vars?: string[]; cores?: number } = {}) {
  await prepara(c, o);
  await usuario(c, A, "P340 Ana");
  const fx = await fixture(c, o.vars ?? ["v1a", "v1b"]);
  const m = await novoCard(c);
  const n = o.cores ?? 1;
  const grades = Array.from({ length: n }, (_, i) => linha(i + 1, 74, G7272, true));
  const r = await salvaCard(c, A, m, { bom: bom(fx, grades, (o.vars ?? ["v1a", "v1b"]).slice(0, n)) });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  const ls = await linhas(c, m);
  expect(ls).toHaveLength(n);
  for (const l of ls) expect(l).toMatchObject({ t: 74, g: G7272, sp: A });
  return { fx, m };
}

describe.skipIf(!RODA)("E1 re-revisão I-1 — a guarda da proporção × marca da sobra no servidor (20261231340000)", () => {
  // ───────────────────────────────────────────── o DEFEITO (RED): sem a 340000 a proporção muda calada e a marca fica inválida ─────────────────────────────────────────────
  it("RED (o estado de hoje, sem a 340000): UPDATE de proporcoes pela API numa cor com sobra confirmada PASSA e deixa uma marca que já não vale (74 × soma 72 em 1-1-1-1)", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c, { sem340: true });
      expect(await e1Viva(c, M340)).toBe(false);
      expect(await gatilhoDef(c)).toBeNull();
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: A, role: "authenticated" })]);
      const r = await c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1111)]);
      await c.query("RESET ROLE");
      expect(r.rowCount).toBe(1);
      expect(await propDe(c, m)).toEqual(PROP_1111);
      const [l] = await linhas(c, m);
      expect(l).toMatchObject({ t: 74, g: G7272, sp: A }); // a marca segue lá…
      const aceita = (await um<{ a: boolean }>(c, `SELECT public._e1_sobra_aceita($1::jsonb, 74, $2::jsonb, public._e1_tamanhos_loja($3), 'letra') AS a`, [J(G7272), J(PROP_1111), T])).a;
      expect(aceita).toBe(false); // …mas para 1-1-1-1 ela não vale: é o estado que a trava (180000) recusaria se alguém regravasse a linha
    });
  });

  // ───────────────────────────────────────────── (a) RECUSA no COMMIT ─────────────────────────────────────────────
  it("(a) UPDATE só de proporcoes pela API (papel authenticated + claims) numa cor com sobra confirmada que deixa de valer: o UPDATE passa, o COMMIT recusa com P0001 grade_nao_fecha (ASCII) e a proporção/a marca voltam", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      expect(await e1Viva(c, M340)).toBe(true);
      const antes = await linhas(c, m);
      // o UPDATE em si NÃO recusa (o gatilho é ADIADO): quem recusa é o COMMIT
      await c.query("SAVEPOINT p340_a");
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: A, role: "authenticated" })]);
      expect((await c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1111)])).rowCount).toBe(1);
      expect(await propDe(c, m)).toEqual(PROP_1111);
      await c.query("RESET ROLE");
      await c.query("ROLLBACK TO SAVEPOINT p340_a");
      await c.query("RELEASE SAVEPOINT p340_a");
      // com o COMMIT simulado (ainda como authenticated: a função é DEFINER e `authenticated` não tem EXECUTE nela)
      const f = await apiUpdateProporcao(c, m, PROP_1111);
      expect(f).toMatchObject({ code: "P0001", msg: REFUSA });
      expect(ASCII.test(f!.msg)).toBe(true);
      expect(await propDe(c, m)).toEqual(PROP_1233); // a proporção voltou (o COMMIT recusado desfaz a transação)
      expect(await linhas(c, m)).toEqual(antes); // e a marca segue válida, como estava
      // sem evento pendente sobrando: um COMMIT simulado seguinte passa
      expect(await comitando(c, async () => {})).toBeNull();
    });
  });

  it("(a) o Sheet SÓ com o cabeçalho (salvar_card_planejamento sem BOM) e a CAD com _grades vazio gravam a proporção calados hoje: com a 340000 o COMMIT recusa os dois", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cardComMarca(c);
      const so = await salvaECommita(c, m, { header: { proporcoes: PROP_1111 } });
      expect(so).toMatchObject({ code: "P0001", msg: REFUSA });
      expect(await propDe(c, m)).toEqual(PROP_1233);
      const cad = await salvaECommita(c, m, { cad: cadPayload(fx, [], PROP_1111) });
      expect(cad).toMatchObject({ code: "P0001", msg: REFUSA });
      expect(await propDe(c, m)).toEqual(PROP_1233);
      expect((await linhas(c, m))[0]).toMatchObject({ t: 74, g: G7272, sp: A });
    });
  });

  it("(a) proporção apagada ({}) ou nula pela API numa cor com marca: sem proporção a marca não vale — recusa (o `_salvar_cad_completo_core` grava NULL como {}); card sem proporção nenhuma antes não é afetado", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      expect(await apiUpdateProporcao(c, m, {})).toMatchObject({ code: "P0001", msg: REFUSA });
      expect(await propDe(c, m)).toEqual(PROP_1233);
    });
  });

  it("(a) com 2 cores com marca que deixam de valer a recusa é DETERMINÍSTICA: a de menor variante_numero (v1)", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c, { cores: 2 });
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toMatchObject({ code: "P0001", msg: REFUSA });
    });
  });

  it("(a) só a cor COM marca conta: v1 sem marca (72 = 72) é ignorada; v2 com marca que deixa de valer recusa com v2", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await usuario(c, A, "P340 Ana");
      const fx = await fixture(c, ["v1a", "v1b"]);
      const m = await novoCard(c);
      expect((await salvaCard(c, A, m, { bom: bom(fx, [linha(1, 72, G7272), linha(2, 74, G7272, true)], ["v1a", "v1b"]) })).ok).toBe(true);
      const ls = await linhas(c, m);
      expect(ls[0]).toMatchObject({ v: 1, t: 72, sp: null, se: null });
      expect(ls[1]).toMatchObject({ v: 2, t: 74, sp: A });
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toMatchObject({ code: "P0001", msg: "grade_nao_fecha: v2 total 74 soma 72" });
    });
  });

  // ───────────────────────────────────────────── (b) o Salvar LEGÍTIMO do Sheet (automático LIGADO: cabeçalho + BOM na mesma transação) ─────────────────────────────────────────────
  it("(b) Sheet com o automático LIGADO: cabeçalho com a proporção NOVA + o BOM refeito (18/18/18/18) e a sobra CONFIRMADA de novo → passa no COMMIT (marca nova) — o cabeçalho entra ANTES do BOM e o gatilho adiado não o recusa", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cardComMarca(c);
      expect(await salvaECommita(c, m, { header: { proporcoes: PROP_1111 }, bom: bom(fx, [linha(1, 74, G18, true)]) })).toBeNull();
      expect(await propDe(c, m)).toEqual(PROP_1111);
      expect((await linhas(c, m))[0]).toMatchObject({ t: 74, g: G18, sp: A });
      expect((await linhas(c, m))[0].se).toBeInstanceOf(Date);
    });
  });

  it("(b) Sheet com o automático LIGADO e o total que agora FECHA (72 = 18+18+18+18): a marca SOME no gravador e o COMMIT passa; sem a confirmação (74 em 1-1-1-1) o próprio Salvar recusa antes (sobra_nao_confirmada) e nada é gravado", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cardComMarca(c);
      expect(await salvaECommita(c, m, { header: { proporcoes: PROP_1111 }, bom: bom(fx, [linha(1, 72, G18)]) })).toBeNull();
      expect((await linhas(c, m))[0]).toMatchObject({ t: 72, g: G18, sp: null, se: null });
      expect(await propDe(c, m)).toEqual(PROP_1111);
      // o Salvar que esquece a confirmação nunca chega ao COMMIT: o gravador recusa e a proporção também não grava
      const m2 = await novoCard(c);
      expect((await salvaCard(c, A, m2, { bom: bom(fx, [linha(1, 74, G7272, true)]) })).ok).toBe(true);
      const sem = await salvaECommita(c, m2, { header: { proporcoes: PROP_1111 }, bom: bom(fx, [linha(1, 74, G18, false)]) });
      expect(sem?.msg).toBe("SALVAR RECUSOU: sobra_nao_confirmada: v1 total 74 sobra 2");
      expect(await propDe(c, m2)).toEqual(PROP_1233);
    });
  });

  it("(b) contra-prova do ADIADO: com o gatilho em IMMEDIATE o MESMO Salvar legítimo seria recusado no cabeçalho (as linhas e a marca ainda são as velhas) — é por isso que ele é DEFERRABLE INITIALLY DEFERRED", async () => {
    await withTx(async (c) => {
      const { fx, m } = await cardComMarca(c);
      await c.query("SAVEPOINT p340_imm");
      await c.query(`SET CONSTRAINTS ${GATILHO} IMMEDIATE`);
      const r = await salvaCard(c, A, m, { header: { proporcoes: PROP_1111 }, bom: bom(fx, [linha(1, 74, G18, true)]) });
      expect(r).toMatchObject({ ok: false, code: "P0001", msg: REFUSA });
      await c.query("ROLLBACK TO SAVEPOINT p340_imm");
      await c.query("RELEASE SAVEPOINT p340_imm");
      // o mesmo Salvar com o gatilho no padrão (adiado) passa
      expect(await salvaECommita(c, m, { header: { proporcoes: PROP_1111 }, bom: bom(fx, [linha(1, 74, G18, true)]) })).toBeNull();
    });
  });

  it("(b) o gravador PC do Plan. Tecido (`_e1_grade_gravar` pc_vale, a proporção nova antes das linhas) com a confirmação refeita → passa no COMMIT; a proporção calada (sem a linha) recusa", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: A, role: "authenticated" })]);
      const grava = (prop: unknown, conf: boolean) => c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, $3::jsonb, 'pc_vale')`, [m, J([{ variante_numero: 1, grade_total: 74, confirma_sobra: conf, refazer: true }]), J(prop)]);
      expect(await comitando(c, async () => void (await grava(PROP_1111, true)))).toBeNull();
      expect(await propDe(c, m)).toEqual(PROP_1111);
      expect((await linhas(c, m))[0]).toMatchObject({ t: 74, g: G18, sp: A });
      // a proporção sozinha de volta (a marca de agora é de 1-1-1-1): recusa
      expect(await apiUpdateProporcao(c, m, PROP_1233)).toMatchObject({ code: "P0001", msg: REFUSA });
    });
  });

  // ───────────────────────────────────────────── (c) cor SEM marca / card sem linhas ─────────────────────────────────────────────
  it("(c) cor sem marca (total = soma, 72) e card sem nenhuma linha de grade: mudar a proporção pela API passa (nada a proteger)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await usuario(c, A, "P340 Ana");
      const fx = await fixture(c, ["v1a"]);
      const m = await novoCard(c);
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toBeNull(); // sem linhas
      expect((await salvaCard(c, A, m, { bom: bom(fx, [linha(1, 72, G7272)]) })).ok).toBe(true); // 72 em 1-2-3-3: fecha, sem marca
      expect((await linhas(c, m))[0]).toMatchObject({ t: 72, sp: null, se: null });
      expect(await apiUpdateProporcao(c, m, PROP_1233)).toBeNull();
      expect(await propDe(c, m)).toEqual(PROP_1233);
    });
  });

  it("(c) marca com total = soma (sem sobra: a marca não protege nada) nunca recusa, mesmo com a proporção mudando", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await usuario(c, A, "P340 Ana");
      const m = await novoCard(c);
      await semeiaDireto(c, m, { v: 1, g: G7272, t: 72, marca: true }); // marca esquecida numa linha que fecha
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toBeNull();
    });
  });

  it("(c) card NÃO interno (PA/PI, revenda, importado) com uma linha 'marcada' que não vale: não há sobra pela proporção para proteger — passa; o mesmo estado num card INTERNO recusa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await usuario(c, A, "P340 Ana");
      const rev = await novoCard(c, { origem: "revenda" });
      await semeiaDireto(c, rev, { v: 1, g: G7272, t: 74, marca: true });
      expect(await apiUpdateProporcao(c, rev, PROP_1111)).toBeNull();
      const interno = await novoCard(c);
      await semeiaDireto(c, interno, { v: 1, g: G7272, t: 74, marca: true });
      expect(await apiUpdateProporcao(c, interno, PROP_1111)).toMatchObject({ code: "P0001", msg: REFUSA });
    });
  });

  // ───────────────────────────────────────────── (d) a marca CONTINUA válida ─────────────────────────────────────────────
  it("(d) proporção EQUIVALENTE (2-4-6-6 = os pesos reduzidos 1-2-3-3): a marca segue válida — passa; e uma proporção que mantém a MESMA conta nova para esse total também", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      expect(await apiUpdateProporcao(c, m, PROP_2466)).toBeNull();
      expect(await propDe(c, m)).toEqual(PROP_2466);
      expect((await linhas(c, m))[0]).toMatchObject({ t: 74, g: G7272, sp: A }); // a marca e a linha ficaram
      // o mesmo valor (OLD = NEW) nem dispara o gatilho (WHEN): idempotente
      expect(await apiUpdateProporcao(c, m, PROP_2466)).toBeNull();
      // e voltar a 1-2-3-3 também
      expect(await apiUpdateProporcao(c, m, PROP_1233)).toBeNull();
    });
  });

  it("(d) mudar outra coluna de modelos (nome) numa cor com marca NÃO dispara a guarda (o gatilho é OF proporcoes + WHEN distinct)", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      expect(await comitando(c, async () => void (await semJwt(c, () => c.query(`UPDATE public.modelos SET nome = nome || ' x' WHERE id = $1`, [m]))))).toBeNull();
      expect(await gatilhoDef(c)).toContain("AFTER UPDATE OF proporcoes ON modelos"); // a lista de colunas do gatilho: só proporcoes
    });
  });

  it("tamanho_tipo NÃO entra no gatilho: `_e1_sobra_aceita` dá o MESMO resultado com tipo letra, numero e nulo (aceita e recusa)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const q = (g: unknown, t: number, p: unknown, tipo: string | null) =>
        um<{ a: boolean }>(c, `SELECT public._e1_sobra_aceita($1::jsonb, $2, $3::jsonb, public._e1_tamanhos_loja($4), $5) AS a`, [J(g), t, J(p), T, tipo]).then((r) => r.a);
      for (const [g, t, p, esperado] of [[G7272, 74, PROP_1233, true], [G7272, 74, PROP_1111, false], [G18, 74, PROP_1111, true], [G7272, 74, {}, false]] as const) {
        const r: boolean[] = [];
        for (const tipo of ["letra", "numero", null] as const) r.push(await q(g, t, p, tipo)); // sequencial: 1 query por vez no mesmo client
        expect(r, JSON.stringify([t, p])).toEqual([esperado, esperado, esperado]);
      }
    });
  });

  // ───────────────────────────────────────────── a MIGRATION: ida, ACL, travas, idempotência, volta, guarda ─────────────────────────────────────────────
  it("ida: a função nasce no DEPOIS registrado (md5), DEFINER/search_path, ACL só service_role (REVOKE de PUBLIC/anon/authenticated), gatilho ADIADO ligado na definição esperada; e1Viva; 2ª ida no-op", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem340: true });
      expect(await md5Fn(c, SIG)).toBeNull();
      expect(await e1Viva(c, M340)).toBe(false);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await aclDe(c, SIG)).toEqual(ACL);
      const p = await um<{ sd: boolean; vol: string; cfg: string[]; ret: string; anon: boolean; auth: boolean; sr: boolean; publico: boolean }>(
        c,
        `SELECT p.prosecdef AS sd, p.provolatile AS vol, p.proconfig AS cfg, p.prorettype::regtype::text AS ret,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS publico
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG],
      );
      expect(p).toEqual({ sd: true, vol: "v", cfg: ["search_path=public"], ret: "trigger", anon: false, auth: false, sr: true, publico: false });
      expect(await gatilhoDef(c)).toBe(`${DEF_GATILHO}|O`);
      const fl = await um<{ defer: boolean; init: boolean; constr: boolean }>(c, `SELECT tgdeferrable AS defer, tginitdeferred AS init, tgconstraint <> 0 AS constr FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelos'::regclass`, [GATILHO]);
      expect(fl).toEqual({ defer: true, init: true, constr: true });
      expect(await e1Viva(c, M340)).toBe(true);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_e1_proporcao_marca'")).n).toBe(1);
      // 2ª ida: no-op (mesmo md5, 1 só gatilho, mesmo ACL)
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await aclDe(c, SIG)).toEqual(ACL);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelos'::regclass", [GATILHO])).n).toBe(1);
    });
  });

  it("travas da ida: EXATAMENTE 1 ShareRowExclusiveLock em public.modelos (o CREATE TRIGGER), nenhuma trava de tabela nova em outra tabela de public e NADA em auth/storage/realtime; a 340000 não toca dado", async (ctx) => {
    await withTx(async (c) => {
      // Ruling 91: a medida por DIFERENÇA de `pg_locks` só vale partindo do estado limpo. Com a 340000 já viva na txn (cópia com ela aplicada de vez, ou o gancho `E1_PROPORCAO_TXN=1`) a txn já segura a trava de
      // `modelos` (e o `_down_drop` do `prepara({sem340})` ainda pega o DROP TRIGGER + auth/storage/realtime): a diferença não mede a ida. Nesse estado o caso PULA (o estado limpo é o do banco sem a 340000).
      await c.query("SET LOCAL statement_timeout = '240s'");
      await aplicaE1(c, "180000");
      if (await e1Viva(c, M340)) ctx.skip("340000 já viva na cópia/gancho: a medida de travas só vale no estado limpo (Ruling 91)");
      await prepara(c, { sem340: true });
      const locks = async () =>
        (
          await c.query(
            `SELECT n.nspname || '.' || c.relname || '|' || l.mode AS k FROM pg_locks l JOIN pg_class c ON c.oid = l.relation JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND l.mode <> 'AccessShareLock' AND c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') ORDER BY 1`,
          )
        ).rows.map((r) => r.k as string);
      const antes = await locks();
      const nAntes = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_grades")).n;
      await aplicarArquivo(c, MIG);
      const depois = await locks();
      const novas = depois.filter((k) => !antes.includes(k));
      expect(novas).toEqual(["public.modelos|ShareRowExclusiveLock"]);
      expect(novas.filter((k) => /^(auth|storage|realtime)\./.test(k))).toEqual([]);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_grades")).n).toBe(nAntes);
    });
  });

  it("volta (o FREIO): o _down NEUTRALIZA a função (md5 NEUTRA, mesma ACL/atributos), o gatilho FICA e nada recusa mais; idempotente; a ida de novo religa; e1Viva acompanha", async () => {
    await withTx(async (c) => {
      const { m } = await cardComMarca(c);
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toMatchObject({ msg: REFUSA }); // viva: recusa
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG)).toBe(NEUTRA);
      expect(await aclDe(c, SIG)).toEqual(ACL);
      expect(await gatilhoDef(c)).toBe(`${DEF_GATILHO}|O`); // NUNCA DROP TRIGGER no _down
      expect(await e1Viva(c, M340)).toBe(false);
      expect(await apiUpdateProporcao(c, m, PROP_1111)).toBeNull(); // neutra: não recusa (o estado de antes da guarda)
      await aplicarArquivo(c, DOWN); // 2º _down: idempotente
      expect(await md5Fn(c, SIG)).toBe(NEUTRA);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelos'::regclass", [GATILHO])).n).toBe(1);
      // a ida de novo: a guarda de dados vê a marca que ficou inválida enquanto a função estava neutra (74 em 1-1-1-1) e RECUSA; arruma-se a proporção e religa
      expect(await tenta(c, () => aplicarArquivo(c, MIG))).toMatchObject({ code: "P0001", msg: expect.stringMatching(/^proporcao_marca_pendente: [1-9]\d* linhas$/) });
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1233)]));
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await e1Viva(c, M340)).toBe(true);
    });
  });

  it("o 175000_down RECUSA com a 340000 viva (e1b7_down: a função cita `_e1_sobra_aceita`) e passa depois do 340000_down; com a 330000 + 340000 vivas, voltaE1SePreciso desfaz tudo em LIFO", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await e1Viva(c, M340)).toBe(true);
      // a cadeia de volta até o 175000: 180000_down (trava) → 176000_down; o 175000_down enxerga a função ATIVA e manda desfazer a 340000 antes
      await aplicarArquivo(c, E1_MIGS.find((m) => m.id === "180000")!.down);
      await aplicarArquivo(c, E1_MIGS.find((m) => m.id === "176000")!.down);
      const d175 = E1_MIGS.find((m) => m.id === "175000")!.down;
      const recusa = await tenta(c, () => aplicarArquivo(c, d175));
      expect(recusa?.code).toBe("P0001");
      expect(recusa?.msg).toMatch(/e1b7_down: ainda usam as funcoes da 175000: .*fn_e1_proporcao_marca/);
      await aplicarArquivo(c, DOWN);
      expect(await tenta(c, () => aplicarArquivo(c, d175))).toBeNull();
    });
  });

  it("volta LIFO pelo harness: com a 330000 e a 340000 vivas, voltaE1SePreciso desfaz a 340000 ANTES (e a 330000, a 180000…) e nada fica vivo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, M330.mig);
      expect(await e1Viva(c, M340)).toBe(true);
      expect(await e1Viva(c, M330)).toBe(true);
      await voltaE1SePreciso(c);
      for (const m of E1_MIGS) expect(await e1Viva(c, m), m.id).toBe(false);
    });
  });

  it("_down_drop (horário calmo): depois do _down apaga gatilho e função; ANTES do _down (função no DEPOIS) RECUSA com e1prop_down_drop; idempotente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await tenta(c, () => aplicarArquivo(c, DROP))).toMatchObject({ code: "P0001", msg: expect.stringMatching(/^e1prop_down_drop: rode o 20261231340000_e1_proporcao_marca_down antes/) });
      expect(await md5Fn(c, SIG)).toBe(DEPOIS); // nada mudou
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DROP);
      expect(await md5Fn(c, SIG)).toBeNull();
      expect(await gatilhoDef(c)).toBeNull();
      await aplicarArquivo(c, DROP); // IF EXISTS
      await aplicarArquivo(c, MIG); // e a ida de novo recria tudo
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await gatilhoDef(c)).toBe(`${DEF_GATILHO}|O`);
    });
  });

  it("guarda da ida: dependência com texto diferente (cada uma das 3), a trava desligada, ou a função/gatilho próprios com outro texto = P0001 e1prop_dep/e1prop_fn/e1prop_trg e NADA muda", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem340: true });
      for (const sig of ["public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)", "public._e1_tamanhos_loja(uuid)", "public.fn_modelo_grade_fecha()"]) {
        await c.query("SAVEPOINT p340_g");
        await c.query(`ALTER FUNCTION ${sig} SET work_mem = '8MB'`); // muda o pg_get_functiondef = outro md5
        const f = await tenta(c, () => aplicarArquivo(c, MIG));
        expect(f, sig).toMatchObject({ code: "P0001", msg: expect.stringContaining(`e1prop_dep: ${sig} com texto inesperado`) });
        await c.query("ROLLBACK TO SAVEPOINT p340_g");
        await c.query("RELEASE SAVEPOINT p340_g");
      }
      // a trava desligada (gatilho trg_aac_grade_fecha 'D')
      await c.query("SAVEPOINT p340_g2");
      await c.query("ALTER TABLE public.modelo_grades DISABLE TRIGGER trg_aac_grade_fecha");
      expect(await tenta(c, () => aplicarArquivo(c, MIG))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_dep: gatilho trg_aac_grade_fecha") });
      await c.query("ROLLBACK TO SAVEPOINT p340_g2");
      await c.query("RELEASE SAVEPOINT p340_g2");
      expect(await md5Fn(c, SIG)).toBeNull();
      expect(await gatilhoDef(c)).toBeNull();
      // função própria com outro texto
      await aplicarArquivo(c, MIG);
      await c.query("ALTER FUNCTION public.fn_e1_proporcao_marca() SET work_mem = '8MB'");
      expect(await tenta(c, () => aplicarArquivo(c, MIG))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_fn:") });
      expect(await tenta(c, () => aplicarArquivo(c, DOWN))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_down: public.fn_e1_proporcao_marca() com texto inesperado") });
      expect(await tenta(c, () => aplicarArquivo(c, DROP))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_down_drop:") });
      await c.query("ALTER FUNCTION public.fn_e1_proporcao_marca() RESET work_mem");
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      // gatilho próprio com outra definição (OF outra coluna)
      await c.query(`DROP TRIGGER ${GATILHO} ON public.modelos`);
      await c.query(`CREATE CONSTRAINT TRIGGER ${GATILHO} AFTER UPDATE OF nome ON public.modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_e1_proporcao_marca()`);
      expect(await tenta(c, () => aplicarArquivo(c, MIG))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_trg:") });
      expect(await tenta(c, () => aplicarArquivo(c, DOWN))).toMatchObject({ code: "P0001", msg: expect.stringContaining("e1prop_down: gatilho") });
    });
  });

  it("guarda de DADOS: marca que JÁ não vale com a proporção de hoje = P0001 proporcao_marca_pendente: N linhas e nada muda; a 2ª ida (já pronta) é no-op e não reconta", async () => {
    await withTx(async (c) => {
      await prepara(c, { sem340: true });
      await usuario(c, A, "P340 Ana");
      const m = await novoCard(c, { prop: PROP_1111 });
      await semeiaDireto(c, m, { v: 1, g: G7272, t: 74, marca: true }); // 74 com 8/16/24/24 e marca, mas o card está em 1-1-1-1: a marca não vale
      const f = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f).toMatchObject({ code: "P0001", msg: expect.stringMatching(/^proporcao_marca_pendente: [1-9]\d* linhas$/) });
      expect(await md5Fn(c, SIG)).toBeNull();
      expect(await gatilhoDef(c)).toBeNull();
      // arrumada a linha (proporção que a faz valer), a ida passa
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1233)]));
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      // pronta: uma marca inválida que surja depois NÃO faz a 2ª ida recusar (a guarda de dados só roda se falta algo)
      await semJwt(c, async () => {
        await c.query("SET LOCAL session_replication_role = 'replica'");
        await c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m, J(PROP_1111)]);
        await c.query("SET LOCAL session_replication_role = 'origin'");
      });
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
    });
  });

  it("registro: E1_MIGS traz a 340000 depois da 330000; E1_MD5['340000'] = o texto aplicado (e o do cabeçalho ACCEPTED-MD5 do arquivo e do _down); o NEUTRA do cabeçalho = o do _down; arquivos 100% ASCII com 1 BEGIN/1 COMMIT; md5E1Sucessor não mexe", async () => {
    await withTx(async (c) => {
      const ids = E1_MIGS.map((m) => m.id);
      expect(ids.indexOf("340000")).toBe(ids.indexOf("330000") + 1);
      expect(M340.sentinela).toBe(SIG);
      expect(E1_MD5["340000"][SIG].antes).toBeNull();
      const mig = lerArq(MIG);
      const down = lerArq(DOWN);
      const drop = lerArq(DROP);
      expect(mig).toContain(`DEPOIS ${DEPOIS}`);
      expect(mig).toContain(`NEUTRA ${NEUTRA}`);
      for (const [nome, t] of [["mig", mig], ["down", down], ["drop", drop]] as const) {
        expect(ASCII.test(t), `${nome} nao-ASCII`).toBe(true);
        expect((t.match(/^BEGIN;$/gm) ?? []).length, nome).toBe(1);
        expect((t.match(/^COMMIT;$/gm) ?? []).length, nome).toBe(1);
        expect(t, nome).toContain(DEF_GATILHO);
      }
      expect(down).toContain(NEUTRA);
      expect(down).toContain(DEPOIS);
      expect(drop).toContain(NEUTRA);
      // o corpo da função DENTRO dos arquivos = o aplicado: aplica o `_down` e confere o md5 NEUTRA do registro do arquivo
      await prepara(c);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG)).toBe(NEUTRA);
      expect(md5E1Sucessor(SIG, DEPOIS)).toEqual([DEPOIS]);
    });
  });

  it("gancho E1_PROPORCAO_TXN (aplicaE1Proporcao): E1 até a trava + a 340000 vivas nesta txn; 2ª chamada no-op; a 330000 NÃO é trazida junto", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "330000");
      const viva330 = await e1Viva(c, M330);
      await aplicaE1Proporcao(c);
      expect(await e1Viva(c, M340)).toBe(true);
      expect(await e1Viva(c, E1_MIGS.find((m) => m.id === "180000")!)).toBe(true);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      await aplicaE1Proporcao(c);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await e1Viva(c, M330)).toBe(viva330); // o gancho não traz nem tira a 330000
    });
  });
});
