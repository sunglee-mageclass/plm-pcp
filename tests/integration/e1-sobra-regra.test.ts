// E1 — DELTA DA SOBRA (16/dez, §13), D1 (BANCO): migration 20261231175000_e1_sobra_regra (+ 2 inversos em supabase/rollback/) =
//   • 8 COLUNAS (sobra_confirmada_por/em, grade_total_por/em) em modelo_grades E plan_tecido_variantes;
//   • 6 funções NOVAS: _e1_destrinchar_mr (o maior resto de antes) · _e1_pesos_reduzidos · _e1_sobra · _e1_sobra_aceita · fn_e1_grade_marcas (gatilho) · _e1_autor_preencher_rodar (kit);
//   • 4 REDEFINIDAS: _e1_destrinchar (a CONTA NOVA: 74 em 1-2-3-3 = 8/16/24/24, sobram 2) · _e1_dist_refazer (segue no maior resto) · _e1_correcao_card (passo 6: G1/G3 no maior resto = opção A do dono)
//     · _e1_correcao_lista_core (sobra CONFIRMADA não é G1/G3);
//   • 1 GATILHO trg_aabz_grade_marcas (BEFORE INSERT OR UPDATE OF grades, grade_total em modelo_grades; entre o trg_aab_custo_fechado e o trg_aac_grade_fecha).
// A MESMA fixture (tests/fixtures/grade-sobra-casos.ts) roda no TS na D4. SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a ida é aplicada DENTRO da txn pelo
// harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). A cópia NÃO recebe a migration de forma permanente: o teste a aplica em cada txn (`aplicaE1(c, "175000")`).
import { describe, it, expect } from "vitest";
import { Client as PgClient } from "pg";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, semUsuario, comoUsuario, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, e1Viva, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { CASOS_GRADE_UNICA, CASOS_DIST_REFAZER, GRADE_6 } from "../fixtures/grade-unica-casos";
import { CASOS_SOBRA } from "../fixtures/grade-sobra-casos";
import { proporcaoDoTamanho } from "@/lib/distribuicao-produto";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RODA = hasDb && ehBancoLocal();
// Ruling 91 (revisão final da E1): sob os ganchos de ENSAIO da frente (E1_TXN=1 = 130000…176000; E1_TRAVA_TXN=1 = até a 180000) a 175000 JÁ está viva em toda txn. Os 6 casos marcados com `semEnsaio` aplicam a PRÓPRIA
// 175000 (colunas ausentes → ida → DEPOIS, `_down`, `_down_drop`, guarda) e só têm sentido partindo do banco SEM ela — sob o gancho dariam falso vermelho (colunas já existem; o gatilho da 180000 depende da coluna) — então PULAM
// (o motivo aparece no skip). Sem gancho (o modo normal e o do kit) rodam como sempre.
const ENSAIO = process.env.E1_TXN === "1" || process.env.E1_TRAVA_TXN === "1";
const MOTIVO_ENSAIO = "gancho E1_TXN/E1_TRAVA_TXN: a 175000 já está viva na txn e este caso aplica a própria migration (Ruling 91) — rode sem o gancho";
const T = TENANT_TESTE;
const M175 = E1_MIGS.find((m) => m.id === "175000")!;
const MIG = M175.mig;
const DOWN = M175.down;
const DOWN_DROP = "supabase/rollback/20261231175000_e1_sobra_regra_down_drop.sql";

const SIG_DESTR = "public._e1_destrinchar(integer,jsonb,text[],text)";
const SIG_DIST = "public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)";
const SIG_CARD = "public._e1_correcao_card(uuid)";
const SIG_CORE = "public._e1_correcao_lista_core(uuid[])";
const SIG_MR = "public._e1_destrinchar_mr(integer,jsonb,text[],text)";
const SIG_RED = "public._e1_pesos_reduzidos(jsonb,text[],text)";
const SIG_SOBRA = "public._e1_sobra(integer,jsonb,text[],text)";
const SIG_ACEITA = "public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)";
const SIG_MARCAS = "public.fn_e1_grade_marcas()";
const SIG_AUTOR = "public._e1_autor_preencher_rodar()";
const NOVAS = [SIG_MR, SIG_RED, SIG_SOBRA, SIG_ACEITA, SIG_MARCAS, SIG_AUTOR];
const REDEF = [SIG_DESTR, SIG_DIST, SIG_CARD, SIG_CORE];
const SIG_SPLIT = "public._split_maior_resto(integer,jsonb)";
const MD5_SPLIT = "29e39014e3c099a2235452c9b8051524";
const ANTES: Record<string, string> = {
  [SIG_DESTR]: "32ee7f8c4ca0441c36a48855cfe21f1a",
  [SIG_DIST]: "1febf8f90b3632f683bd3f660a69b8dc",
  [SIG_CARD]: "475738eb5d40a2436a2d2ce227b39372",
  [SIG_CORE]: "27d807dee90c4af860fb4e6390ff6ecc",
};
const TRG = "trg_aabz_grade_marcas";
const TRG_DEF = `CREATE TRIGGER ${TRG} BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()`;
/** a GUC que SÓ uma função DEFINER do servidor liga (e restaura) em torno da própria escrita de marca: a confirmação nova e a CÓPIA da marca original (replicar/criar card) */
const GUC_MARCAS = "app.e1_marcas_sistema";
const COLS = ["sobra_confirmada_por", "sobra_confirmada_em", "grade_total_por", "grade_total_em"];
const TABELAS = ["modelo_grades", "plan_tecido_variantes"];
const ACL_INTERNA = ["postgres=X/postgres", "service_role=X/postgres"];
const ASCII = /^[\x00-\x7F]*$/;

const A = USER_TESTE;
const B = "11111111-1111-4111-8111-111111111111";
const C3 = "22222222-2222-4222-8222-222222222222";
const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 em 1-2-3-3 (soma 72)
const G7274 = { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }; // o maior resto de 74 (soma 74)

