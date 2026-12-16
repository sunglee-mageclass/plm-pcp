// E1 — grade única do card, T6 (BANCO, o ÚLTIMO do kit): migration 20261231180000_e1_trava (+ `_down` e `_down_drop` em supabase/rollback/) = a TRAVA, REGERADA no DELTA DA SOBRA (16/dez, D3, §13.2) por cima da 175000 + 176000:
//   • FUNÇÃO public.fn_modelo_grade_fecha() (gatilho; DEFINER, search_path=public, EXECUTE só service_role) — grade_total (NULL = 0) = Σ dos tamanhos de `grades` passa; senão SÓ passa a sobra pela proporção CONFIRMADA
//     (card interno + sobra_confirmada_em + tamanhos = a conta nova e 0 < total − Σ < S: `_e1_sobra_aceita`); forma de sobra SEM a marca → P0001 `sobra_nao_confirmada: v% total % sobra %`; o resto → P0001 `grade_nao_fecha: v% total % soma %`;
//   • GATILHO trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em em modelo_grades (aac = depois do trg_aab_custo_fechado e do trg_aabz_grade_marcas, o das marcas da 175000);
//   • ÍNDICE UNIQUE modelo_tecidos_modelo_tipo_numero_uq (modelo_id, tipo, numero) em modelo_tecidos.
// A guarda da ida recusa (`correcao_pendente: N linhas` — a sobra confirmada VÁLIDA não conta — / `bloco_duplicado: N grupos`) se a grade ainda está incoerente ou há bloco repetido; a volta (`_down`, o FREIO) SÓ NEUTRALIZA a função — nenhuma trava de tabela;
// o gatilho e o índice FICAM (Ruling 46: nunca DROP TRIGGER/DROP INDEX no `_down`); o `_down_drop` (horário calmo) apaga o índice, o gatilho e a função. A ida é aplicada DENTRO da txn pelo harness (aplicaE1/aplicarArquivo: sem BEGIN/COMMIT, NUNCA \\i), SÓ na cópia local.
//
// ESTADO CONTROLADO: cada caso começa por `prepara` (voltaE1SePreciso(c,"176000") tira SÓ a 180000 se o gancho E1_TRAVA_TXN=1 a ligou — função neutra, gatilho e índice ficam; o `prepara` solta o índice na txn — e aplicaE1(c,"176000") deixa a
// 130000…176000 vivas: a 175000 (colunas de marca, `_e1_sobra_aceita`, gatilho das marcas) e a 176000 (o gravador com confirmação) são o que a trava lê), então vale ligado ou desligado o gancho. `ligaTrava` faz o que o kit faz: a correção T5
// com a lista INTEIRA de elegíveis da cópia + a MARIENE (simula a correção do dono, D5) + a 180000 (com o gancho ligado a cópia já vem coerente e a "rápida" basta). Os casos que dependem do retrato CRU da cópia (119 linhas incoerentes + a MARIENE) pulam com o gancho (`skipIf(HOOK)`).
// SOBRA CONFIRMADA: os casos de INSERT/UPDATE direto rodam SEM JWT (o caminho do kit/psql): com `auth.uid()` o gatilho das marcas (aabz) IGNORA marca vinda na linha (só o servidor grava marca), então o aac nunca a veria; a semente de linha com sobra vem DEPOIS de
// `e1CoerenteParaTrava` (ele conserta TODA linha total ≠ Σ — também a sobra — sob session_replication_role = replica).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, e1Viva, e1CoerenteParaTrava, e1SomaSql, E1_INCOERENTE_SQL, E1_MARIENE } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const HOOK = process.env.E1_TRAVA_TXN === "1";
const M180 = E1_MIGS.find((m) => m.id === "180000")!; // por id (a 175000/176000 do delta da sobra entram ANTES dela em E1_MIGS: o índice mudou)
const MIG = M180.mig;
const DOWN = M180.down;
const DOWN_DROP = "supabase/rollback/20261231180000_e1_trava_down_drop.sql";
const SIG_FN = "public.fn_modelo_grade_fecha()";
const TRG = "trg_aac_grade_fecha";
const IDX = "modelo_tecidos_modelo_tipo_numero_uq";
const ACL_INTERNA = ["postgres=X/postgres", "service_role=X/postgres"];
const ASCII = /^[\x00-\x7F]*$/;
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const depois = () => E1_MD5["180000"]?.[SIG_FN]?.depois as string;

const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const temGatilho = async (c: PgClient): Promise<boolean> =>
  (await um<{ e: boolean }>(c, "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass AND NOT tgisinternal) AS e", [TRG])).e;
const temIndice = async (c: PgClient): Promise<boolean> => (await um<{ e: boolean }>(c, "SELECT to_regclass('public.' || $1) IS NOT NULL AS e", [IDX])).e;
const prosrc = async (c: PgClient): Promise<string | null> => (await um<{ s: string | null }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_FN])).s;
const nIncoerentes = async (c: PgClient): Promise<number> => Number((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelo_grades g WHERE ${E1_INCOERENTE_SQL}`)).n);
const nBlocosRepetidos = async (c: PgClient): Promise<number> =>
  Number((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id IS NOT NULL GROUP BY modelo_id, tipo, numero HAVING count(*) > 1) d")).n);

type Falha = { code: string; msg: string } | null;
/** Roda `fn` num SAVEPOINT; devolve o erro (código + mensagem) ou null. A txn do teste segue usável. */
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1b6_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1b6_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1b6_t");
    await c.query("RELEASE SAVEPOINT e1b6_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
/** Roda `fn` num SAVEPOINT que SEMPRE volta (a mudança de estado do caso não vaza para o seguinte). */
async function noSavepoint<R>(c: PgClient, fn: () => Promise<R>): Promise<R> {
  await c.query("SAVEPOINT e1b6_s");
  try {
    return await fn();
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT e1b6_s");
    await c.query("RELEASE SAVEPOINT e1b6_s");
  }
}

/** Estado de ANTES da trava, controlado: a 180000 fora (se o gancho a ligou, a volta a deixa a função NEUTRA com o gatilho e o ÍNDICE vivos — o `_down` não os toca) e a 130000…176000 vivas (a 175000 + a 176000 NÃO saem: são
 *  o que a trava lê); o índice é solto NESTA txn (no-op sem o gancho) para os casos poderem semear bloco repetido como o legado de antes da trava. */
async function prepara(c: PgClient): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await voltaE1SePreciso(c, "176000");
  await aplicaE1(c, "176000");
  await c.query(`DROP INDEX IF EXISTS public.${IDX}`);
}
/** O que o kit faz: correção T5 (lista inteira) + a MARIENE + a 180000. Com o gancho ligado a cópia já vem coerente: a "rápida" basta (e a T5 cheia sobre dado já remendado é outro assunto). */
async function ligaTrava(c: PgClient, modo: "rapida" | "cheia" = HOOK ? "rapida" : "cheia"): Promise<void> {
  await e1CoerenteParaTrava(c, modo);
  await aplicarArquivo(c, MIG);
}

// ───────────────────────────────────────────── card sintético (Loja Teste) ─────────────────────────────────────────────
type CardOpts = { fechado?: boolean; enviadoCad?: boolean; oc?: boolean; prop?: unknown; origem?: "interno" | "revenda" | "importado" };
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b6_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo, enviado_cad, custo_fechado_em, custo_fechado_por_nome)
         VALUES ($1, $2, $8, $6, $7::jsonb, 'letra', $3, $4, $5) RETURNING id`,
        [T, `ITEST-E1B6 ${Math.random().toString(36).slice(2, 8)}`, o.enviadoCad ?? false, o.fechado ? new Date().toISOString() : null, o.fechado ? "teste" : null, o.oc ?? false, J(o.prop ?? {}), o.origem ?? "interno"],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1b6_card");
    return id;
  });
}
const GRADE_6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 }; // S = 9
const G7272 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 (ou 75…80) em 1-2-3-3: k = 8, Σ 72, sobra de 2 a 8
const G7274 = { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }; // o maior resto de 74 (Σ 74)
/** a grade de tamanhos da Loja Teste FIXA (a conta única lê tenant_config.tamanhos_grade) */
const fixaTamanhos = (c: PgClient) => semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE_6)]));
/** artigo + cores + variantes de tecido ("vA", "vB"...) — como postgres, sem JWT */
async function fixtureTecido(c: PgClient, nomes: string[]): Promise<{ art: string; vt: Record<string, string> }> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1B6 ${Math.random().toString(36).slice(2, 6)}`]);
    const vt: Record<string, string> = {};
    for (const n of nomes) {
      const cor = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B6 cor ${n} ${Math.random().toString(36).slice(2, 6)}`]);
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, n, cor]);
    }
    return { art, vt };
  });
}
/** Tecido 1 do BOM com as variantes nas `ordem`s dadas ([nome, ordem]) */
async function tecido1(c: PgClient, m: string, fx: { art: string; vt: Record<string, string> }, vars: [string, number][]): Promise<void> {
  await semJwt(c, async () => {
    const mt = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [m, fx.art])).id;
    for (const [n, ordem] of vars) await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, $3, 1)`, [mt, fx.vt[n], ordem]);
  });
}
const gradesDe = async (c: PgClient, m: string) =>
  (await c.query(`SELECT variante_numero AS v, grade_total AS t, (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(grades)) AS s, grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m])).rows.map((r) => ({ v: r.v as number, t: r.t as number | null, s: Number(r.s), p: r.p as Record<string, number> | null }));