const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const md5Fn = async (c: Client, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const qtdFuncoesPublic = async (c: Client): Promise<number> => (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace")).n;
const existeFn = async (c: Client, sig: string): Promise<boolean> => (await md5Fn(c, sig)) !== null;
const colunas = async (c: Client, tab: string): Promise<string[]> =>
  (await c.query(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = ('public.' || $1)::regclass AND a.attname = ANY ($2::text[]) AND NOT a.attisdropped ORDER BY 1`, [tab, COLS])).rows.map((r) => r.attname);
const gatilhoExiste = async (c: Client): Promise<boolean> =>
  (await um<{ e: boolean }>(c, "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass AND NOT tgisinternal) AS e", [TRG])).e;

/** O ESTADO ANTES da 175000 (a cópia sem ela + a txn volta o que o gancho tenha posto depois da 170000): 130000…170000 vivas, nada da 175000. */
async function antes(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await voltaE1SePreciso(c, "170000");
  await aplicaE1(c, "170000");
  if (await e1Viva(c, M175)) await aplicarArquivo(c, DOWN); // a cópia já tem a 175000 (permanente ou de outro gancho): volta
  await semUsuario(c);
}
/** A 175000 viva NESTA txn, sem usuário (o padrão do kit) e a grade da Loja Teste FIXA. */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await voltaE1SePreciso(c, "170000");
  await aplicaE1(c, "175000");
  await semUsuario(c);
  await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]);
}

/**
 * Faz de `id` um usuário REAL da Loja Teste NESTA txn (`auth.users` + `public.users`, revertidos no ROLLBACK) e o põe como o usuário logado.
 * Por quê: B e C3 são só uuids para os testes do gatilho das marcas. Com o 64º aplicado, a trava do Lacrado (480000, `trg_aab_lacrado_grade`) lê a loja do card pelo
 * `get_user_tenant_id()` de quem grava e RECUSA (42501 `lacrado_grade_travada`, falha fechada) quem não pertence à loja do card — um uuid sem linha em `users` cai aí mesmo
 * com o card ABERTO. Quem altera grade/total no sistema de verdade sempre pertence a uma loja, então o teste passa a usar um usuário da loja; o que ele prova (carimbo do autor/da
 * data pelo gatilho da 175000) não muda. Sem o 64º (banco do 63º) a linha a mais em `users` é inofensiva: nada a lê.
 */
async function comoUsuarioDaLoja(c: Client, id: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E1 D1 comum', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [id, T, `${id}@teste`],
    );
  });
  await comoUsuario(c, id);
}

type Falha = { code: string; msg: string } | null;
async function tenta(c: Client, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1d1_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1d1_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1d1_t");
    await c.query("RELEASE SAVEPOINT e1d1_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

// ───────────────────────────────────────────── chamadas das funções ─────────────────────────────────────────────
const destrinchar = async (c: Client, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<Record<string, number>> =>
  (await um<{ r: Record<string, number> }>(c, "SELECT public._e1_destrinchar($1::integer, $2::jsonb, $3::text[], $4::text) AS r", [total, J(prop), tam, tipo])).r;
const destrincharMr = async (c: Client, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<Record<string, number>> =>
  (await um<{ r: Record<string, number> }>(c, "SELECT public._e1_destrinchar_mr($1::integer, $2::jsonb, $3::text[], $4::text) AS r", [total, J(prop), tam, tipo])).r;
const sobra = async (c: Client, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<number> =>
  (await um<{ r: number }>(c, "SELECT public._e1_sobra($1::integer, $2::jsonb, $3::text[], $4::text) AS r", [total, J(prop), tam, tipo])).r;
const reduzidos = async (c: Client, prop: unknown, tam: string[] | null, tipo: string | null): Promise<Record<string, number> | null> =>
  (await um<{ r: Record<string, number> | null }>(c, "SELECT public._e1_pesos_reduzidos($1::jsonb, $2::text[], $3::text) AS r", [J(prop), tam, tipo])).r;
const aceita = async (c: Client, grades: unknown, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<boolean | null> =>
  (await um<{ r: boolean | null }>(c, "SELECT public._e1_sobra_aceita($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r", [J(grades), total, J(prop), tam, tipo])).r;
const foraDaProporcao = async (c: Client, grades: unknown, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<boolean | null> =>
  (await um<{ r: boolean | null }>(c, "SELECT public._e1_fora_da_proporcao($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r", [J(grades), total, J(prop), tam, tipo])).r;

// ───────────────────────────────────────────── referência TS INDEPENDENTE (PRNG com semente: falha reproduz) ─────────────────────────────────────────────
function prng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mdc = (a: number, b: number): number => (b === 0 ? Math.abs(a) : mdc(b, a % b));
/** A conta nova (§13.1) por pesos INTEIROS com soma > 0 (a parte "sem proporção" é o maior resto e vai pela comparação com `_e1_destrinchar_mr`). */
function contaNovaTs(total: number, prop: Record<string, number> | null, tamanhos: string[]): { grade: Record<string, number>; sobra: number } | null {
  if (total <= 0) return null;
  const w: Record<string, number> = {};
  for (const t of tamanhos) w[t] = Math.max(proporcaoDoTamanho(prop, t), 0);
  if (Object.values(w).some((x) => !Number.isInteger(x))) return null;
  const pos = Object.values(w).filter((x) => x > 0);
  if (pos.length === 0) return null;
  const g = pos.reduce((x, y) => mdc(x, y), 0);
  const wr = Object.fromEntries(Object.entries(w).map(([t, x]) => [t, x / g]));
  const S = Object.values(wr).reduce((x, y) => x + y, 0);
  const k = Math.floor(total / S);
  return { grade: Object.fromEntries(Object.entries(wr).map(([t, x]) => [t, x * k])), sobra: total - k * S };
}
function propAleatoria(r: () => number, tamanhos: string[]): Record<string, number> | null {
  const modo = Math.floor(r() * 5);
  if (modo === 0) return null;
  const out: Record<string, number> = {};
  const mult = [1, 1, 2, 3, 5][Math.floor(r() * 5)]; // múltiplo comum: força mdc > 1 de vez em quando
  for (const t of tamanhos) {
    if (r() < 0.25) continue;
    out[t] = Math.floor(r() * 7) * mult;
  }
  if (modo === 4) for (const k of Object.keys(out)) out[k] = 0;
  return out;
}

// ───────────────────────────────────────────── cards sintéticos (Loja Teste) ─────────────────────────────────────────────
async function novoCard(c: Client, o: { prop?: unknown; origem?: string; tipo?: string | null } = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1d1_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, $3, false, $4::jsonb, $5) RETURNING id`,
        [T, `ITEST-E1D1 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", J(o.prop === undefined ? P1233 : o.prop), o.tipo === undefined ? "letra" : o.tipo],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1d1_card");
    return id;
  });
}
type Fx = { art: string; vt: Record<string, string> };
async function fixture(c: Client, cores: string[]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const rnd = () => Math.random().toString(36).slice(2, 6);
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1D1 art ${rnd()}`]);
    const vt: Record<string, string> = {};
    for (const n of cores) {
      const cor = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1D1 cor ${n} ${rnd()}`]);
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, n, cor]);
    }
    return { art, vt };
  });
}
/** Tecido 1 do card com as cores [nome, ordem]. */
async function tecido1(c: Client, m: string, fx: Fx, vars: [string, number][]): Promise<void> {
  await semJwt(c, async () => {
    const mt = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [m, fx.art])).id;
    for (const [n, ordem] of vars) await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, $3, 1)`, [mt, fx.vt[n], ordem]);
  });
}
type Lin = { v: number; g: Record<string, number>; t: number | null };
async function semeia(c: Client, m: string, linhas: Lin[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, $4)`, [m, l.v, J(l.g), l.t]);
  });
}
type LinhaBd = { grades: Record<string, number>; grade_total: number | null; grade_total_por: string | null; grade_total_em: Date | null; sobra_confirmada_por: string | null; sobra_confirmada_em: Date | null };
async function linha(c: Client, m: string, v: number): Promise<LinhaBd> {
  return um<LinhaBd>(c, `SELECT grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = $2`, [m, v]);
}
const agora = async (c: Client): Promise<Date> => (await um<{ n: Date }>(c, "SELECT now() AS n")).n;

type Item = { modelo_id: string; grupos: string[]; elegivel: boolean; motivo: string | null; linha: string; efeitos: Record<string, any> };
async function lista(c: Client, ids: string[]): Promise<Item[]> {
  return (await c.query(`SELECT modelo_id, grupos, elegivel, motivo, linha, efeitos FROM public._e1_correcao_lista_core($1::uuid[]) ORDER BY modelo_id`, [ids])).rows as Item[];
}
type Res = { corrigidos: number; pulados: { modelo_id: string; motivo: string }[]; detalhes: Record<string, any>[] };
async function roda(c: Client, linhas: string[]): Promise<Res> {
  const hash = (await um<{ h: string }>(c, `SELECT public._e1_correcao_hash($1::jsonb) AS h`, [J(linhas)])).h;
  await c.query("SET LOCAL app.confirmo_correcao_grade = 'sim'");
  const r = (await um<{ r: Res }>(c, `SELECT public._e1_correcao_rodar($1::jsonb, $2, $3) AS r`, [J(linhas), hash, linhas.length])).r;
  await c.query("SELECT set_config('app.confirmo_correcao_grade', '', true)");
  return r;
}
async function marca(c: Client, m: string, v: number, por: string = A, em = "2026-12-16T12:00:00Z"): Promise<void> {
  await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_por = $3, sobra_confirmada_em = $4 WHERE modelo_id = $1 AND variante_numero = $2`, [m, v, por, em]));
}

describe.skipIf(!RODA)("E1 D1 — a conta da sobra, colunas de autoria/confirmação, gatilho das marcas, correção A (20261231175000)", () => {
  // ───────────────────────────────────────────── 1) a conta nova × a fixture ─────────────────────────────────────────────
  it.each(CASOS_SOBRA)("_e1_destrinchar: $nome", async (caso) => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await destrinchar(c, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
      expect(r).toEqual(caso.esperado);
      // invariante: a soma = total − sobra (sem proporção inteira: sobra 0 = a soma fecha com o total); TODO tamanho da loja aparece
      if (caso.total > 0 && caso.tamanhos.length > 0) {
        expect(Object.values(r).reduce((x, y) => x + y, 0)).toBe(caso.total - caso.sobra);
        expect(Object.keys(r).sort()).toEqual([...new Set(caso.tamanhos)].sort());
      }
    });
  });

  it.each(CASOS_SOBRA)("_e1_sobra: $nome", async (caso) => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await sobra(c, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toBe(caso.sobra);
    });
  });

  it.each(CASOS_GRADE_UNICA)("_e1_destrinchar_mr (o maior resto de antes): $nome", async (caso) => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await destrincharMr(c, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
      expect(r).toEqual(caso.esperado);
      if (caso.total > 0 && caso.tamanhos.length > 0) expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(caso.total);
    });
  });

  it("_e1_pesos_reduzidos: {tamanho: w'} para TODO tamanho da loja; NULL sem proporção, com peso fracionário ou sem lista", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await reduzidos(c, P1233, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 });
      expect(await reduzidos(c, { "34|PPP": 6, "36|PP": 12, "38|P": 18, "40|M": 18 }, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 });
      expect(await reduzidos(c, { "34|PPP": 4, "36|PP": 6 }, GRADE_6, "letra")).toEqual({ "34|PPP": 2, "36|PP": 3, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }); // mdc 2
      expect(await reduzidos(c, { "34|PPP": 7 }, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }); // um só tamanho: w' = 1
      expect(await reduzidos(c, null, GRADE_6, "letra")).toBeNull(); // sem proporção
      expect(await reduzidos(c, {}, GRADE_6, "numero")).toBeNull();
      expect(await reduzidos(c, { "34|PPP": 0, "36|PP": 0 }, GRADE_6, "letra")).toBeNull(); // só zeros
      expect(await reduzidos(c, { "99|XX": 5 }, GRADE_6, "letra")).toBeNull(); // só chave fora da grade (Σ sobre a grade = 0)
      expect(await reduzidos(c, { "34|PPP": 0.5, "36|PP": 1 }, GRADE_6, "letra")).toBeNull(); // peso fracionário
      expect(await reduzidos(c, { "34|PPP": 1, "36|PP": 1.5 }, GRADE_6, "letra")).toBeNull();
      expect(await reduzidos(c, P1233, null, "letra")).toBeNull(); // sem lista de tamanhos
      expect(await reduzidos(c, P1233, [], "letra")).toBeNull();
      expect(await reduzidos(c, { "34|PPP": 2.0, "36|PP": 4 }, GRADE_6, "letra")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }); // 2.0 é inteiro
    });
  });

  it("_e1_destrinchar: argumentos nulos não quebram (total nulo = {}, grade nula = {}; sem proporção = o maior resto)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await destrinchar(c, null, P1233, GRADE_6, "letra")).toEqual({});
      expect(await destrinchar(c, 10, P1233, null, "letra")).toEqual({});
      expect(await destrinchar(c, 10, P1233, [], null)).toEqual({});
      expect(await sobra(c, null, P1233, GRADE_6, "letra")).toBe(0);
      expect(await sobra(c, 10, P1233, null, "letra")).toBe(0);
    });
  });

  it("paridade: _e1_destrinchar ≡ conta nova em TS independente (mdc, k, w'·k) em 600 sorteios (grades 6/Ark/5, proporções com mdc > 1, totais 1..200); sem proporção inteira = o maior resto", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const r = prng(20261216);
      const GRADES = [GRADE_6, ["36", "38", "40", "42", "44", "PP", "P", "M", "G", "GG"], ["PP", "P", "M", "G", "GG"]];
      let comConta = 0;
      for (let i = 0; i < 600; i++) {
        const tam = GRADES[Math.floor(r() * GRADES.length)];
        const prop = propAleatoria(r, tam);
        const total = 1 + Math.floor(r() * 200);
        const ref = contaNovaTs(total, prop, tam);
        const sql = await destrinchar(c, total, prop, tam, "letra");
        if (ref) {
          comConta++;
          expect(sql, JSON.stringify({ total, prop })).toEqual(ref.grade);
          expect(await sobra(c, total, prop, tam, "letra"), JSON.stringify({ total, prop })).toBe(ref.sobra);
        } else {
          expect(sql, JSON.stringify({ total, prop })).toEqual(await destrincharMr(c, total, prop, tam, "letra"));
          expect(await sobra(c, total, prop, tam, "letra")).toBe(0);
        }
      }
      expect(comConta).toBeGreaterThan(250); // o sorteio não pode degenerar para "tudo sem proporção"
    });
  });

  // ───────────────────────────────────────────── 2) sobra aceita, fora da proporção, maior resto intocado ─────────────────────────────────────────────
  it("_e1_sobra_aceita: MARIENE 8/16/24/24 em 74 → true; 8/16/25/25 em 74 → false; 8/16/24/24 em 72 → false (sem sobra); sem proporção → false; T<S 0/0/0/0 em 5 → true", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await aceita(c, G7272, 74, P1233, GRADE_6, "letra")).toBe(true);
      expect(await aceita(c, G7274, 74, P1233, GRADE_6, "letra")).toBe(false); // a conta antiga (maior resto)
      expect(await aceita(c, G7272, 72, P1233, GRADE_6, "letra")).toBe(false); // total = soma: não há sobra
      expect(await aceita(c, G7272, 74, null, GRADE_6, "letra")).toBe(false); // sem proporção
      expect(await aceita(c, G7272, 74, {}, GRADE_6, "letra")).toBe(false);
      expect(await aceita(c, G7272, 74, { "34|PPP": 0.5, "36|PP": 1 }, GRADE_6, "letra")).toBe(false); // peso fracionário
      expect(await aceita(c, { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0 }, 5, P1233, GRADE_6, "letra")).toBe(true); // T < S
      expect(await aceita(c, {}, 5, P1233, GRADE_6, "letra")).toBe(true); // tamanho ausente = 0
      expect(await aceita(c, null, 5, P1233, GRADE_6, "letra")).toBe(true); // nada gravado
      expect(await aceita(c, { "34|PPP": 1 }, 5, P1233, GRADE_6, "letra")).toBe(false); // gravou peça onde a conta dá 0
      expect(await aceita(c, G7272, 0, P1233, GRADE_6, "letra")).toBe(false); // total 0
      expect(await aceita(c, G7272, null, P1233, GRADE_6, "letra")).toBe(false);
      expect(await aceita(c, { ...G7272, "99|XX": 1 }, 74, P1233, GRADE_6, "letra")).toBe(false); // peça em tamanho fora da conta
      // leitura de célula = a do `_e1_fora_da_proporcao`: texto numérico = número, arredondado, negativo = 0, o resto = 0
      expect(await aceita(c, { "34|PPP": "8", "36|PP": 16.2, "38|P": 24, "40|M": "24", "42|G": null, "44|GG": -3 }, 74, P1233, GRADE_6, "letra")).toBe(true);
      // com o mdc: 2-4-6-6 (w' 1-2-3-3, S = 9), T = 83 → k = 9, a conta é 9/18/27/27 (81) e sobram 2
      expect(await aceita(c, { "34|PPP": 9, "36|PP": 18, "38|P": 27, "40|M": 27 }, 83, { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6 }, GRADE_6, "letra")).toBe(true);
      expect(await aceita(c, G7272, 83, { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6 }, GRADE_6, "letra")).toBe(false); // 8/16/24/24 não é a conta de 83
      // 81 em 2-4-6-6 fecha (sobra 0) → não é "sobra aceita"
      expect(await aceita(c, { "34|PPP": 9, "36|PP": 18, "38|P": 27, "40|M": 27 }, 81, { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6 }, GRADE_6, "letra")).toBe(false);
    });
  });

  it("_e1_fora_da_proporcao passa a ler a conta nova: 8/16/24/24 em 74 = DENTRO; 8/16/25/25 em 74 (a conta antiga, as 95 linhas) = FORA (muda de propósito, §13.5)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await foraDaProporcao(c, G7272, 74, P1233, GRADE_6, "letra")).toBe(false);
      expect(await foraDaProporcao(c, G7274, 74, P1233, GRADE_6, "letra")).toBe(true);
      expect(await foraDaProporcao(c, { "34|PPP": 10, "36|PP": 20, "38|P": 31, "40|M": 30 }, 91, P1233, GRADE_6, "letra")).toBe(true); // 91 = 10×9 + 1: a conta nova é 10/20/30/30
      expect(await foraDaProporcao(c, { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, 91, P1233, GRADE_6, "letra")).toBe(false);
    });
  });

  it("_split_maior_resto e as dependências INTOCADOS (md5 completo), com a ida aplicada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await md5Fn(c, SIG_SPLIT)).toBe(MD5_SPLIT);
      for (const [sig, m] of [["public._e1_pesos(jsonb,text[],text)", "6327b8144f1a61de94f9e86812582490"], ["public._e1_peso_tamanho(jsonb,text)", "f2dece7f4e6ba9a7210c6e27e5f09433"], ["public._e1_tamanhos_loja(uuid)", "632c4eccc4624e3ab65946b70110f16e"], ["public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)", "203f68c8dec6e1c0655571d7e9cfde03"], ["public._e1_grade_gravar(uuid,jsonb,jsonb,text)", "21dd300904ed81742bc010efbcac2e79"]]) expect(await md5Fn(c, sig), sig).toBe(m);
    });
  });

  it.each(CASOS_DIST_REFAZER)("_e1_dist_refazer segue no MAIOR RESTO por loja (iguais a antes): $nome", async (caso) => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await um<{ r: Record<string, { pc: number; grades: Record<string, number>; manuais: string[] }> }>(
        c,
        `SELECT public._e1_dist_refazer($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r`,
        [J(caso.dist), caso.total, J(caso.proporcoes), caso.tamanhos, caso.tipo],
      );
      expect(r.r).toEqual(caso.esperado);
      const lojas = Object.values(r.r);
      if (lojas.length > 0) expect(lojas.reduce((s, l) => s + l.pc, 0)).toBe(caso.total);
      for (const l of lojas) expect(Object.values(l.grades).reduce((s, q) => s + q, 0)).toBe(l.pc); // a grade de cada loja FECHA com o pç dela (sem sobra por loja)
    });
  });

  // ───────────────────────────────────────────── 3) o gatilho das marcas ─────────────────────────────────────────────
  it("gatilho: INSERT com auth.uid → grade_total_por/em carimbados; sem auth.uid ou total 0 → nada; com auth.uid o `em` explícito NÃO vale (só com a GUC do servidor)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await comoUsuario(c, A);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 74)`, [m, J(G7272)]);
      const l1 = await linha(c, m, 1);
      expect(l1.grade_total_por).toBe(A);
      expect(l1.grade_total_em).toEqual(await agora(c));
      expect(l1.sobra_confirmada_em).toBeNull();
      await semUsuario(c);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, $2::jsonb, 74)`, [m, J(G7272)]);
      expect(await linha(c, m, 2)).toMatchObject({ grade_total_por: null, grade_total_em: null }); // sistema: nulos
      await comoUsuario(c, A);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 3, '{}'::jsonb, 0)`, [m]);
      expect(await linha(c, m, 3)).toMatchObject({ grade_total_por: null, grade_total_em: null }); // total 0: ninguém "colocou" total
      // com auth.uid e SEM a GUC, a marca vinda na linha NÃO vale (ver o teste de segurança): o carimbo é (auth.uid(), now())
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grade_total_em, grade_total_por) VALUES ($1, 4, $2::jsonb, 74, '2026-01-01T00:00:00Z', $3)`, [m, J(G7272), B]);
      expect(await linha(c, m, 4)).toMatchObject({ grade_total_por: A, grade_total_em: await agora(c) });
      // o SERVIDOR (GUC ligada por função DEFINER: a cópia da marca original) escreve a marca que quiser; sem auth.uid() (sistema) idem
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'on'`);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grade_total_em, grade_total_por) VALUES ($1, 5, $2::jsonb, 74, '2026-01-01T00:00:00Z', $3)`, [m, J(G7272), B]);
      expect(await linha(c, m, 5)).toMatchObject({ grade_total_por: B, grade_total_em: new Date("2026-01-01T00:00:00Z") });
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'off'`);
      await semUsuario(c);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grade_total_em, grade_total_por) VALUES ($1, 6, $2::jsonb, 74, '2026-01-02T00:00:00Z', $3)`, [m, J(G7272), C3]);
      expect(await linha(c, m, 6)).toMatchObject({ grade_total_por: C3, grade_total_em: new Date("2026-01-02T00:00:00Z") });
    });
  });

  it("gatilho: UPDATE só de grades_programada não carimba nem limpa (nem dispara)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }]);
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2026-12-01T10:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2026-12-02T10:00:00Z' WHERE modelo_id = $1`, [m, A]));
      await comoUsuario(c, B);
      await c.query(`UPDATE public.modelo_grades SET grades_programada = $2::jsonb WHERE modelo_id = $1`, [m, J(G7272)]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: A, grade_total_em: new Date("2026-12-01T10:00:00Z"), sobra_confirmada_por: A, sobra_confirmada_em: new Date("2026-12-02T10:00:00Z") });
      // e um UPDATE que repete os MESMOS grades/total não muda marca nenhuma (nada mudou de verdade)
      await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = 74 WHERE modelo_id = $1`, [m, J(G7272)]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: A, sobra_confirmada_por: A, sobra_confirmada_em: new Date("2026-12-02T10:00:00Z") });
    });
  });

  it("gatilho: UPDATE do total por OUTRO usuário → autor novo; pelo sistema (sem JWT) → autor antigo mantido; em escrito junto → respeitado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await comoUsuario(c, A);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 74)`, [m, J(G7272)]);
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_em = '2026-12-01T10:00:00Z' WHERE modelo_id = $1`, [m])); // volta a data para provar o carimbo novo
      await comoUsuarioDaLoja(c, B);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 75 WHERE modelo_id = $1`, [m]);
      const l = await linha(c, m, 1);
      expect(l.grade_total_por).toBe(B);
      expect(l.grade_total_em).toEqual(await agora(c));
      // só os tamanhos mudam (total igual): o autor do TOTAL não muda
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_em = '2026-12-02T10:00:00Z' WHERE modelo_id = $1`, [m]));
      await comoUsuarioDaLoja(c, C3);
      await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1`, [m, J({ ...G7272, "34|PPP": 9 })]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: B, grade_total_em: new Date("2026-12-02T10:00:00Z") });
      // o SISTEMA (sem auth.uid: correção, kit, psql) muda o total e NUNCA apaga nem troca o autor
      await semUsuario(c);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 80 WHERE modelo_id = $1`, [m]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total: 80, grade_total_por: B, grade_total_em: new Date("2026-12-02T10:00:00Z") });
      // com auth.uid e SEM a GUC, o *_por/*_em escrito junto com o total NÃO vale: o carimbo é o do servidor (quem escreveu agora)
      await comoUsuario(c, A);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 81, grade_total_por = $2, grade_total_em = '2026-11-30T09:00:00Z' WHERE modelo_id = $1`, [m, C3]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total: 81, grade_total_por: A, grade_total_em: await agora(c) });
      // com a GUC do servidor (a cópia da marca original) vale o que a função escreveu
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'on'`);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 82, grade_total_por = $2, grade_total_em = '2026-11-30T09:00:00Z' WHERE modelo_id = $1`, [m, C3]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total: 82, grade_total_por: C3, grade_total_em: new Date("2026-11-30T09:00:00Z") });
    });
  });

  it("gatilho: UPDATE de grades/total com marca de sobra e sem mexer na marca → marca LIMPA; a marca nova gravada junto só vale pelo SERVIDOR (GUC ligada ou sem auth.uid); sem mudança → mantida", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }, { v: 2, g: G7272, t: 74 }, { v: 3, g: G7272, t: 74 }]);
      for (const v of [1, 2, 3]) await marca(c, m, v);
      await comoUsuarioDaLoja(c, B);
      // v1: muda só o total (74 → 73)
      await c.query(`UPDATE public.modelo_grades SET grade_total = 73 WHERE modelo_id = $1 AND variante_numero = 1`, [m]);
      expect(await linha(c, m, 1)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      // v2: muda só os tamanhos
      await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1 AND variante_numero = 2`, [m, J(G7274)]);
      expect(await linha(c, m, 2)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      // v3: um USUÁRIO (auth.uid sem a GUC) que tenta gravar a marca nova junto do total: não vale (marca limpa, nunca a dele)
      await c.query(`UPDATE public.modelo_grades SET grade_total = 75, sobra_confirmada_por = $2, sobra_confirmada_em = '2026-12-17T08:00:00Z' WHERE modelo_id = $1 AND variante_numero = 3`, [m, B]);
      expect(await linha(c, m, 3)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      // …o SERVIDOR (a GUC ligada pelo gravador) grava a marca nova junto do total → mantida
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'on'`);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 76, sobra_confirmada_por = $2, sobra_confirmada_em = '2026-12-17T08:00:00Z' WHERE modelo_id = $1 AND variante_numero = 3`, [m, B]);
      expect(await linha(c, m, 3)).toMatchObject({ sobra_confirmada_por: B, sobra_confirmada_em: new Date("2026-12-17T08:00:00Z") });
      // a marca antiga com o MESMO `em` num UPDATE que muda o total = não "mexeu na marca" = limpa (mesmo com a GUC)
      await c.query(`UPDATE public.modelo_grades SET grade_total = 77, sobra_confirmada_em = '2026-12-17T08:00:00Z' WHERE modelo_id = $1 AND variante_numero = 3`, [m]);
      expect(await linha(c, m, 3)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'off'`);
      // sistema (sem JWT) também limpa a marca (a marca vale só para aquele total e aquela grade), mas não mexe no autor
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2026-12-01T00:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2026-12-02T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 1`, [m, A]));
      await semUsuario(c);
      await c.query(`UPDATE public.modelo_grades SET grade_total = 70 WHERE modelo_id = $1 AND variante_numero = 1`, [m]);
      expect(await linha(c, m, 1)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null, grade_total_por: A, grade_total_em: new Date("2026-12-01T00:00:00Z") });
    });
  });

  it("SEGURANÇA do gatilho: com auth.uid() os *_por/*_em gravados são SEMPRE os do servidor — INSERT/UPDATE de A com marcas de B no payload/linha grava (A, now()) ou o que a linha já tinha; só a GUC do servidor (cópia da marca original) e o sistema escrevem outro valor", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      // linha de partida com marcas legítimas (como as do servidor: confirmação de C3 e autor do total C3)
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }]);
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2026-12-01T10:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2026-12-02T10:00:00Z' WHERE modelo_id = $1`, [m, C3]));
      const base = { grade_total_por: C3, grade_total_em: new Date("2026-12-01T10:00:00Z"), sobra_confirmada_por: C3, sobra_confirmada_em: new Date("2026-12-02T10:00:00Z") };
      expect(await linha(c, m, 1)).toMatchObject(base);
      await comoUsuario(c, A);
      // (1) INSERT forjando as 4 marcas de B: nasce com (A, now()) e SEM confirmação
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em) VALUES ($1, 2, $2::jsonb, 74, $3, '2020-01-01T00:00:00Z', $3, '2020-01-02T00:00:00Z')`, [m, J(G7272), B]);
      expect(await linha(c, m, 2)).toEqual({ grades: G7272, grade_total: 74, grade_total_por: A, grade_total_em: await agora(c), sobra_confirmada_por: null, sobra_confirmada_em: null });
      // (2) UPDATE só das colunas de marca (nem grades nem total): o gatilho dispara (as 4 estão na lista) e a linha FICA como estava
      await c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2021-01-01T00:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2021-01-02T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 1`, [m, B]);
      expect(await linha(c, m, 1)).toMatchObject(base);
      // (3) UPDATE só de sobra_confirmada_*: não cria nem troca confirmação
      await c.query(`UPDATE public.modelo_grades SET sobra_confirmada_por = $2, sobra_confirmada_em = now() WHERE modelo_id = $1 AND variante_numero = 2`, [m, B]);
      expect(await linha(c, m, 2)).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      // (4) UPDATE que muda o total e traz as marcas de B: o autor do total é o servidor (A, now()) e a confirmação é limpa
      await c.query(`UPDATE public.modelo_grades SET grade_total = 75, grade_total_por = $2, grade_total_em = '2022-01-01T00:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2022-01-02T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 1`, [m, B]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total: 75, grade_total_por: A, grade_total_em: await agora(c), sobra_confirmada_por: null, sobra_confirmada_em: null });
      // (5) UPDATE só do grade_total_em (data forjada): o gatilho dispara e a data FICA a do (4)
      await c.query(`UPDATE public.modelo_grades SET grade_total_em = '2020-05-05T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 1`, [m]);
      expect((await linha(c, m, 1)).grade_total_em).toEqual(await agora(c));
      // (6) a MESMA tentativa pelo caminho do SERVIDOR vale: GUC ligada (a cópia da marca original) ou sem auth.uid (sistema)
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'on'`);
      await c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2021-01-01T00:00:00Z', sobra_confirmada_por = $2, sobra_confirmada_em = '2021-01-02T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 1`, [m, B]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: B, grade_total_em: new Date("2021-01-01T00:00:00Z"), sobra_confirmada_por: B, sobra_confirmada_em: new Date("2021-01-02T00:00:00Z") });
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'off'`);
      await c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, sobra_confirmada_por = $2 WHERE modelo_id = $1 AND variante_numero = 1`, [m, A]); // A sem GUC: não muda
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: B, sobra_confirmada_por: B });
      await semUsuario(c);
      await c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, sobra_confirmada_por = $2 WHERE modelo_id = $1 AND variante_numero = 1`, [m, C3]); // sistema: vale
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: C3, sobra_confirmada_por: C3 });
      // (7) a GUC com outro valor que não 'on' (ex.: 'sim', vazio) NÃO conta como servidor
      await comoUsuario(c, A);
      await c.query(`SET LOCAL ${GUC_MARCAS} = 'sim'`);
      await c.query(`UPDATE public.modelo_grades SET sobra_confirmada_por = $2 WHERE modelo_id = $1 AND variante_numero = 1`, [m, A]);
      expect((await linha(c, m, 1)).sobra_confirmada_por).toBe(C3);
    });
  });

  it("gatilho: ordem dos BEFORE por nome: trg_aab_custo_fechado < trg_aabz_grade_marcas < (trg_aac_grade_fecha, se a trava está viva)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const nomes = (
        await c.query(
          `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND NOT tgisinternal AND (tgtype & 1) = 1 AND (tgtype & 2) = 2 ORDER BY tgname COLLATE "C"`,
        )
      ).rows.map((r) => r.tgname as string);
      const i = (n: string) => nomes.indexOf(n);
      expect(i("trg_aab_custo_fechado")).toBeGreaterThanOrEqual(0);
      expect(i(TRG)).toBeGreaterThan(i("trg_aab_custo_fechado"));
      if (i("trg_aac_grade_fecha") >= 0) expect(i("trg_aac_grade_fecha")).toBeGreaterThan(i(TRG));
      // a definição: BEFORE INSERT OR UPDATE OF grades, grade_total + as 4 colunas de marca (um UPDATE só delas também passa pelo gatilho), FOR EACH ROW
      const def = (await um<{ d: string }>(c, `SELECT replace(pg_get_triggerdef(oid), 'public.', '') AS d FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass`, [TRG])).d;
      expect(def).toBe(TRG_DEF);
    });
  });

  it("colunas: as 4 em modelo_grades e as 4 em plan_tecido_variantes (uuid / timestamptz, nulas, sem default, sem FK)", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      for (const t of TABELAS) expect(await colunas(c, t), t).toEqual([]);
      await aplicarArquivo(c, MIG);
      for (const t of TABELAS) {
        expect(await colunas(c, t), t).toEqual([...COLS].sort());
        const r = (
          await c.query(
            `SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, a.atthasdef AS def,
                    (SELECT count(*)::int FROM pg_constraint k WHERE k.conrelid = a.attrelid AND a.attnum = ANY (k.conkey)) AS nk
               FROM pg_attribute a WHERE a.attrelid = ('public.' || $1)::regclass AND a.attname = ANY ($2::text[]) AND NOT a.attisdropped ORDER BY 1`,
            [t, COLS],
          )
        ).rows;
        expect(r.map((x) => [x.attname, x.tipo, x.nn, x.def, x.nk])).toEqual([
          ["grade_total_em", "timestamp with time zone", false, false, 0],
          ["grade_total_por", "uuid", false, false, 0],
          ["sobra_confirmada_em", "timestamp with time zone", false, false, 0],
          ["sobra_confirmada_por", "uuid", false, false, 0],
        ]);
      }
    });
  });

  // ───────────────────────────────────────────── 4) a correção A e a lista ─────────────────────────────────────────────
  it("correção A: card G1 com 74 + tamanhos de 1044 em 1-2-3-3 (um dos 13 de dados-sobra) → 8/16/25/25 = 74 (o MAIOR RESTO), sem marca, _e1_sobra = 2; G3 idem (total > 0 sem tamanhos)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde", "rosa"]);
      const m = await novoCard(c);
      await tecido1(c, m, fx, [["azul", 1], ["verde", 2], ["rosa", 3]]);
      await semeia(c, m, [
        { v: 1, g: { "34|PPP": 261, "36|PP": 261, "38|P": 174, "40|M": 174, "42|G": 87, "44|GG": 87 }, t: 74 }, // a MARIENE de hoje: 1044 peças, pç 74
        { v: 2, g: {}, t: 74 }, // G3: total > 0 sem tamanhos
        { v: 3, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, t: 91 }, // linha boa (total = soma), fora da proporção: INTOCADA
      ]);
      const [i] = await lista(c, [m]);
      expect(i.grupos).toEqual(expect.arrayContaining(["G1", "G3"]));
      expect(i.elegivel).toBe(true);
      const r = await roda(c, [i.linha]);
      expect(r).toMatchObject({ corrigidos: 1, pulados: [] });
      const l1 = await linha(c, m, 1);
      expect(l1.grade_total).toBe(74);
      expect(l1.grades).toMatchObject(G7274); // o MAIOR RESTO, não a conta nova (que daria 24/24 e sobra 2)
      expect(Object.values(l1.grades).reduce((a, b) => a + b, 0)).toBe(74); // total = soma: nada pendente
      expect(l1).toMatchObject({ sobra_confirmada_por: null, sobra_confirmada_em: null });
      expect(await sobra(c, 74, P1233, GRADE_6, "letra")).toBe(2); // a conta nova DIRIA 2 de sobra, mas a linha ficou fechada
      expect(await foraDaProporcao(c, l1.grades, 74, P1233, GRADE_6, "letra")).toBe(true); // por isso passa a mostrar o âmbar "não se encaixa" (§13.7)
      const l2 = await linha(c, m, 2);
      expect(l2.grade_total).toBe(74);
      expect(l2.grades).toMatchObject(G7274);
      expect(await linha(c, m, 3)).toMatchObject({ grade_total: 91, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 } });
      // idempotente: depois, o card não tem mais G1/G3
      expect((await lista(c, [m]))[0]?.grupos ?? []).not.toEqual(expect.arrayContaining(["G1"]));
    });
  });

  it("lista: linha com sobra aceita e marca VÁLIDA não entra em G1/G3; a mesma sem marca, com marca de outra proporção ou com a grade mudada entra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // G1: 74 com 8/16/24/24 (a forma que a trava aceita) — sem marca
      const m1 = await novoCard(c);
      await semeia(c, m1, [{ v: 1, g: G7272, t: 74 }]);
      expect((await lista(c, [m1]))[0].grupos).toEqual(expect.arrayContaining(["G1"]));
      // com a marca: não é G1 e o card nem entra na lista (nenhum outro grupo)
      await marca(c, m1, 1);
      expect(await lista(c, [m1])).toEqual([]);
      // a marca deixa de valer se a proporção do card mudou (a sobra deixa de ser "aceita" com a proporção ATUAL)
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m1, J(PROP_1111)]));
      expect((await lista(c, [m1]))[0].grupos).toEqual(expect.arrayContaining(["G1"]));
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m1, J(P1233)]));
      expect(await lista(c, [m1])).toEqual([]);
      // a conta antiga (8/16/25/25) com marca NÃO é sobra aceita: segue G1
      const m2 = await novoCard(c);
      await semeia(c, m2, [{ v: 1, g: G7274, t: 76 }]);
      await marca(c, m2, 1);
      expect((await lista(c, [m2]))[0].grupos).toEqual(expect.arrayContaining(["G1"]));
      // T < S: 0/0/0/0 com total 5 e marca: nem G3; sem marca: G3
      const m3 = await novoCard(c);
      await semeia(c, m3, [{ v: 1, g: { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0 }, t: 5 }]);
      expect((await lista(c, [m3]))[0].grupos).toEqual(expect.arrayContaining(["G3"]));
      await marca(c, m3, 1);
      expect(await lista(c, [m3])).toEqual([]);
    });
  });

  it("correção: a sobra CONFIRMADA fica como está (e a G1 vizinha é refeita pelo maior resto); card de outra loja/sem confirmação segue como hoje", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"]);
      const m = await novoCard(c);
      await tecido1(c, m, fx, [["azul", 1], ["verde", 2]]);
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }, { v: 2, g: { "34|PPP": 5, "36|PP": 5, "38|P": 5, "40|M": 5 }, t: 50 }]); // v1 = a sobra; v2 = G1 de verdade
      await marca(c, m, 1, B, "2026-12-16T12:00:00Z");
      const [i] = await lista(c, [m]);
      expect(i.grupos).toEqual(expect.arrayContaining(["G1"]));
      expect(i.efeitos.linhas.G1).toBe(1); // só a v2
      const r = await roda(c, [i.linha]);
      expect(r).toMatchObject({ corrigidos: 1, pulados: [] });
      expect(await linha(c, m, 1)).toMatchObject({ grade_total: 74, grades: G7272, sobra_confirmada_por: B, sobra_confirmada_em: new Date("2026-12-16T12:00:00Z") }); // intocada, marca viva
      const l2 = await linha(c, m, 2);
      expect(l2.grade_total).toBe(50);
      expect(Object.values(l2.grades).reduce((a, b) => a + b, 0)).toBe(50);
    });
  });

  it("correção: o passo 6 é o MAIOR RESTO também com proporção 2-4-6-6 (mdc) — a conta nova daria 9/18/27/27 + sobra 2; a correção fecha em 83 = o maior resto", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul"]);
      const m = await novoCard(c, { prop: { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 } });
      await tecido1(c, m, fx, [["azul", 1]]);
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1 }, t: 83 }]);
      const [i] = await lista(c, [m]);
      await roda(c, [i.linha]);
      const l = await linha(c, m, 1);
      expect(l.grade_total).toBe(83);
      expect(Object.values(l.grades).reduce((a, b) => a + b, 0)).toBe(83);
      expect(l.grades).toEqual(await destrincharMr(c, 83, { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 }, GRADE_6, "letra"));
    });
  });

  // ───────────────────────────────────────────── 5) o preenchimento do autor do total ─────────────────────────────────────────────
  it("preenchimento do autor (audit): v1 'para' por A às 10h, depois só 'de' de v1 por B às 11h e 'para' de v2 por B → v1=A/10h, v2=B/11h; v12 não casa com v1; sem evento = nulo; já preenchida = intocada; 2ª rodada = 0; vaga com card espelha; vaga sem card nula; sem a GUC = confirmacao_ausente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["azul", "verde"]);
      const m = await novoCard(c);
      await tecido1(c, m, fx, [["azul", 1], ["verde", 2]]);
      await semeia(c, m, [
        { v: 1, g: G7272, t: 74 },
        { v: 2, g: G7272, t: 74 },
        { v: 3, g: G7272, t: 74 }, // nenhum evento
        { v: 4, g: G7272, t: 74 }, // já preenchida
      ]);
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET grade_total_por = $2, grade_total_em = '2026-06-01T00:00:00Z' WHERE modelo_id = $1 AND variante_numero = 4`, [m, C3]));
      const ev = async (por: string, quando: string, dados: unknown, rid: string = m, tabela = "modelo_grades", entidade = "Grade") =>
        semJwt(c, () =>
          c.query(`INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at) VALUES ($1, $2, 'teste', 'editar', $6, $5, $3, 'ev', $4::jsonb, $7)`, [T, por, rid, J(dados), tabela, entidade, quando]),
        );
      await ev(A, "2026-12-01T10:00:00Z", { "Grade v1 34|PPP": { de: 0, para: 8 }, "Grade v1 36|PP": { de: 0, para: 16 } });
      await ev(B, "2026-12-01T11:00:00Z", { "Grade v1 34|PPP": { de: 8 }, "Grade v2 34|PPP": { para: 8 } }); // v1 só com `de` (não conta); v2 com `para`
      await ev(C3, "2026-12-01T12:00:00Z", { "Grade v12 34|PPP": { para: 3 } }); // v12: NÃO casa com 'Grade v1 '
      await ev(C3, "2026-12-01T13:00:00Z", { "Grade v4 34|PPP": { para: 1 } }); // v4 já preenchida: não é tocada
      await ev(C3, "2026-12-01T14:00:00Z", { "v1 G": { para: 1 } }, m, "modelo_grades", "Grade (revenda)"); // revenda: chave 'v1 G' não casa
      await ev(C3, "2026-12-01T15:00:00Z", { "Grade v1 34|PPP": { para: 99 } }, m, "outra_tabela"); // outra tabela: ignorada
      // a vaga COM card (cor azul = v1) e a vaga SEM card
      const vagaComCard = await vaga(c, m);
      const semCard = await vagaSemCard(c, fx.vt.azul);
      const f0 = await falhaSemGuc(c);
      expect(f0?.code).toBe("P0001");
      expect(f0?.msg).toMatch(/^confirmacao_ausente/);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: null, grade_total_em: null }); // a falha não gravou nada
      const kb0 = (await um<{ v: string | null }>(c, "SELECT current_setting('app.kanban_sistema', true) AS v")).v;
      await c.query("SET LOCAL app.confirmo_autor_total = 'sim'");
      const r1 = await um<{ r: { modelo_grades: number; plan_tecido_variantes: number; sem_registro: number } }>(c, "SELECT public._e1_autor_preencher_rodar() AS r");
      expect(r1.r.modelo_grades).toBeGreaterThanOrEqual(2); // v1 e v2 (+ as linhas da cópia que têm evento, quando existem)
      expect(r1.r.sem_registro).toBeGreaterThanOrEqual(1); // v3 (+ as da cópia sem evento)
      expect((await um<{ v: string | null }>(c, "SELECT current_setting('app.kanban_sistema', true) AS v")).v ?? "").toBe(kb0 ?? ""); // a GUC do kanban foi RESTAURADA
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: A, grade_total_em: new Date("2026-12-01T10:00:00Z") });
      expect(await linha(c, m, 2)).toMatchObject({ grade_total_por: B, grade_total_em: new Date("2026-12-01T11:00:00Z") });
      expect(await linha(c, m, 3)).toMatchObject({ grade_total_por: null, grade_total_em: null });
      expect(await linha(c, m, 4)).toMatchObject({ grade_total_por: C3, grade_total_em: new Date("2026-06-01T00:00:00Z") }); // nunca sobrescreve
      // a vaga com card espelha a linha do card (mesma cor); a vaga sem card fica nula
      expect(await variantePlano(c, vagaComCard.slot, fx.vt.azul)).toMatchObject({ grade_total_por: A, grade_total_em: new Date("2026-12-01T10:00:00Z") });
      expect(await variantePlano(c, vagaComCard.slot, fx.vt.verde)).toMatchObject({ grade_total_por: B, grade_total_em: new Date("2026-12-01T11:00:00Z") });
      expect(await variantePlano(c, semCard.slot, fx.vt.azul)).toMatchObject({ grade_total_por: null, grade_total_em: null });
      // 2ª rodada: nada a fazer
      const r2 = await um<{ r: { modelo_grades: number; plan_tecido_variantes: number } }>(c, "SELECT public._e1_autor_preencher_rodar() AS r");
      expect(r2.r).toMatchObject({ modelo_grades: 0, plan_tecido_variantes: 0 });
    });
  });

  it("preenchimento do autor: o evento mais recente COM `para` vence, mesmo sem usuário (nulo) e o 'Grade v1 ' só casa v1 (v1 ≠ v12) nos dois sentidos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }, { v: 12, g: G7272, t: 74 }]);
      const ev = (por: string | null, quando: string, dados: unknown) =>
        semJwt(c, () => c.query(`INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at) VALUES ($1, $2, 'teste', 'editar', 'Grade', 'modelo_grades', $3, 'ev', $4::jsonb, $5)`, [T, por, m, J(dados), quando]));
      await ev(A, "2026-12-01T10:00:00Z", { "Grade v1 34|PPP": { para: 8 }, "Grade v12 34|PPP": { para: 8 } });
      await ev(null, "2026-12-01T11:00:00Z", { "Grade v12 36|PP": { para: 9 } }); // sistema, só v12
      await ev(B, "2026-12-01T09:00:00Z", { "Grade v1 34|PPP": { para: 1 } }); // mais antigo
      await c.query("SET LOCAL app.confirmo_autor_total = 'sim'");
      await c.query("SELECT public._e1_autor_preencher_rodar()");
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: A, grade_total_em: new Date("2026-12-01T10:00:00Z") });
      expect(await linha(c, m, 12)).toMatchObject({ grade_total_por: null, grade_total_em: new Date("2026-12-01T11:00:00Z") }); // evento do sistema: por nulo, em = quando
    });
  });

  it("preenchimento do autor: formato REAL — toda linha da cópia que ganha autor casa com o evento mais recente dela (conferido por uma 2ª consulta independente)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await c.query("SET LOCAL app.confirmo_autor_total = 'sim'");
      const r = await um<{ r: { modelo_grades: number } }>(c, "SELECT public._e1_autor_preencher_rodar() AS r");
      // a cópia de 15/dez: ~45 linhas internas acham autor (a Delight importada tem audit órfão; Ruling 66) — o teste exige ao menos 1, não o número exato
      expect(r.r.modelo_grades).toBeGreaterThanOrEqual(1);
      const amostra = (await c.query(`SELECT g.modelo_id, g.variante_numero AS v, g.grade_total_por AS por, g.grade_total_em AS em FROM public.modelo_grades g WHERE g.grade_total_em IS NOT NULL ORDER BY g.id LIMIT 60`)).rows;
      expect(amostra.length).toBeGreaterThanOrEqual(1);
      for (const x of amostra) {
        const ref = await um<{ por: string | null; em: Date } | undefined>(
          c,
          `SELECT a.user_id AS por, a.created_at AS em FROM public.audit_log a
            WHERE a.tabela = 'modelo_grades' AND a.registro_id = $1
              AND EXISTS (SELECT 1 FROM jsonb_object_keys(a.dados) k WHERE k ~ ('^Grade v' || $2::int || ' ') AND (a.dados -> k) ? 'para' AND jsonb_typeof(a.dados -> k -> 'para') <> 'null')
            ORDER BY a.created_at DESC, a.id DESC LIMIT 1`,
          [x.modelo_id, x.v],
        );
        expect(ref, `${x.modelo_id} v${x.v}`).toBeDefined();
        expect(x.por).toBe(ref!.por);
        expect(x.em).toEqual(ref!.em);
      }
    });
  });

  // ───────────────────────────────────────────── 6) ACL, idempotência, travas, guardas, volta ─────────────────────────────────────────────
  it("ACL e atributos: as 6 novas só com service_role (REVOKE dos 3), INVOKER IMMUTABLE as 4 puras, DEFINER as 2; as 4 redefinidas mantêm a ACL; md5 = E1_MD5; nenhuma sobrecarga", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const reg = E1_MD5["175000"] ?? {};
      expect(Object.keys(reg).sort()).toEqual([...NOVAS, ...REDEF].sort());
      const esperado: Record<string, { sd: boolean; vol: string; ret: string; cfg: string[] }> = {
        [SIG_MR]: { sd: false, vol: "i", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_RED]: { sd: false, vol: "i", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_SOBRA]: { sd: false, vol: "i", ret: "integer", cfg: ["search_path=public"] },
        [SIG_ACEITA]: { sd: false, vol: "i", ret: "boolean", cfg: ["search_path=public"] },
        [SIG_MARCAS]: { sd: true, vol: "v", ret: "trigger", cfg: ["search_path=public"] },
        [SIG_AUTOR]: { sd: true, vol: "v", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_DESTR]: { sd: false, vol: "i", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_DIST]: { sd: false, vol: "i", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_CARD]: { sd: true, vol: "v", ret: "jsonb", cfg: ["search_path=public"] },
        [SIG_CORE]: { sd: true, vol: "s", ret: "record", cfg: ["search_path=public", "TimeZone=UTC"] },
      };
      for (const sig of [...NOVAS, ...REDEF]) {
        const p = await um<{ acl: string[]; sd: boolean; vol: string; cfg: string[] | null; ret: string; anon: boolean; auth: boolean; sr: boolean; publico: boolean }>(
          c,
          `SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl, p.prosecdef AS sd, p.provolatile::text AS vol, p.proconfig AS cfg, p.prorettype::regtype::text AS ret,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr, EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=%') AS publico
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(p, sig).toEqual({ acl: ACL_INTERNA, sd: esperado[sig].sd, vol: esperado[sig].vol, cfg: esperado[sig].cfg, ret: esperado[sig].ret, anon: false, auth: false, sr: true, publico: false });
        expect(await md5Fn(c, sig), sig).toBe(reg[sig].depois);
        expect(reg[sig].antes, sig).toBe(REDEF.includes(sig) ? ANTES[sig] : null);
      }
      const n = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_e1_destrinchar','_e1_destrinchar_mr','_e1_pesos_reduzidos','_e1_sobra','_e1_sobra_aceita','_e1_dist_refazer','fn_e1_grade_marcas','_e1_autor_preencher_rodar','_e1_correcao_card','_e1_correcao_lista_core')`)).n;
      expect(n).toBe(10);
      // chamadas de verdade, com o papel: authenticated não executa nenhuma das novas
      await comoUsuario(c, A);
      await c.query("SET LOCAL ROLE authenticated");
      const f = await tenta(c, () => c.query(`SELECT public._e1_sobra(10, '{}'::jsonb, NULL, NULL)`));
      await c.query("RESET ROLE");
      expect(f?.code).toBe("42501");
    });
  });

  it("e1Viva: a 175000 mata o sentinela da 130000 (_e1_destrinchar) — a 130000 segue VIVA pelo sucessor; md5E1Sucessor encadeia ANTES → DEPOIS", async () => {
    await withTx(async (c) => {
      await antes(c);
      expect(await e1Viva(c, M175)).toBe(false);
      expect(await e1Viva(c, E1_MIGS[0])).toBe(true); // 130000
      await aplicarArquivo(c, MIG);
      expect(await e1Viva(c, M175)).toBe(true);
      expect(await e1Viva(c, E1_MIGS[0])).toBe(true); // o md5 de `_e1_destrinchar` agora é o da 175000: aceito como sucessor
      expect(await e1Viva(c, E1_MIGS[4])).toBe(true); // 170000 (sentinela `_e1_correcao_rodar`, não redefinida)
      expect(md5E1Sucessor(SIG_DESTR, ANTES[SIG_DESTR])).toEqual([ANTES[SIG_DESTR], E1_MD5["175000"][SIG_DESTR].depois]);
      // a cadeia segue: a 176000 (D2) redefine a `_e1_correcao_card` de novo (passo 7 nos tamanhos) = mais um degrau
      expect(md5E1Sucessor(SIG_CARD, ANTES[SIG_CARD])).toEqual([ANTES[SIG_CARD], E1_MD5["175000"][SIG_CARD].depois, ...(E1_MD5["176000"]?.[SIG_CARD] ? [E1_MD5["176000"][SIG_CARD].depois] : [])]);
      await aplicarArquivo(c, DOWN);
      expect(await e1Viva(c, M175)).toBe(false);
      expect(await e1Viva(c, E1_MIGS[0])).toBe(true);
    });
  });

  it("trava: a ida toma AccessExclusive só em modelo_grades e plan_tecido_variantes (ADD COLUMN) e ShareRowExclusive (CREATE TRIGGER); nada em auth/storage/realtime; a 2ª ida não toma trava de tabela nenhuma", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string; kind: string | null };
      const b = new PgClient({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      // vistas de FORA (2ª sessão) e só a DIFERENÇA que o aplicarArquivo pegou (os ganchos *_TXN já seguram travas próprias desde o começo da txn)
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode, c.relkind AS kind FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      try {
        const a1 = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        const novas = (await travas()).filter((t) => !a1.has(chave(t)));
        expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
        const tabelas = novas.filter((t) => t.nsp === "public" && t.kind === "r");
        expect(new Set(tabelas.filter((t) => t.mode === "AccessExclusiveLock").map((t) => t.rel))).toEqual(new Set(["modelo_grades", "plan_tecido_variantes"]));
        expect(new Set(tabelas.filter((t) => t.mode === "ShareRowExclusiveLock").map((t) => t.rel))).toEqual(new Set(["modelo_grades"])); // o CREATE TRIGGER
        // a 2ª ida (tudo já no lugar) não pede AccessExclusive/ShareRowExclusive de tabela nenhuma de novo
        const a2 = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        const novas2 = (await travas()).filter((t) => !a2.has(chave(t)) && t.nsp === "public" && t.kind === "r");
        expect(novas2.filter((t) => ["AccessExclusiveLock", "ShareRowExclusiveLock", "ExclusiveLock", "ShareLock", "ShareUpdateExclusiveLock"].includes(t.mode))).toEqual([]);
      } finally {
        await b.end();
      }
    });
  });

  it("idempotente: 2ª ida = mesmos md5, mesmas colunas, 1 gatilho, 1 assinatura por nome; a ida é ASCII e a pós-condição confere o DEPOIS", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      for (const f of [MIG, DOWN, DOWN_DROP]) expect(ASCII.test(readFileSync(ROOT + f, "utf8")), f).toBe(true);
      const base = await qtdFuncoesPublic(c);
      await aplicarArquivo(c, MIG);
      expect(await qtdFuncoesPublic(c)).toBe(base + 6);
      const m1: Record<string, string | null> = {};
      for (const s of [...NOVAS, ...REDEF]) m1[s] = await md5Fn(c, s);
      await aplicarArquivo(c, MIG);
      for (const s of [...NOVAS, ...REDEF]) expect(await md5Fn(c, s), s).toBe(m1[s]);
      expect(await qtdFuncoesPublic(c)).toBe(base + 6);
      for (const t of TABELAS) expect(await colunas(c, t)).toHaveLength(4);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass", [TRG])).n).toBe(1);
    });
  });

  it("guarda da ida (e1b7_dep): dependência com outro texto, redefinida com texto alheio, estado misto (5 de 6 novas) e colunas pela metade → P0001 e NADA muda", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      const defDe = async (sig: string) => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      // (1) dependência mexida
      const SIG_PESOS = "public._e1_pesos(jsonb,text[],text)";
      const defPesos = await defDe(SIG_PESOS);
      await c.query(defPesos.replace("AS $function$", "AS $function$ /* alterado por outra frente */"));
      const f1 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f1?.code).toBe("P0001");
      expect(f1?.msg).toMatch(/e1b7_dep: public\._e1_pesos/);
      expect(await existeFn(c, SIG_ACEITA)).toBe(false);
      expect(await colunas(c, "modelo_grades")).toEqual([]);
      await c.query(defPesos);
      // (2) uma das 4 redefinidas com texto que não é nem o ANTES nem o DEPOIS
      const defDist = await defDe(SIG_DIST);
      await c.query(defDist.replace("AS $function$", "AS $function$ /* alterado */"));
      const f2 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f2?.msg).toMatch(/e1b7_dep: public\._e1_dist_refazer.*nao e o ANTES nem o DEPOIS/);
      expect(await md5Fn(c, SIG_DESTR)).toBe(ANTES[SIG_DESTR]); // nada mudou
      await c.query(defDist);
      // (3) estado misto: aplica e derruba UMA das novas
      await aplicarArquivo(c, MIG);
      await c.query("DROP FUNCTION public._e1_sobra(integer,jsonb,text[],text)");
      const f3 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f3?.msg).toMatch(/e1b7_dep: estado misto/);
    });
    await withTx(async (c) => {
      await antes(c);
      // (4) colunas pela metade (so as de modelo_grades): recusa
      await c.query("ALTER TABLE public.modelo_grades ADD COLUMN grade_total_em timestamptz");
      const f4 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f4?.msg).toMatch(/e1b7_dep: so 1 das 8 colunas/);
    });
    await withTx(async (c) => {
      await antes(c);
      // (5) as 8 colunas, uma com tipo errado: recusa
      await aplicarArquivo(c, MIG);
      await c.query("ALTER TABLE public.plan_tecido_variantes DROP COLUMN grade_total_por");
      await c.query("ALTER TABLE public.plan_tecido_variantes ADD COLUMN grade_total_por text");
      const f5 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f5?.code).toBe("P0001");
    });
  });

  it("_down: devolve os 4 ANTES, DROPa as 5 novas, NEUTRALIZA o gatilho (liga/segue, colunas ficam); idempotente; o gatilho neutro não carimba nem limpa", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      const base = await qtdFuncoesPublic(c);
      await aplicarArquivo(c, MIG);
      await aplicarArquivo(c, DOWN);
      for (const s of REDEF) expect(await md5Fn(c, s), s).toBe(ANTES[s]);
      for (const s of [SIG_MR, SIG_RED, SIG_SOBRA, SIG_ACEITA, SIG_AUTOR]) expect(await existeFn(c, s), s).toBe(false);
      expect(await existeFn(c, SIG_MARCAS)).toBe(true);
      expect(await qtdFuncoesPublic(c)).toBe(base + 1); // só a função do gatilho (neutra) fica
      expect(await gatilhoExiste(c)).toBe(true);
      for (const t of TABELAS) expect(await colunas(c, t)).toHaveLength(4); // as colunas FICAM
      expect(await md5Fn(c, SIG_MARCAS)).not.toBe(E1_MD5["175000"][SIG_MARCAS].depois);
      // neutro: não carimba, não limpa
      const m = await novoCard(c);
      await comoUsuario(c, A);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{}'::jsonb, 74)`, [m]);
      expect(await linha(c, m, 1)).toMatchObject({ grade_total_por: null, grade_total_em: null });
      await semJwt(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_por = $2, sobra_confirmada_em = now() WHERE modelo_id = $1`, [m, A]));
      await c.query(`UPDATE public.modelo_grades SET grade_total = 75 WHERE modelo_id = $1`, [m]);
      expect((await linha(c, m, 1)).sobra_confirmada_em).not.toBeNull();
      await aplicarArquivo(c, DOWN); // idempotente
      expect(await qtdFuncoesPublic(c)).toBe(base + 1);
      // a ida volta a funcionar depois do _down
      await aplicarArquivo(c, MIG);
      for (const s of [...NOVAS, ...REDEF]) expect(await md5Fn(c, s), s).toBe(E1_MD5["175000"][s].depois);
      expect(await qtdFuncoesPublic(c)).toBe(base + 6);
    });
  });

  it("_down: recusa (e1b7_down) texto alheio numa redefinida e QUALQUER outra função que ainda use as novas (LIFO com a 176000/180000); nada muda", async () => {
    await withTx(async (c) => {
      await antes(c);
      await aplicarArquivo(c, MIG);
      // uma função de OUTRA frente que usa a conta nova (como a 176000 vai usar)
      await c.query(`CREATE FUNCTION public._itest_e1d1_usa() RETURNS boolean LANGUAGE sql AS $$ SELECT public._e1_sobra_aceita('{}'::jsonb, 5, '{}'::jsonb, NULL, NULL) $$`);
      const f = await tenta(c, () => aplicarArquivo(c, DOWN));
      expect(f?.code).toBe("P0001");
      expect(f?.msg).toMatch(/e1b7_down: ainda usam as funcoes da 175000: _itest_e1d1_usa/);
      expect(await md5Fn(c, SIG_DESTR)).toBe(E1_MD5["175000"][SIG_DESTR].depois); // nada foi desfeito
      await c.query("DROP FUNCTION public._itest_e1d1_usa()");
      // texto alheio
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_CARD])).d;
      await c.query(def.replace("AS $function$", "AS $function$ /* alterado por outra frente */"));
      const f2 = await tenta(c, () => aplicarArquivo(c, DOWN));
      expect(f2?.msg).toMatch(/e1b7_down: public\._e1_correcao_card.*texto inesperado/);
      await c.query(def);
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_CARD)).toBe(ANTES[SIG_CARD]);
    });
  });

  it("_down_drop: remove gatilho, função e as 8 colunas; recusa sem o _down antes, com função que ainda cita as colunas, e com dado nas colunas sem a GUC de confirmação", async (ctx) => {
    if (ENSAIO) ctx.skip(MOTIVO_ENSAIO);
    await withTx(async (c) => {
      await antes(c);
      await aplicarArquivo(c, MIG);
      const f0 = await tenta(c, () => aplicarArquivo(c, DOWN_DROP)); // sem o _down antes
      expect(f0?.msg).toMatch(/e1b7_down_drop: rode o 20261231175000_e1_sobra_regra_down antes/);
      await aplicarArquivo(c, DOWN);
      // outra função que cita as colunas
      await c.query(`CREATE FUNCTION public._itest_e1d1_cita() RETURNS int LANGUAGE sql AS $$ SELECT count(*)::int FROM public.modelo_grades WHERE sobra_confirmada_em IS NOT NULL $$`);
      const f1 = await tenta(c, () => aplicarArquivo(c, DOWN_DROP));
      expect(f1?.msg).toMatch(/e1b7_down_drop: ainda usam as colunas: _itest_e1d1_cita/);
      await c.query("DROP FUNCTION public._itest_e1d1_cita()");
      // dado nas colunas: sem a GUC recusa
      const m = await novoCard(c);
      await semeia(c, m, [{ v: 1, g: G7272, t: 74 }]);
      await marca(c, m, 1);
      const f2 = await tenta(c, () => aplicarArquivo(c, DOWN_DROP));
      expect(f2?.code).toBe("P0001");
      expect(f2?.msg).toMatch(/^confirmacao_ausente/);
      expect(await gatilhoExiste(c)).toBe(true);
      expect(await colunas(c, "modelo_grades")).toHaveLength(4);
      await c.query("SET LOCAL app.confirmo_apagar_sobra_autoria = 'sim'");
      await aplicarArquivo(c, DOWN_DROP);
      expect(await gatilhoExiste(c)).toBe(false);
      expect(await existeFn(c, SIG_MARCAS)).toBe(false);
      for (const t of TABELAS) expect(await colunas(c, t), t).toEqual([]);
      await aplicarArquivo(c, DOWN_DROP); // idempotente (IF EXISTS)
      // e a ida volta a funcionar do zero
      await aplicarArquivo(c, MIG);
      for (const t of TABELAS) expect(await colunas(c, t)).toHaveLength(4);
      expect(await gatilhoExiste(c)).toBe(true);
    });
  });
});

// ───────────────────────────────────────────── helpers de vaga (plano) ─────────────────────────────────────────────
async function falhaSemGuc(c: Client): Promise<Falha> {
  await c.query("SELECT set_config('app.confirmo_autor_total', '', true)");
  return tenta(c, () => c.query("SELECT public._e1_autor_preencher_rodar()"));
}
/** vaga COM card + derivação (a cópia do plano do card). */
async function vaga(c: Client, m: string): Promise<{ col: string; slot: string }> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1d1_vaga");
    const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1D1 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const slot = await slotEm(c, col, m);
    await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
    await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
    await c.query("RELEASE SAVEPOINT e1d1_vaga");
    return { col, slot };
  });
}
async function slotEm(c: Client, col: string, modelo: string | null): Promise<string> {
  const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col])).id;
  const sub = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
  const lin = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
  return (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id) VALUES ($1, $2, 0, 'vaga E1D1', $3) RETURNING id`, [T, lin, modelo])).id;
}
/** vaga SEM card, com 1 variante do Tecido 1 (a cor `vt`) e total 5. */
async function vagaSemCard(c: Client, vt: string): Promise<{ slot: string }> {
  return semJwt(c, async () => {
    const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1D1 col ${Math.random().toString(36).slice(2, 8)}`])).id;
    const slot = await slotEm(c, col, null);
    const art = (await um<{ a: string }>(c, `SELECT artigo_id AS a FROM public.variantes_tecido WHERE id = $1`, [vt])).a;
    const mat = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'tecido', 1, 1, 0, 0) RETURNING id`, [T, slot, art])).id;
    await c.query(`INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, grades, grade_total) VALUES ($1, $2, $3, 1, '{}'::jsonb, 5)`, [T, mat, vt]);
    return { slot };
  });
}
async function variantePlano(c: Client, slot: string, vt: string): Promise<{ grade_total_por: string | null; grade_total_em: Date | null }> {
  return um(c, `SELECT pv.grade_total_por, pv.grade_total_em FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id AND pm.tipo = 'tecido' AND pm.numero = 1
                 WHERE pm.slot_id = $1 AND pv.variante_tecido_id = $2`, [slot, vt]);
}