/** INSERT direto em modelo_grades (como postgres, sem JWT): é assim que nasce a linha "legada" (trava desligada) ou a que a trava recusa (ligada). */
// SEM `semJwt` em volta: numa txn abortada o `finally` dele (set_config) dá 25P02 e MASCARA o erro real que o caso quer ver; estes casos nunca têm claims (o único que tem usa c.query direto).
const insereGrade = (c: PgClient, m: string, v: number, g: unknown, total: number | null) =>
  c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, $3::jsonb, $4)`, [m, v, J(g), total]);
const insereBloco = (c: PgClient, m: string | null, tipo: string, numero: number) =>
  c.query(`INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, $3, 1, 0)`, [m, numero, tipo]);

describe.skipIf(!RODA)("E1 T6 — trava total = soma em modelo_grades + unicidade do bloco em modelo_tecidos (20261231180000)", () => {
  // ───────────────────────────────────────────── 1) a ida: objetos, ACL, soma, idempotência ─────────────────────────────────────────────
  it("a ida (depois da correção T5 e da MARIENE): função/gatilho/índice no registro, ACL só service_role, DEFINER, a soma do gatilho = a do helper; 2ª ida não muda nada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await ligaTrava(c);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await e1Viva(c, M180)).toBe(true);
      const f = await um<{ acl: string[]; sd: boolean; cfg: string[]; ret: string; vol: string }>(
        c,
        `SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl, p.prosecdef AS sd, p.proconfig AS cfg, p.prorettype::regtype::text AS ret, p.provolatile AS vol
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG_FN],
      );
      expect(f).toEqual({ acl: ACL_INTERNA, sd: true, cfg: ["search_path=public"], ret: "trigger", vol: "v" });
      for (const role of ["anon", "authenticated"]) expect((await um<{ x: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS x", [role, SIG_FN])).x, role).toBe(false);
      expect((await um<{ x: boolean }>(c, "SELECT has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS x", [SIG_FN])).x).toBe(true);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_modelo_grade_fecha'")).n).toBe(1);
      // a MESMA conta nos dois lados (helper de teste × corpo do gatilho)
      expect((await prosrc(c))!.includes(`v_soma := CASE WHEN jsonb_typeof(NEW.grades) = 'object' THEN ${e1SomaSql("NEW.grades")} ELSE 0 END;`)).toBe(true);
      // o gatilho: BEFORE, FOR EACH ROW, INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em (a coluna da confirmação: tirar a marca de uma linha com sobra é recusado); habilitado
      const g = await um<{ def: string; en: string; tipo: number; cols: string[] }>(
        c,
        `SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') AS def, t.tgenabled AS en, t.tgtype::int AS tipo,
                ARRAY(SELECT a.attname::text FROM unnest(t.tgattr) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k ORDER BY a.attname) AS cols
           FROM pg_trigger t WHERE t.tgname = $1 AND t.tgrelid = 'public.modelo_grades'::regclass`,
        [TRG],
      );
      expect(g.def).toBe("CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()");
      expect(g.en).toBe("O");
      expect(g.tipo & 1, "ROW").toBe(1);
      expect(g.tipo & 2, "BEFORE").toBe(2);
      expect(g.cols).toEqual(["grade_total", "grades", "sobra_confirmada_em"]);
      // aac vem DEPOIS do aab (custo fechado: 42501 antes de qualquer P0001) e do aabz (as marcas da 175000: limpa a confirmação ANTES de a trava conferir) entre os BEFORE ROW (a ordem dos gatilhos é a alfabética)
      const antes = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND NOT tgisinternal AND (tgtype & 3) = 3 ORDER BY tgname`)).rows.map((r) => r.tgname);
      expect(antes).toEqual(expect.arrayContaining(["trg_aab_custo_fechado", "trg_aabz_grade_marcas", TRG]));
      expect(antes.indexOf("trg_aab_custo_fechado")).toBeLessThan(antes.indexOf("trg_aabz_grade_marcas"));
      expect(antes.indexOf("trg_aabz_grade_marcas")).toBeLessThan(antes.indexOf(TRG));
      // o índice: único, válido, (modelo_id, tipo, numero) nesta ordem, em modelo_tecidos
      const i = await um<{ oid: string; unq: boolean; val: boolean; tab: string; cols: string[] }>(
        c,
        `SELECT i.indexrelid::int::text AS oid, i.indisunique AS unq, i.indisvalid AS val, i.indrelid::regclass::text AS tab,
                ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.n ORDER BY k.o) AS cols
           FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || $1)`,
        [IDX],
      );
      expect({ unq: i.unq, val: i.val, tab: i.tab, cols: i.cols }).toEqual({ unq: true, val: true, tab: "modelo_tecidos", cols: ["modelo_id", "tipo", "numero"] });
      // 2ª ida: nada muda (mesmo md5, mesmo gatilho, mesmo índice — nenhum DDL)
      const oidGatilho = (await um<{ o: string }>(c, "SELECT oid::int::text AS o FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass", [TRG])).o;
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect((await um<{ o: string }>(c, "SELECT oid::int::text AS o FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.modelo_grades'::regclass", [TRG])).o).toBe(oidGatilho);
      expect((await um<{ o: string }>(c, "SELECT to_regclass('public.' || $1)::oid::int::text AS o", [IDX])).o).toBe(i.oid);
      expect(await nIncoerentes(c)).toBe(0);
      // a v1 (só total = soma, md5 3b648242…) NUNCA saiu de uma txn de teste: o arquivo só aceita ausente | NEUTRA | DEPOIS v2, e todo o texto é ASCII
      const sql = readFileSync(fileURLToPath(new URL("../../" + MIG, import.meta.url)), "utf8");
      expect(sql).not.toContain("3b64824284612476f0666f186fbca320");
      expect(sql).toContain(`v NOT IN ('${depois()}', '722e9a3f129aec2d6ecdf2b2c45bc8b0')`);
      expect(ASCII.test(sql)).toBe(true);
    });
  });

  // ───────────────────────────────────────────── 2) o gatilho: o que passa e o que recusa ─────────────────────────────────────────────
  it("INSERT incoerente → P0001 grade_nao_fecha; coerente passa; UPDATE só de grades_programada passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await ligaTrava(c);
      // recusa: o texto é o do gravador único, ASCII, P0001
      const f = await tenta(c, () => insereGrade(c, m, 1, { "34|PPP": 5, "36|PP": 5 }, 11));
      expect(f?.code).toBe("P0001");
      expect(f?.msg).toBe("grade_nao_fecha: v1 total 11 soma 10");
      expect(ASCII.test(f!.msg)).toBe(true);
      // as formas do defeito de hoje: G1 (ambos > 0), G2 (total 0 com tamanhos), G3 (total > 0 sem tamanhos), NULL com tamanhos
      expect((await tenta(c, () => insereGrade(c, m, 2, { "34|PPP": 3 }, 0)))?.msg).toBe("grade_nao_fecha: v2 total 0 soma 3");
      expect((await tenta(c, () => insereGrade(c, m, 3, {}, 7)))?.msg).toBe("grade_nao_fecha: v3 total 7 soma 0");
      expect((await tenta(c, () => insereGrade(c, m, 4, { "34|PPP": 3 }, null)))?.msg).toBe("grade_nao_fecha: v4 total 0 soma 3");
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_grades WHERE modelo_id = $1", [m])).n).toBe(0); // nenhuma das recusadas gravou
      // passam: coerente; 0 = 0 (com e sem tamanhos zerados); NULL = 0 sem tamanhos
      expect(await tenta(c, () => insereGrade(c, m, 1, { "34|PPP": 5, "36|PP": 5 }, 10))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 2, { "34|PPP": 0 }, 0))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 3, {}, null))).toBeNull();
      // a conta é a do gravador único: texto numérico conta, negativo = 0, arredonda por valor; grades que não é objeto = 0 (nunca um 22023 cru)
      expect(await tenta(c, () => insereGrade(c, m, 5, { "34|PPP": "5", "36|PP": 2 }, 7))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 6, { "34|PPP": -3, "36|PP": 4 }, 4))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 7, { "34|PPP": 1.4, "36|PP": 1.4 }, 2))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 8, [], 0))).toBeNull();
      expect((await tenta(c, () => insereGrade(c, m, 9, [], 3)))?.msg).toBe("grade_nao_fecha: v9 total 3 soma 0");
      // UPDATE só de grades_programada NÃO dispara (o gatilho é OF grades, grade_total): nem em linha legada incoerente
      await c.query(`ALTER TABLE public.modelo_grades DISABLE TRIGGER ${TRG}`);
      await insereGrade(c, m, 10, { "34|PPP": 9 }, 4); // legada: total ≠ soma
      await c.query(`ALTER TABLE public.modelo_grades ENABLE TRIGGER ${TRG}`);
      expect(await nIncoerentes(c)).toBeGreaterThanOrEqual(1);
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grades_programada = '{"34|PPP": 9}'::jsonb WHERE modelo_id = $1 AND variante_numero = 10`, [m]))).toBeNull();
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET created_at = now() WHERE modelo_id = $1 AND variante_numero = 10`, [m]))).toBeNull();
      // mas tocar grades/grade_total (mesmo sem mudar o valor) confere de novo — a linha legada incoerente é recusada
      expect((await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = grade_total WHERE modelo_id = $1 AND variante_numero = 10`, [m])))?.msg).toBe("grade_nao_fecha: v10 total 4 soma 9");
      // UPDATE que conserta passa; UPDATE que estraga é recusado e a linha não muda
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = 9 WHERE modelo_id = $1 AND variante_numero = 10`, [m]))).toBeNull();
      expect((await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grades = '{"34|PPP": 1}'::jsonb WHERE modelo_id = $1 AND variante_numero = 10`, [m])))?.code).toBe("P0001");
      expect((await um<{ t: number }>(c, "SELECT grade_total AS t FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 10", [m])).t).toBe(9);
    });
  });

  it("ordem dos gatilhos: card de custo FECHADO continua dando 42501 (aab) antes de qualquer P0001 (aac); gravador único sob a trava; o gatilho vale para o usuário", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { fechado: true });
      await ligaTrava(c);
      await comoUsuario(c);
      const f = await tenta(c, () => c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"34|PPP": 5}'::jsonb, 99)`, [m]));
      expect(f?.code).toBe("42501"); // o custo fechado barra ANTES da trava (aab < aac)
      // sem custo fechado, o mesmo usuário recebe o P0001 da trava
      const m2 = await novoCard(c);
      const f2 = await tenta(c, () => c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"34|PPP": 5}'::jsonb, 99)`, [m2]));
      expect(f2?.code).toBe("P0001");
      expect(f2?.msg).toBe("grade_nao_fecha: v1 total 99 soma 5");
      // o gravador único (a conta que o gatilho espelha) passa sob a trava: 'pc_vale' refaz os tamanhos e o total fecha
      await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"])]));
      await semJwt(c, () => c.query(`UPDATE public.modelos SET proporcoes = $2::jsonb WHERE id = $1`, [m2, JSON.stringify({ "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 })]));
      const r = await semJwt(c, () => um<{ r: unknown }>(c, `SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'pc_vale') AS r`, [m2, JSON.stringify([{ variante_numero: 1, grade_total: 10 }])]));
      expect(r).toBeTruthy();
      const g = await um<{ t: number; s: number }>(c, "SELECT grade_total AS t, (SELECT sum(value::int) FROM jsonb_each_text(grades)) AS s FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 1", [m2]);
      expect([g.t, Number(g.s)]).toEqual([10, 10]);
    });
  });

  // ───────────────────────────────────────────── 3) a guarda da ida ─────────────────────────────────────────────
  it("ida recusa com linha incoerente (sem correção) → correcao_pendente; e com bloco repetido → bloco_duplicado; nada muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await e1CoerenteParaTrava(c, "rapida"); // a cópia coerente: o que sobra é só o que o teste planta (contagem exata)
      const m = await novoCard(c);
      await insereGrade(c, m, 1, { "34|PPP": 5 }, 9); // trava ainda desligada: passa
      const f = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f?.code).toBe("P0001");
      expect(f?.msg).toMatch(/^correcao_pendente: 1 linhas$/);
      expect(await temIndice(c)).toBe(false);
      expect(await md5Fn(c, SIG_FN)).not.toBe(depois()); // ausente (cópia crua) ou neutra (gancho): nunca o DEPOIS
      // corrigida a linha, o próximo bloqueio é o do bloco repetido
      await semJwt(c, () => c.query("UPDATE public.modelo_grades SET grade_total = 5 WHERE modelo_id = $1", [m]));
      await insereBloco(c, m, "tecido", 1);
      await insereBloco(c, m, "tecido", 1);
      const f2 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f2?.code).toBe("P0001");
      expect(f2?.msg).toMatch(/^bloco_duplicado: 1 grupos$/);
      expect(ASCII.test(f2!.msg)).toBe(true);
      expect(await temIndice(c)).toBe(false);
      // sem o repetido, a ida passa e a trava vale
      await semJwt(c, () => c.query("DELETE FROM public.modelo_tecidos WHERE id = (SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 ORDER BY id DESC LIMIT 1)", [m]));
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await temIndice(c)).toBe(true);
      expect((await tenta(c, () => insereGrade(c, m, 2, { "34|PPP": 5 }, 9)))?.code).toBe("P0001");
    });
  });

  it.skipIf(HOOK)("Passo 0 da T6 na cópia crua: sem correção a ida recusa (>= 119, MARIENE incluída); com a T5 inteira só a BLUSA MARIENE segue incoerente (D5) e a ida recusa com 1; corrigida a MARIENE a ida passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cruas = await nIncoerentes(c);
      expect(cruas).toBeGreaterThanOrEqual(119); // 44 G1 + 44 G2 + 31 G3 do retrato de 15/dez (a MARIENE é uma das 44 G1)
      const f0 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f0?.msg).toBe(`correcao_pendente: ${cruas} linhas`);
      // a T5 inteira (o que o kit roda) — SEM o remendo da MARIENE
      await c.query("SET LOCAL app.confirmo_correcao_grade = 'sim'");
      const linhas = (await c.query("SELECT linha FROM public._e1_correcao_lista() WHERE elegivel ORDER BY linha")).rows.map((r) => r.linha as string);
      const hash = (await um<{ h: string }>(c, "SELECT public._e1_correcao_hash($1::jsonb) AS h", [JSON.stringify(linhas)])).h;
      const r = (await um<{ r: { corrigidos: number; pulados: unknown[] } }>(c, "SELECT public._e1_correcao_rodar($1::jsonb, $2, $3) AS r", [JSON.stringify(linhas), hash, linhas.length])).r;
      await c.query("SELECT set_config('app.confirmo_correcao_grade', '', true)");
      expect(r.pulados).toEqual([]);
      expect(r.corrigidos).toBe(linhas.length);
      expect(linhas.length).toBeGreaterThan(100);
      const resto = (await c.query(`SELECT g.modelo_id, g.variante_numero, g.grade_total FROM public.modelo_grades g WHERE ${E1_INCOERENTE_SQL}`)).rows;
      expect(resto).toEqual([{ modelo_id: E1_MARIENE.modelo, variante_numero: 1, grade_total: 74 }]); // só a BLUSA MARIENE (custo fechado: fora da correção, D5)
      expect(await nBlocosRepetidos(c)).toBe(0);
      const f1 = await tenta(c, () => aplicarArquivo(c, MIG));
      expect(f1?.msg).toBe("correcao_pendente: 1 linhas"); // D5: "a trava só é ligada depois" (o dono corrige a MARIENE)
      // a correção do dono (simulada): a grade certa da MARIENE → a ida passa
      await semJwt(c, () => c.query("UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1 AND variante_numero = 1", [E1_MARIENE.modelo, JSON.stringify(E1_MARIENE.grades)]));
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await nIncoerentes(c)).toBe(0);
    });
  });

  it.skipIf(HOOK)("e1CoerenteParaTrava (cheia) FALHA ALTO: linha incoerente FORA da MARIENE que a correção não alcança (card enviado ao CAD) → erro, nunca remendo calado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { enviadoCad: true }); // enviado_cad = não elegível: a T5 não o toca
      await insereGrade(c, m, 1, { "34|PPP": 5 }, 9);
      await expect(e1CoerenteParaTrava(c, "cheia")).rejects.toThrow(/FORA da BLUSA MARIENE/);
    });
  });

  it("dependências pinadas: outro texto em _e1_grade_gravar (176000) / _e1_sobra_aceita / _e1_tamanhos_loja / fn_e1_grade_marcas (175000) / fn_kanban_regredir_cad_grades / _kanban_regredir_modelo, outra definição do gatilho do kanban ou do gatilho das marcas (aabz), ou função/gatilho/índice nossos com outro texto → e1b6_dep, nada muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await e1CoerenteParaTrava(c, "rapida");
      const mexe = async (sig: string) =>
        semJwt(c, async () => {
          const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
          expect(def).toMatch(/\n\$function\$\s*$/);
          await c.query(def.replace(/\n\$function\$\s*$/, "\n-- e1b6 teste\n$function$"));
        });
      for (const sig of [
        "public._e1_grade_gravar(uuid,jsonb,jsonb,text)",
        "public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)",
        "public._e1_tamanhos_loja(uuid)",
        "public.fn_e1_grade_marcas()",
        "public.fn_kanban_regredir_cad_grades()",
        "public._kanban_regredir_modelo(uuid)",
        "public._e1_correcao_rodar(jsonb,text,integer)",
      ]) {
        const f = await noSavepoint(c, async () => {
          await mexe(sig);
          return tenta(c, () => aplicarArquivo(c, MIG));
        });
        expect(f?.code, sig).toBe("P0001");
        expect(f?.msg, sig).toMatch(/^e1b6_dep: .* com texto inesperado/);
        expect(ASCII.test(f!.msg)).toBe(true);
      }
      const fg = await noSavepoint(c, async () => {
        await semJwt(c, async () => {
          await c.query("DROP TRIGGER trg_kanban_regredir_cad_grades ON public.cad_grades");
          await c.query("CREATE TRIGGER trg_kanban_regredir_cad_grades AFTER UPDATE OF grades_reais, grades_planejadas ON public.cad_grades FOR EACH ROW EXECUTE FUNCTION fn_kanban_regredir_cad_grades()");
        });
        return tenta(c, () => aplicarArquivo(c, MIG));
      });
      expect(fg?.msg).toMatch(/^e1b6_dep: gatilho trg_kanban_regredir_cad_grades com definicao inesperada/);
      // o gatilho das marcas (aabz): outra definição, ou ausente — sem ele uma marca velha seguiria "válida" aos olhos da trava
      const fm = await noSavepoint(c, async () => {
        await semJwt(c, async () => {
          await c.query("DROP TRIGGER trg_aabz_grade_marcas ON public.modelo_grades");
          await c.query("CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total ON public.modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()");
        });
        return tenta(c, () => aplicarArquivo(c, MIG));
      });
      expect(fm?.msg).toMatch(/^e1b6_dep: gatilho trg_aabz_grade_marcas \(as marcas, 175000\) ausente ou com definicao inesperada/);
      const fm2 = await noSavepoint(c, async () => {
        await semJwt(c, () => c.query("DROP TRIGGER trg_aabz_grade_marcas ON public.modelo_grades"));
        return tenta(c, () => aplicarArquivo(c, MIG));
      });
      expect(fm2?.msg).toMatch(/^e1b6_dep: gatilho trg_aabz_grade_marcas \(as marcas, 175000\) ausente ou com definicao inesperada \(ausente\)/);
      const fn = await noSavepoint(c, async () => {
        await semJwt(c, () =>
          c.query(`CREATE OR REPLACE FUNCTION public.fn_modelo_grade_fecha() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; /* outro */ END $f$`),
        );
        return tenta(c, () => aplicarArquivo(c, MIG));
      });
      expect(fn?.msg).toMatch(/^e1b6_dep: public\.fn_modelo_grade_fecha\(\) ja existe com outro texto/);
      const fi = await noSavepoint(c, async () => {
        await semJwt(c, () => c.query(`CREATE INDEX ${IDX} ON public.modelo_tecidos (modelo_id)`));
        return tenta(c, () => aplicarArquivo(c, MIG));
      });
      expect(fi?.msg).toMatch(/^e1b6_dep: indice modelo_tecidos_modelo_tipo_numero_uq ja existe com outra definicao/);
      // o estado voltou ao normal: a ida passa
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
    });
  });

  // ───────────────────────────────────────────── 4) a unicidade do bloco ─────────────────────────────────────────────
  it("UNIQUE: 2º bloco tecido nº1 no mesmo card → 23505; outro tipo / outro nº / outro card / modelo_id NULL passam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const a = await novoCard(c);
      const b = await novoCard(c);
      await ligaTrava(c);
      await insereBloco(c, a, "tecido", 1);
      const f = await tenta(c, () => insereBloco(c, a, "tecido", 1));
      expect(f?.code).toBe("23505");
      expect(f?.msg).toContain(IDX);
      // composta = outro tipo com o mesmo nº, outro nº com o mesmo tipo, outro card com o mesmo bloco
      expect(await tenta(c, () => insereBloco(c, a, "forro", 1))).toBeNull();
      expect(await tenta(c, () => insereBloco(c, a, "tecido", 2))).toBeNull();
      expect(await tenta(c, () => insereBloco(c, b, "tecido", 1))).toBeNull();
      // modelo_id NULL nunca colide (nulos são distintos)
      expect(await tenta(c, () => insereBloco(c, null, "tecido", 1))).toBeNull();
      expect(await tenta(c, () => insereBloco(c, null, "tecido", 1))).toBeNull();
      // UPDATE que colidiria também recusa
      expect((await tenta(c, () => c.query("UPDATE public.modelo_tecidos SET numero = 1 WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 2", [a])))?.code).toBe("23505");
      expect(await nBlocosRepetidos(c)).toBe(0);
    });
  });

  // ───────────────────────────────────────────── 5) a volta ─────────────────────────────────────────────
  it("_down é só o FREIO: neutraliza a função; incoerente passa; o gatilho e o ÍNDICE FICAM (bloco repetido segue 23505); 2×; a ida seguinte confere a grade. _down_drop só depois do _down e apaga índice + gatilho + função", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await ligaTrava(c);
      expect((await tenta(c, () => insereGrade(c, m, 1, { "34|PPP": 5 }, 9)))?.code).toBe("P0001");
      await insereBloco(c, m, "tecido", 1);
      expect((await tenta(c, () => insereBloco(c, m, "tecido", 1)))?.code).toBe("23505");
      // _down_drop com a trava VIVA recusa (a função ainda é o DEPOIS): rode o _down antes
      const fd0 = await noSavepoint(c, () => tenta(c, () => aplicarArquivo(c, DOWN_DROP)));
      expect(fd0?.code).toBe("P0001");
      expect(fd0?.msg).toMatch(/^e1b6_down_drop: rode o 20261231180000_e1_trava_down antes/);
      expect(await temGatilho(c)).toBe(true);
      expect(await temIndice(c)).toBe(true);

      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_FN)).not.toBe(depois());
      expect(await e1Viva(c, M180)).toBe(false);
      const src = (await prosrc(c))!;
      expect(src).toContain("RETURN NEW");
      expect(src).not.toContain("grade_nao_fecha");
      expect(await temGatilho(c)).toBe(true); // nunca DROP TRIGGER no _down
      expect(await temIndice(c)).toBe(true); // nem DROP INDEX: o índice FICA (Ruling 46)
      const acl = await um<{ a: string[] }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [SIG_FN]);
      expect(acl.a).toEqual(ACL_INTERNA);
      // sem a trava de grade: a grade incoerente passa; o bloco repetido CONTINUA recusado (o índice vive)
      expect(await tenta(c, () => insereGrade(c, m, 1, { "34|PPP": 5 }, 9))).toBeNull();
      expect((await tenta(c, () => insereBloco(c, m, "tecido", 1)))?.code).toBe("23505");
      // 2× (idempotente)
      await aplicarArquivo(c, DOWN);
      expect(await temGatilho(c)).toBe(true);
      expect(await temIndice(c)).toBe(true);
      // a ida seguinte (função neutra → o gatilho e o índice já existem) CONFERE a grade antes de religar
      expect((await tenta(c, () => aplicarArquivo(c, MIG)))?.msg).toBe("correcao_pendente: 1 linhas");
      await semJwt(c, () => c.query("UPDATE public.modelo_grades SET grade_total = 5 WHERE modelo_id = $1", [m]));
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await temIndice(c)).toBe(true);
      expect((await tenta(c, () => insereGrade(c, m, 2, { "34|PPP": 5 }, 9)))?.code).toBe("P0001");

      // _down_drop: com índice de OUTRA definição no nome = recusa (e1b6_down_drop), nada muda
      await aplicarArquivo(c, DOWN);
      const fi = await noSavepoint(c, async () => {
        await c.query(`DROP INDEX public.${IDX}`);
        await c.query(`CREATE INDEX ${IDX} ON public.modelo_tecidos (modelo_id)`);
        return tenta(c, () => aplicarArquivo(c, DOWN_DROP));
      });
      expect(fi?.msg).toMatch(/^e1b6_down_drop: indice modelo_tecidos_modelo_tipo_numero_uq com definicao inesperada/);
      // _down_drop depois do _down: índice, gatilho e função SOMEM; 2×
      await aplicarArquivo(c, DOWN_DROP);
      expect(await temIndice(c)).toBe(false);
      expect(await temGatilho(c)).toBe(false);
      expect(await md5Fn(c, SIG_FN)).toBeNull();
      await aplicarArquivo(c, DOWN_DROP);
      expect(await temIndice(c)).toBe(false);
      expect(await temGatilho(c)).toBe(false);
      // sem índice o bloco repetido volta a passar — e a ida confere o bloco repetido (bloco_duplicado) antes de recriar tudo
      expect(await tenta(c, () => insereBloco(c, m, "tecido", 1))).toBeNull();
      expect((await tenta(c, () => aplicarArquivo(c, MIG)))?.msg).toBe("bloco_duplicado: 1 grupos");
      await semJwt(c, () => c.query("DELETE FROM public.modelo_tecidos WHERE id = (SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 ORDER BY id DESC LIMIT 1)", [m]));
      await aplicarArquivo(c, DOWN); // _down depois do _down_drop = função neutra sem gatilho (inofensiva)
      await aplicarArquivo(c, DOWN_DROP);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await temGatilho(c)).toBe(true);
      expect(await temIndice(c)).toBe(true);
    });
  });

  it("_down é instantâneo: a diferença de pg_locks do _down é ZERO em modelo_grades/modelo_tecidos (nenhuma trava de tabela nova, nem AccessExclusive); o _down_drop é que pega as travas de DDL", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await voltaE1SePreciso(c, "176000"); // sem o `prepara`: ele solta o índice (AccessExclusive) e esconderia a medida
      await aplicaE1(c, "176000");
      await e1CoerenteParaTrava(c, "rapida");
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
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
      let novasDown: Trava[] = [];
      let novasDrop: Trava[] = [];
      let seguraDrop: string[] = [];
      try {
        const a0 = new Set((await travas()).map(chave));
        await aplicarArquivo(c, DOWN);
        novasDown = (await travas()).filter((t) => !a0.has(chave(t)));
        const a1 = new Set((await travas()).map(chave));
        await aplicarArquivo(c, DOWN_DROP);
        novasDrop = (await travas()).filter((t) => !a1.has(chave(t)));
        seguraDrop = (await travas()).map(chave);
      } finally {
        await b.end();
      }
      const tabelas = (l: Trava[]) => l.filter((t) => t.nsp === "public" && (t.rel === "modelo_grades" || t.rel === "modelo_tecidos")).map(chave).sort();
      // o _down: NENHUMA trava nova nas duas tabelas (o CREATE OR REPLACE só mexe no catálogo), nada em auth/storage/realtime, nenhuma AccessExclusive em lugar nenhum de public
      expect(tabelas(novasDown)).toEqual([]);
      expect(novasDown.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novasDown.filter((t) => t.nsp === "public" && t.mode !== "AccessShareLock")).toEqual([]);
      // o _down_drop (horário calmo): AccessExclusive nas duas tabelas (DROP INDEX em modelo_tecidos, DROP TRIGGER em modelo_grades)
      // (e o DROP TRIGGER, no Supabase com supautils, prende ainda ~23 tabelas de auth/storage/realtime até o COMMIT — documentado no cabeçalho do _down_drop; por isso horário calmo)
      // DELTA DA SOBRA: a 175000 aplicada NESTA txn (ADD COLUMN) já segura AccessExclusive em modelo_grades — sem a 175000 viva nada a medir por diferença ali —, então a medida de modelo_grades é "a txn SEGURA", a de modelo_tecidos segue "nova"
      expect(tabelas(novasDrop)).toContain("public.modelo_tecidos|AccessExclusiveLock");
      expect(seguraDrop).toContain("public.modelo_grades|AccessExclusiveLock");
      // e o texto do _down NÃO tem DDL de tabela (só CREATE OR REPLACE FUNCTION/REVOKE/GRANT/DO): nada de DROP/ALTER/LOCK/CREATE INDEX fora de comentário e de corpo $…$ — vale com ou sem a 175000 na txn
      const semCorpos = (rel: string) =>
        readFileSync(fileURLToPath(new URL("../../" + rel, import.meta.url)), "utf8")
          .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "")
          .replace(/--[^\n]*/g, "");
      expect(semCorpos(DOWN)).not.toMatch(/\b(DROP|ALTER|LOCK|TRUNCATE|CREATE\s+(UNIQUE\s+)?INDEX|CREATE\s+TRIGGER)\b/i);
      expect(semCorpos(DOWN_DROP)).toMatch(/\bDROP\s+INDEX\b/i);
    });
  });

  it("volta LIFO completa do harness (180000 → 130000) e a ida de novo até a 180000 (aplicaE1 liga a trava só com a grade coerente)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await ligaTrava(c, "rapida");
      expect(await e1Viva(c, M180)).toBe(true);
      await voltaE1SePreciso(c); // LIFO: 180000_down → 176000_down → 175000_down → 170000_down → … → 130000_down (a 180000 v2 cita `_e1_sobra_aceita`: neutra ANTES de a 175000 sair)
      expect(await e1Viva(c, M180)).toBe(false);
      expect(await temGatilho(c)).toBe(true); // neutra, não apagada
      expect(await temIndice(c)).toBe(true); // o `_down` não solta o índice (só o `_down_drop`)
      expect(await md5Fn(c, "public._e1_correcao_rodar(jsonb,text,integer)")).toBeNull();
      expect(await md5Fn(c, "public._e1_destrinchar(integer,jsonb,text[],text)")).toBeNull();
      expect(await md5Fn(c, "public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)")).toBeNull(); // a 175000 saiu
      expect(await md5Fn(c, "public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)")).toBeNull(); // a 176000 saiu
      await aplicaE1(c, "180000");
      expect(await e1Viva(c, M180)).toBe(true);
      expect(await nIncoerentes(c)).toBe(0);
      expect(await temIndice(c)).toBe(true);
    });
  });

  // ───────────────────────────────────────────── 6) as travas da ida ─────────────────────────────────────────────
  it("trava: a diferença de pg_locks da ida é só modelo_grades (ShareRowExclusive) e modelo_tecidos (Share); nada em auth/storage/realtime; escrita concorrente nas 2 tabelas espera (55P03)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await e1CoerenteParaTrava(c, "rapida");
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
      let segura: string[] = [];
      let esperaGrades: string | null = null;
      let esperaBlocos: string | null = null;
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
        segura = (await travas()).map(chave); // o que a txn segura AGORA (vale com ou sem o gancho)
        // a escrita concorrente de OUTRA sessão espera e estoura o lock_timeout (a ida segura a trava até o fim da txn); sempre dentro de BEGIN…ROLLBACK, nada fica gravado
        const tentaOutra = async (sql: string): Promise<string | null> => {
          await b.query("BEGIN");
          try {
            await b.query("SET LOCAL lock_timeout = '300ms'");
            await b.query(sql);
            return null;
          } catch (e) {
            return String((e as { code?: string }).code ?? "");
          } finally {
            await b.query("ROLLBACK");
          }
        };
        esperaGrades = await tentaOutra("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES (NULL, 1, '{}'::jsonb, 0)");
        esperaBlocos = await tentaOutra("INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo) VALUES (NULL, 1, 'tecido')");
      } finally {
        await b.end();
      }
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      const publicas = novas.filter((t) => t.nsp === "public");
      // o que NÃO é AccessShare em public: SÓ as duas tabelas (nem AccessExclusive: nenhuma leitura espera). A guarda de dados só LÊ modelos/tenant_config (AccessShare)
      const fortes = publicas.filter((t) => t.mode !== "AccessShareLock").map(chave).sort();
      const permitidas = ["public.modelo_grades|ShareRowExclusiveLock", "public.modelo_tecidos|ShareLock"];
      // (com o gancho E1_TRAVA_TXN=1 a txn JÁ segura as duas desde a ida do gancho: a diferença é vazia — então vale "nada além delas")
      // DELTA DA SOBRA: a 175000 aplicada NESTA txn (ADD COLUMN) já segura AccessExclusive em modelo_grades, então o ShareRowExclusive da ida não aparece como trava NOVA ali; modelo_tecidos segue medido por diferença.
      expect(fortes.filter((x) => !permitidas.includes(x))).toEqual([]);
      if (!HOOK) expect(fortes).toContain("public.modelo_tecidos|ShareLock"); // (com o gancho a diferença é vazia: a txn já segurava as duas)
      expect(segura).toContain("public.modelo_tecidos|ShareLock");
      expect(segura.some((x) => x === "public.modelo_grades|ShareRowExclusiveLock" || x === "public.modelo_grades|AccessExclusiveLock")).toBe(true);
      // o que a ida PEDE em modelo_grades é SÓ ShareRowExclusive (o texto do arquivo; a medida acima não separa isto da 175000 viva na txn): nunca ACCESS EXCLUSIVE
      const textoIda = readFileSync(fileURLToPath(new URL("../../" + MIG, import.meta.url)), "utf8");
      expect(textoIda).toContain("LOCK TABLE public.modelo_grades IN SHARE ROW EXCLUSIVE MODE;");
      expect(textoIda).toContain("LOCK TABLE public.modelo_tecidos IN SHARE MODE;");
      expect(textoIda).not.toMatch(/ACCESS\s+EXCLUSIVE/i);
      expect(esperaGrades).toBe("55P03");
      expect(esperaBlocos).toBe("55P03");
    });
  });
  // ───────────────────────────────────────────── 7) os gravadores do §10.1 sob a trava VIVA ─────────────────────────────────────────────
  // A suíte inteira com E1_TRAVA_TXN=1 cobre os que gravam INSERT/UPDATE de grade pelos testes de sempre (ver o relatório). Aqui entram os que NENHUM teste existente prova "continua funcionando com a trava
  // viva": os que não podem acionar o gatilho por construção (UPDATE só da Programada, DELETE), o gravador aposentado da simulação e os gravadores E1.
  it("gravadores sem caminho de teste: fn_modelo_grade_programada, _grade_programada_backfill_rodar e _poda_variantes_cad seguem funcionando com a trava VIVA (não acionam o gatilho)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await ligaTrava(c);
      // (1) fn_modelo_grade_programada (gatilho em modelos): Ordem enviada copia grades → grades_programada (UPDATE só da Programada: a trava não dispara)
      const m1 = await novoCard(c);
      await insereGrade(c, m1, 1, { "34|PPP": 4, "36|PP": 6 }, 10);
      await semJwt(c, () => c.query("UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [m1]));
      expect((await gradesDe(c, m1))[0]).toEqual({ v: 1, t: 10, s: 10, p: { "34|PPP": 4, "36|PP": 6 } });
      // (2) _grade_programada_backfill_rodar: card com Ordem e SEM Programada (linha que nasceu depois) recebe a meta
      const m2 = await novoCard(c, { oc: true });
      await insereGrade(c, m2, 1, { "34|PPP": 3 }, 3);
      expect((await gradesDe(c, m2))[0].p).toBeNull();
      await c.query("SET LOCAL app.confirmo_grade_programada_backfill = 'sim'");
      const n = Number((await um<{ n: number }>(c, "SELECT public._grade_programada_backfill_rodar() AS n")).n);
      await c.query("SELECT set_config('app.confirmo_grade_programada_backfill', '', true)");
      expect(n).toBeGreaterThanOrEqual(1);
      expect((await gradesDe(c, m2))[0]).toEqual({ v: 1, t: 3, s: 3, p: { "34|PPP": 3 } });
      // (3) _poda_variantes_cad (DELETE): a variante que não está mais no Tecido 1 do CAD sai de modelo_grades e cad_grades
      const m3 = await novoCard(c);
      const fx = await fixtureTecido(c, ["vA"]);
      await insereGrade(c, m3, 1, { "34|PPP": 2 }, 2);
      await insereGrade(c, m3, 2, { "34|PPP": 5 }, 5);
      const cad = await semJwt(c, async () => {
        const cd = (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, m3])).id;
        const ct = (await um<{ id: string }>(c, "INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id", [cd, fx.art])).id;
        await c.query("INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)", [ct, fx.vt.vA]);
        await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grade_total_planejada) VALUES ($1, 1, '{}'::jsonb, 0), ($1, 2, '{}'::jsonb, 0)", [cd]);
        return cd;
      });
      await semJwt(c, () => c.query("SELECT public._poda_variantes_cad($1::uuid, $2::uuid)", [cad, m3]));
      expect((await gradesDe(c, m3)).map((x) => x.v)).toEqual([1]);
      expect(Number((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.cad_grades WHERE cad_id = $1", [cad])).n)).toBe(1);
    });
  });

  it("ACHADO T6 — o gravador aposentado da simulação (_aplicar_sim_no_modelo_core, via aplicar_simulacao_modelo): grava `grades = {}` com `grade_total = prof` → com prof > 0 a trava RECUSA (grade_nao_fecha, G3); prof 0 passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await ligaTrava(c);
      await comoUsuario(c);
      const rec = await tenta(c, () => c.query("SELECT public._aplicar_sim_no_modelo_core($1::uuid, NULL, '[]'::jsonb, $2::jsonb)", [m, J([{ ordem: 1, prof: 5 }])]));
      expect(rec?.code).toBe("P0001");
      expect(rec?.msg).toBe("grade_nao_fecha: v1 total 5 soma 0");
      expect(await tenta(c, () => c.query("SELECT public._aplicar_sim_no_modelo_core($1::uuid, NULL, '[]'::jsonb, $2::jsonb)", [m, J([{ ordem: 1, prof: 0 }])]))).toBeNull();
    });
  });

  it("gravadores E1 sob a trava VIVA: o Salvar único (_e1_card_gravar_do_plano, modo PÇ → conta única) e a correção T5 em linha legada (_e1_correcao_card + _e1_t1_compactar) gravam coerente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await ligaTrava(c);
      await fixaTamanhos(c);
      const fx = await fixtureTecido(c, ["vA", "vB", "vC"]);
      // (1) Salvar único do Plan. Tecido: cor com pç e SEM tamanhos → os tamanhos saem pela proporção do card
      const m = await novoCard(c, { prop: PROP_1111 });
      await comoUsuario(c);
      const mat = { tipo: "tecido", numero: 1, artigo_id: fx.art, variantes: [
        { variante_tecido_id: fx.vt.vA, ordem: 1, multiplicador: 1, grade_total: 10 },
        { variante_tecido_id: fx.vt.vB, ordem: 2, multiplicador: 1, grade_total: 20 },
      ] };
      await um(c, "SELECT public._e1_card_gravar_do_plano($1::uuid, $2::jsonb, null, true, null) AS r", [m, J([mat])]);
      const g = await gradesDe(c, m);
      expect(g.map((x) => [x.v, x.t, x.s])).toEqual([[1, 10, 10], [2, 20, 20]]);
      // (2) a correção T5 (o worker de UM card, chamado pelo _rodar) sobre uma linha LEGADA incoerente (G1) + buraco no Tecido 1: o gatilho está vivo e a correção passa
      const l = await novoCard(c, { prop: PROP_1111 });
      await tecido1(c, l, fx, [["vA", 1], ["vC", 3]]);
      await c.query(`ALTER TABLE public.modelo_grades DISABLE TRIGGER ${TRG}`);
      await insereGrade(c, l, 1, { "34|PPP": 4, "36|PP": 2 }, 10); // G1: pç 10, tamanhos somam 6
      await insereGrade(c, l, 3, { "34|PPP": 8 }, 8);
      await c.query(`ALTER TABLE public.modelo_grades ENABLE TRIGGER ${TRG}`);
      expect(await nIncoerentes(c)).toBe(1);
      await semJwt(c, () => c.query("SELECT public._e1_correcao_card($1::uuid)", [l]));
      expect(await nIncoerentes(c)).toBe(0);
      const gl = await gradesDe(c, l);
      expect(gl.map((x) => [x.v, x.t, x.s])).toEqual([[1, 10, 10], [2, 8, 8]]); // pç vale (G1) + o Tecido 1 compactado 1,3 → 1,2 com a grade acompanhando a cor
    });
  });

  // ───────────────────────────────────────────── 8) DELTA DA SOBRA (§13.2): a sobra pela proporção CONFIRMADA passa; o resto continua recusado ─────────────────────────────────────────────
  /** A trava LIGADA, a grade de tamanhos da Loja Teste FIXA e um card de proporção 1-2-3-3 (S = 9): 74 = 8/16/24/24 (Σ 72, sobram 2). A semente de sobra vem DEPOIS de `ligaTrava` (a "rápida" conserta toda linha total ≠ Σ, sobra inclusive). */
  async function cenarioSobra(c: PgClient, o: CardOpts = {}): Promise<string> {
    await prepara(c);
    await fixaTamanhos(c);
    const m = await novoCard(c, { prop: PROP_1233, ...o });
    await ligaTrava(c, "rapida");
    return m;
  }
  /** INSERT direto, SEM JWT (o caminho do kit/psql), de uma linha com a MARCA da confirmação (`clock_timestamp()`: sempre diferente da anterior). */
  const insereMarcada = (c: PgClient, m: string, v: number, g: unknown, total: number) =>
    c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, sobra_confirmada_por, sobra_confirmada_em) VALUES ($1, $2, $3::jsonb, $4, $5, clock_timestamp())`, [m, v, J(g), total, USER_TESTE]);
  type LinhaG = { t: number; s: number; sp: string | null; se: Date | null };
  const lerLinha = async (c: PgClient, m: string, v = 1): Promise<LinhaG | null> => {
    const r = (
      await c.query(
        `SELECT grade_total AS t, (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(grades)) AS s, sobra_confirmada_por AS sp, sobra_confirmada_em AS se FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = $2`,
        [m, v],
      )
    ).rows[0];
    return r ? { t: r.t as number, s: Number(r.s), sp: r.sp as string | null, se: r.se as Date | null } : null;
  };

  it("sobra aceita com marca → passa: 74 com 8/16/24/24 e sobra_confirmada_em (INSERT direto) é gravada; vale toda a faixa 0 < sobra < S (73…80 em S = 9)", async () => {
    await withTx(async (c) => {
      const m = await cenarioSobra(c);
      expect(await tenta(c, () => insereMarcada(c, m, 1, G7272, 74))).toBeNull();
      const l = await lerLinha(c, m, 1);
      expect(l).toMatchObject({ t: 74, s: 72, sp: USER_TESTE });
      expect(l!.se).toBeInstanceOf(Date);
      for (const [v, t] of [[2, 73], [3, 80]] as const) {
        expect(await tenta(c, () => insereMarcada(c, m, v, G7272, t)), `v${v} total ${t}`).toBeNull(); // sobra 1 e sobra 8 (a maior: S − 1)
        expect((await lerLinha(c, m, v))!.t).toBe(t);
      }
      // o gatilho confere de novo quando a linha é mexida: o UPDATE do total DENTRO da faixa, REGRAVANDO a marca (como o servidor faz), passa
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = 76, sobra_confirmada_em = clock_timestamp() WHERE modelo_id = $1 AND variante_numero = 1`, [m]))).toBeNull();
      expect((await lerLinha(c, m, 1))).toMatchObject({ t: 76, s: 72 });
      // total = Σ continua o caminho normal (com ou sem marca)
      expect(await tenta(c, () => insereMarcada(c, m, 4, G7272, 72))).toBeNull();
      expect(await tenta(c, () => insereGrade(c, m, 5, G7272, 72))).toBeNull();
    });
  });

  it("sobra aceita SEM marca (INSERT direto) → P0001 sobra_nao_confirmada: v% total % sobra %; marca vinda de um USUÁRIO é ignorada pelo gatilho das marcas (só o servidor grava); forma errada com marca = grade_nao_fecha; nada fica gravado", async () => {
    await withTx(async (c) => {
      const m = await cenarioSobra(c);
      const f = await tenta(c, () => insereGrade(c, m, 1, G7272, 74));
      expect(f?.code).toBe("P0001");
      expect(f?.msg).toBe("sobra_nao_confirmada: v1 total 74 sobra 2");
      expect(ASCII.test(f!.msg)).toBe(true);
      expect((await tenta(c, () => insereGrade(c, m, 2, G7272, 80)))?.msg).toBe("sobra_nao_confirmada: v2 total 80 sobra 8");
      // a forma errada NUNCA vira sobra, nem com a marca: tamanhos que não são a conta nova, total fora da faixa (sobra = S, total < Σ), grade à mão
      const errada = { ...G7272, "40|M": 23 }; // Σ 71
      expect((await tenta(c, () => insereMarcada(c, m, 3, errada, 74)))?.msg).toBe("grade_nao_fecha: v3 total 74 soma 71");
      expect((await tenta(c, () => insereMarcada(c, m, 4, G7274, 75)))?.msg).toBe("grade_nao_fecha: v4 total 75 soma 74"); // os tamanhos de 74 pelo maior resto não são a conta nova de 75
      expect((await tenta(c, () => insereMarcada(c, m, 5, G7272, 81)))?.msg).toBe("grade_nao_fecha: v5 total 81 soma 72"); // sobra 9 = S: a conta nova de 81 é 9/18/27/27
      expect((await tenta(c, () => insereMarcada(c, m, 6, G7272, 70)))?.msg).toBe("grade_nao_fecha: v6 total 70 soma 72"); // total < Σ
      // card SEM proporção (nenhum w'): não há conta nova, então nem a marca salva
      const semProp = await novoCard(c, { prop: {} });
      expect((await tenta(c, () => insereMarcada(c, semProp, 1, G7272, 74)))?.msg).toBe("grade_nao_fecha: v1 total 74 soma 72");
      // linha SEM card (modelo_id nulo: nenhuma proporção/origem a consultar) com a forma e a marca da sobra: nunca é sobra, `grade_nao_fecha`
      expect((await tenta(c, () => insereMarcada(c, null as unknown as string, 1, G7272, 74)))?.msg).toBe("grade_nao_fecha: v1 total 74 soma 72");
      expect(Number((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_grades WHERE modelo_id = ANY($1::uuid[])", [[m, semProp]])).n)).toBe(0);
      // um USUÁRIO que mande a marca na linha: o gatilho das marcas (aabz) a descarta (só o servidor grava marca) e a trava recusa como sem marca
      await comoUsuario(c);
      const fu = await tenta(c, () => insereMarcada(c, m, 7, G7272, 74));
      expect(fu?.msg).toBe("sobra_nao_confirmada: v7 total 74 sobra 2");
      expect(await lerLinha(c, m, 7)).toBeNull();
    });
  });

  it("UPDATE que só tira a marca de linha com sobra → recusado (sobra_nao_confirmada; a linha não muda); sem sobra a marca sai sem problema; um USUÁRIO não consegue tirá-la (o aabz a mantém)", async () => {
    await withTx(async (c) => {
      const m = await cenarioSobra(c);
      await insereMarcada(c, m, 1, G7272, 74);
      await insereMarcada(c, m, 2, G7272, 72); // sem sobra: a marca é inócua
      const antes = await lerLinha(c, m, 1);
      // `sobra_confirmada_em` está na lista de colunas do gatilho (senão este UPDATE passaria calado): o gatilho dispara e vê a forma de sobra SEM a marca
      const f = await tenta(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_em = NULL WHERE modelo_id = $1 AND variante_numero = 1`, [m]));
      expect(f?.code).toBe("P0001");
      expect(f?.msg).toBe("sobra_nao_confirmada: v1 total 74 sobra 2");
      expect((await tenta(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_em = NULL, sobra_confirmada_por = NULL WHERE modelo_id = $1 AND variante_numero = 1`, [m])))?.code).toBe("P0001");
      expect(await lerLinha(c, m, 1)).toEqual(antes); // nenhuma das 2 gravou
      // sem sobra (total = Σ) tirar a marca é livre: não há nada a proteger
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_em = NULL, sobra_confirmada_por = NULL WHERE modelo_id = $1 AND variante_numero = 2`, [m]))).toBeNull();
      expect((await lerLinha(c, m, 2))!.se).toBeNull();
      // com JWT o aabz REVERTE a tentativa de tirar a marca (usuário não cria nem troca confirmação): o UPDATE não dá erro e a marca segue
      await comoUsuario(c);
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET sobra_confirmada_em = NULL, sobra_confirmada_por = NULL WHERE modelo_id = $1 AND variante_numero = 1`, [m]))).toBeNull();
      expect(await lerLinha(c, m, 1)).toEqual(antes);
    });
  });

  it("UPDATE das grades/total de linha marcada SEM regravar a marca → o aabz limpa a marca e o aac recusa (sobra_nao_confirmada / grade_nao_fecha); coerente passa e a marca SAI; regravando a marca junto, passa", async () => {
    await withTx(async (c) => {
      const m = await cenarioSobra(c);
      await insereMarcada(c, m, 1, G7272, 74);
      const antes = await lerLinha(c, m, 1);
      // o total muda para outra sobra válida (75 → 8/16/24/24 + 3), a marca era do 74: o aabz a limpa, o aac vê a forma de sobra sem marca
      const f1 = await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = 75 WHERE modelo_id = $1 AND variante_numero = 1`, [m]));
      expect(f1?.msg).toBe("sobra_nao_confirmada: v1 total 75 sobra 3");
      // os tamanhos mudam (a mão) e o total fica: forma errada, grade_nao_fecha (a marca nem chega a valer)
      const f2 = await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1 AND variante_numero = 1`, [m, J({ ...G7272, "40|M": 23 })]));
      expect(f2?.msg).toBe("grade_nao_fecha: v1 total 74 soma 71");
      expect(await lerLinha(c, m, 1)).toEqual(antes); // as 2 recusadas não gravaram
      // regravando a marca JUNTO (como o servidor faz ao confirmar de novo), o novo total passa
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = 75, sobra_confirmada_em = clock_timestamp() WHERE modelo_id = $1 AND variante_numero = 1`, [m]))).toBeNull();
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 75, s: 72 });
      expect((await lerLinha(c, m, 1))!.se).not.toBeNull();
      // grade coerente (Σ = total, o maior resto de 75): passa e a marca SAI — prova de que foi o aabz que limpou (senão a marca seguiria na linha)
      expect(await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = 75 WHERE modelo_id = $1 AND variante_numero = 1`, [m, J({ ...G7274, "38|P": 26 })]))).toBeNull();
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 75, s: 75, sp: null, se: null });
    });
  });

  it("card PA/PI com total ≠ Σ → grade_nao_fecha mesmo com marca (INSERT e UPDATE); o card interno com a mesma linha passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await fixaTamanhos(c);
      const interno = await novoCard(c, { prop: PROP_1233 });
      const revenda = await novoCard(c, { prop: PROP_1233, origem: "revenda" });
      const importado = await novoCard(c, { prop: PROP_1233, origem: "importado" });
      await ligaTrava(c, "rapida");
      expect(await tenta(c, () => insereMarcada(c, interno, 1, G7272, 74))).toBeNull();
      for (const [nome, card] of [["revenda", revenda], ["importado", importado]] as const) {
        const f = await tenta(c, () => insereMarcada(c, card, 1, G7272, 74));
        expect(f?.code, nome).toBe("P0001");
        expect(f?.msg, nome).toBe("grade_nao_fecha: v1 total 74 soma 72");
        // a linha coerente do comprado nasce normal; empurrar o total para a forma de sobra, mesmo regravando a marca, é recusado
        await insereGrade(c, card, 1, G7272, 72);
        const fu = await tenta(c, () => c.query(`UPDATE public.modelo_grades SET grade_total = 74, sobra_confirmada_em = clock_timestamp(), sobra_confirmada_por = $2 WHERE modelo_id = $1 AND variante_numero = 1`, [card, USER_TESTE]));
        expect(fu?.msg, nome).toBe("grade_nao_fecha: v1 total 74 soma 72");
      }
    });
  });

  it("ida com a sobra confirmada: 1 linha confirmada VÁLIDA não conta em correcao_pendente (e a ida passa); sem marca, PA/PI com marca e forma errada com marca CONTAM; só `nIncoerentes` (total ≠ Σ cru) segue vendo a sobra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await fixaTamanhos(c);
      await e1CoerenteParaTrava(c, "rapida"); // a cópia coerente: o que sobra é só o que o teste planta (contagem exata); a semente de sobra vem DEPOIS
      const ok = await novoCard(c, { prop: PROP_1233 });
      const outro = await novoCard(c, { prop: PROP_1233 });
      const pa = await novoCard(c, { prop: PROP_1233, origem: "revenda" });
      await insereMarcada(c, ok, 1, G7272, 74); // válida (a trava ainda está desligada: nada recusa a semente)
      // (1) só a confirmada válida: a ida passa e liga a trava
      await noSavepoint(c, async () => {
        await aplicarArquivo(c, MIG);
        expect(await md5Fn(c, SIG_FN)).toBe(depois());
        expect(await e1Viva(c, M180)).toBe(true);
        expect(await nIncoerentes(c)).toBe(1); // o total ≠ Σ cru (74 × 72) segue visível ao predicado simples do harness; a guarda da ida a trata como válida
      });
      // (2) cada tipo de linha que NÃO é sobra confirmada válida conta, uma a uma
      await insereGrade(c, outro, 1, G7272, 74); // forma de sobra SEM a marca
      expect((await tenta(c, () => aplicarArquivo(c, MIG)))?.msg).toBe("correcao_pendente: 1 linhas");
      await insereMarcada(c, pa, 1, G7272, 74); // PA/PI: a marca não vale
      expect((await tenta(c, () => aplicarArquivo(c, MIG)))?.msg).toBe("correcao_pendente: 2 linhas");
      await insereMarcada(c, ok, 2, { ...G7272, "40|M": 23 }, 74); // forma errada, com marca
      expect((await tenta(c, () => aplicarArquivo(c, MIG)))?.msg).toBe("correcao_pendente: 3 linhas");
      expect(await md5Fn(c, SIG_FN)).not.toBe(depois()); // nada mudou: ausente (cópia crua) ou neutra (gancho)
      // (3) arrumadas as 3, só resta a confirmada válida: a ida passa, e a MESMA linha segue valendo sob a trava ligada (um UPDATE que não muda nada nela passa)
      await semJwt(c, async () => {
        await c.query("DELETE FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2", [ok]);
        await c.query("DELETE FROM public.modelo_grades WHERE modelo_id = ANY($1::uuid[])", [[outro, pa]]);
      });
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_FN)).toBe(depois());
      expect(await tenta(c, () => c.query("UPDATE public.modelo_grades SET grade_total = grade_total WHERE modelo_id = $1 AND variante_numero = 1", [ok]))).toBeNull();
      expect(await lerLinha(c, ok, 1)).toMatchObject({ t: 74, s: 72, sp: USER_TESTE });
    });
  });

  // ───────────────────────────────────────────── 9) os 2 Salvar (Sheet e Plan. Tecido) com a confirmação, sob a trava VIVA ─────────────────────────────────────────────
  const A = USER_TESTE;
  /** Usuário COMUM da loja com Planejamento + Desenvolvimento + Plan. Tecido (e os módulos ligados): quem chama o Sheet como `authenticated`. */
  async function usuario(c: PgClient, id: string, nome: string): Promise<void> {
    await semJwt(c, async () => {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`, [id, T, `${id}@teste`, nome]);
      for (const mod of ["criacao", "entrada_saida", "otb"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
      for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido"]) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [id, T, pg]);
    });
  }
  type Saida = { ok: true } | { ok: false; code: string; msg: string };
  /** O SHEET: `salvar_card_planejamento` como o papel `authenticated` de um usuário comum (o caminho real do gatilho das marcas). */
  async function salvaCard(c: PgClient, u: string, m: string, bom: unknown): Promise<Saida> {
    await c.query("SAVEPOINT e1b6_scp");
    try {
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
      await c.query(`select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb)`, [m, J(bom)]);
      await c.query("RESET ROLE");
      await c.query("RELEASE SAVEPOINT e1b6_scp");
      return { ok: true };
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT e1b6_scp");
      await c.query("RELEASE SAVEPOINT e1b6_scp");
      const er = e as { code?: string; message?: string };
      return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
    }
  }
  const linhaBom = (v: number, t: number, g: Record<string, number>, confirma?: boolean) => ({ variante_numero: v, grade_total: t, grades: g, ...(confirma === undefined ? {} : { confirma_sobra: confirma }) });

  it("o Salvar do Sheet com a confirmação passa com a trava LIGADA (marca = usuário, 74 gravado com 8/16/24/24); sem a confirmação o gravador recusa antes (sobra_nao_confirmada) e nada fica", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await fixaTamanhos(c);
      await usuario(c, A, "E1B6 Ana");
      const fx = await fixtureTecido(c, ["v1a"]);
      const m = await novoCard(c, { prop: PROP_1233, oc: true });
      await ligaTrava(c, "rapida");
      expect(await e1Viva(c, M180)).toBe(true);
      const bom = (g: unknown[]) => ({ tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1, loss_percent: 0, variantes: [fx.vt.v1a] }], aviamentos: [], grades: g });
      for (const conf of [undefined, false]) {
        const r = await salvaCard(c, A, m, bom([linhaBom(1, 74, G7272, conf)]));
        expect(r, `confirma_sobra ${String(conf)}`).toMatchObject({ ok: false, code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      }
      expect(await lerLinha(c, m, 1)).toBeNull();
      const r = await salvaCard(c, A, m, bom([linhaBom(1, 74, G7272, true)]));
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 74, s: 72, sp: A });
      expect((await lerLinha(c, m, 1))!.se).toBeInstanceOf(Date);
      // o mesmo Salvar de novo (a linha IGUAL e marcada: nenhuma DML) e uma troca para 75 CONFIRMADA passam; a troca para 75 SEM confirmar é recusada e a linha de 74 fica
      expect((await salvaCard(c, A, m, bom([linhaBom(1, 74, G7272, true)]))).ok).toBe(true);
      expect(await salvaCard(c, A, m, bom([linhaBom(1, 75, G7272)]))).toMatchObject({ ok: false, msg: "sobra_nao_confirmada: v1 total 75 sobra 3" });
      expect((await salvaCard(c, A, m, bom([linhaBom(1, 75, G7272, true)]))).ok).toBe(true);
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 75, s: 72, sp: A });
    });
  });

  // o PLAN. TECIDO (o Salvar único: `_salvar_plan_tecido_cards_core`, como o servidor, com o JWT de um usuário da loja — os gatilhos leem auth.uid())
  async function vaga(c: PgClient, m: string): Promise<{ col: string; slot: string }> {
    return semJwt(c, async () => {
      const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B6 col ${Math.random().toString(36).slice(2, 8)}`])).id;
      const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col])).id;
      const sub = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
      const lin = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
      const slot = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, 0, 'vaga E1B6', $3, $4::jsonb) RETURNING id`, [T, lin, m, J(PROP_1233)])).id;
      await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [m, col]);
      await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [m]);
      return { col, slot };
    });
  }
  async function salvaPlano(c: PgClient, u: string, v: { col: string; slot: string }, m: string, fx: { art: string; vt: Record<string, string> }, pc: number, confirma?: boolean): Promise<Saida> {
    await c.query("SAVEPOINT e1b6_plano");
    try {
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
      const arvore = (await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [v.col])).a;
      const mat = { tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: 1, loss_percent: 0, variantes: [{ variante_tecido_id: fx.vt.vA, multiplicador: 1, grade_total: pc, ...(confirma === undefined ? {} : { confirma_sobra: confirma }) }] };
      const card = { slot_id: v.slot, modelo_id: m, proporcoes: null, confirmar: false, materiais: [mat] };
      await c.query(`SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb)`, [v.col, J(arvore), J([card])]);
      await c.query("RELEASE SAVEPOINT e1b6_plano");
      return { ok: true };
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT e1b6_plano");
      await c.query("RELEASE SAVEPOINT e1b6_plano");
      const er = e as { code?: string; message?: string };
      return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
    }
  }

  it("o Salvar do Plan. Tecido com a confirmação passa com a trava LIGADA (card 74 = 8/16/24/24 marcado; a variante do plano espelha); sem confirmar o gravador recusa e nada fica; a aba velha (sem a chave) cai no maior resto sem sobra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await fixaTamanhos(c);
      await usuario(c, A, "E1B6 Ana");
      const fx = await fixtureTecido(c, ["vA"]);
      const m = await novoCard(c, { prop: PROP_1233 });
      await tecido1(c, m, fx, [["vA", 1]]);
      const v = await vaga(c, m);
      await ligaTrava(c, "rapida");
      expect(await e1Viva(c, M180)).toBe(true);
      // pç 74 com confirma_sobra:false → recusado e NADA gravado (nem o card, nem o plano)
      expect(await salvaPlano(c, A, v, m, fx, 74, false)).toMatchObject({ ok: false, code: "P0001", msg: "sobra_nao_confirmada: v1 total 74 sobra 2" });
      expect(await lerLinha(c, m, 1)).toBeNull();
      // com a confirmação: o card grava 74 com os tamanhos da conta nova e a marca; a trava (viva) deixa passar
      const r = await salvaPlano(c, A, v, m, fx, 74, true);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 74, s: 72, sp: A });
      const pv = (await c.query(`SELECT pv.grade_total AS t, pv.sobra_confirmada_por AS sp FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 1`, [v.slot])).rows;
      expect(pv).toEqual([{ t: 74, sp: A }]);
      // a aba VELHA do Plan. Tecido (sem a chave `confirma_sobra`) com um pç que deixa sobra: o caminho antigo vai pelo MAIOR RESTO (Σ = pç, sem marca) — a trava passa por ser total = Σ
      const r2 = await salvaPlano(c, A, v, m, fx, 80);
      expect(r2.ok, JSON.stringify(r2)).toBe(true);
      expect(await lerLinha(c, m, 1)).toMatchObject({ t: 80, s: 80, sp: null, se: null });
    });
  });
});
