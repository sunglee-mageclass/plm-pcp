// E1 — grade única do card, T2 (BANCO): migration 20261231140000_e1_gravar_grade (+ inverso em supabase/rollback/) = 4 funções NOVAS + 6 redefinições, só catálogo:
//   NOVAS (DEFINER, search_path=public, EXECUTE só service_role): _e1_grade_gravar(uuid,jsonb,jsonb,text) · _e1_t1_compactar(uuid) · _e1_card_ligar_forros(uuid) ·
//   _e1_plano_derivar(uuid) [STUB; a T3 o substitui];
//   REDEFINIDAS (troca de texto exata): _salvar_modelo_bom_core · _salvar_cad_completo_core · _salvar_grade_revenda_core · _replicar_cards_plan_tecido_core ·
//   importar_modelo_linha · _aplicar_plan_tecido_grade_core — o DELETE + INSERT de `modelo_grades` e a captura de Programada saem; entra a chamada de `_e1_grade_gravar`.
// A gravação ÚNICA da grade: conjunto completo (linha ausente some), `de` (renumeração), modo TAMANHOS × PÇ, total = soma ('recusa' P0001 grade_nao_fecha só em linha
// MUDADA | 'pc_vale'), linha sem peça não grava, conta única/"fora da proporção" SÓ em card interno, Programada preservada por `de` e capturada (R3), só a DIFERENÇA é
// escrita (conjunto igual = nenhuma DML), `_proporcoes` → modelos.proporcoes. Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.1, 5.2, 5.5).
//
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida é aplicada DENTRO da txn pelo harness (aplicaE1: sem BEGIN/COMMIT, NUNCA \i) quando o
// arquivo existe e a cópia ainda não a tem. As `_e1_*` têm EXECUTE só para service_role: o teste as chama como postgres; o ponta a ponta roda a RPC pública como o
// papel `authenticated` (SET LOCAL ROLE) — o que prova que os cores DEFINER chamam a gravação única mesmo sem EXECUTE do usuário.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, E1_MD5_CADEIA, aplicaE1, voltaE1SePreciso, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const M140 = E1_MIGS[1];
const MIG = M140.mig;
const DOWN = M140.down;

const GRADE6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP_MARIENE = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const MARIENE_74 = { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 };
const SIG_GRAVAR = "public._e1_grade_gravar(uuid,jsonb,jsonb,text)";
const SIG_COMPACTAR = "public._e1_t1_compactar(uuid)";
const SIG_FORROS = "public._e1_card_ligar_forros(uuid)";
const SIG_DERIVAR = "public._e1_plano_derivar(uuid)";
const NOVAS = [SIG_DERIVAR, SIG_FORROS, SIG_COMPACTAR, SIG_GRAVAR];
const CORES = [
  "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)",
  "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)",
  "public._salvar_grade_revenda_core(uuid,jsonb,integer)",
  "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)",
  "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)",
  "public._aplicar_plan_tecido_grade_core(uuid,jsonb)",
];
const ACL_NOVAS = ["postgres=X/postgres", "service_role=X/postgres"];

// LIFO: com a 150000 (T3, a derivação do plano) viva (cópia ou E1_TXN=1) a `_e1_plano_derivar` já não é o STUB que estes testes afirmam — volta o que vem DEPOIS da 140000 antes de
// aplicá-la (sem nenhuma viva é no-op).
const viva = async (c: PgClient) => {
  await voltaE1SePreciso(c, "140000");
  await aplicaE1(c, "140000");
};
// [D2, correção 1, I3 da revisão] os casos de COMPORTAMENTO rodam com a cadeia VIVA ATÉ O TOPO (176000: a conta nova da sobra, a gravação com confirmação, as marcas): é o texto que vai para produção. SÓ os pinos
// de texto/guarda DESTA migration usam `viva` (LIFO ao nível dela, acima) — direto ou por `prepara(c, true)`. A trava (180000) sai: os casos semeiam grade incoerente DE PROPÓSITO.
const vivaTopo = async (c: PgClient) => {
  await voltaE1SePreciso(c, "176000");
  await aplicaE1(c, "176000");
};
const reg = () => E1_MD5["140000"] ?? {};
const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
const aclDe = async (c: PgClient, sig: string): Promise<string[]> =>
  (await um<{ a: string[] | null }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a ?? [];

/** Prepara a txn: a cadeia viva até o topo (`nivel` = LIFO ao nível da 140000, só para os pinos) e a grade de tamanhos da loja FIXA (a conta única lê tenant_config.tamanhos_grade). */
async function prepara(c: PgClient, nivel = false): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await (nivel ? viva(c) : vivaTopo(c));
  await semJwt(c, () => c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE6)]));
}

type CardOpts = { origem?: string; oc?: boolean; prop?: unknown; tipo?: string; enviadoCad?: boolean };
/** Cria o card num SAVEPOINT…RELEASE (a `rev` das filhas é contada FORA do savepoint — limite (iii) da T5 do CLAUDE.md). */
async function novoCard(c: PgClient, o: CardOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT e1b2_card");
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo, enviado_cad)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id`,
        [T, `ITEST-E1B2 ${Math.random().toString(36).slice(2, 8)}`, o.origem ?? "interno", o.oc ?? false, J(o.prop ?? {}), o.tipo ?? "letra", o.enviadoCad ?? false],
      )
    ).id;
    await c.query("RELEASE SAVEPOINT e1b2_card");
    return id;
  });
}
type Linha = { v: number; g: Record<string, number>; t: number | null; p?: Record<string, number> | null };
/** Semente DIRETA em modelo_grades (como postgres, sem JWT): é assim que se cria a linha "legada" que o Salvar de hoje deixou. */
async function semeia(c: PgClient, m: string, linhas: Linha[]): Promise<void> {
  await semJwt(c, async () => {
    for (const l of linhas) {
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada) VALUES ($1, $2, $3::jsonb, $4, $5::jsonb)`, [
        m, l.v, J(l.g), l.t, J(l.p ?? null),
      ]);
    }
  });
}
const ler = async (c: PgClient, m: string) =>
  (await c.query(`SELECT variante_numero AS v, grades AS g, grade_total AS t, grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [m])).rows;
/** Versão física de cada linha (ctid: UPDATE/INSERT/DELETE mudam; dentro da MESMA txn o xmin não muda num UPDATE, por isso não serve). */
const xmins = async (c: PgClient, m: string): Promise<string[]> =>
  (await c.query(`SELECT variante_numero || ':' || ctid::text AS x FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [m])).rows.map((r) => r.x);
const revDe = async (c: PgClient, m: string): Promise<number> => (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [m])).rev;
const propDe = async (c: PgClient, m: string) => (await um<{ p: unknown }>(c, `SELECT proporcoes AS p FROM public.modelos WHERE id = $1`, [m])).p;

type Gravou = { refeitas: { variante_numero: number; antes: { grades: unknown; grade_total: number | null }; depois: { grades: unknown; grade_total: number }; fora_antes: boolean }[]; avisos: unknown };
const SQL_GRAVAR = `SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, $3::jsonb, $4::text) AS r`;
async function grava(c: PgClient, m: string, linhas: unknown, prop: unknown = null, inc = "recusa"): Promise<Gravou> {
  return (await um<{ r: Gravou }>(c, SQL_GRAVAR, [m, J(linhas), J(prop), inc])).r;
}
type Falha = { code: string; msg: string } | null;
/** Roda `fn` num SAVEPOINT; devolve o erro (código + mensagem) ou null. A txn do teste segue usável. */
async function tenta(c: PgClient, fn: () => Promise<unknown>): Promise<Falha> {
  await c.query("SAVEPOINT e1b2_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT e1b2_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT e1b2_t");
    await c.query("RELEASE SAVEPOINT e1b2_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const tentaGravar = (c: PgClient, m: string, linhas: unknown, prop: unknown = null, inc = "recusa") => tenta(c, () => grava(c, m, linhas, prop, inc));
const ASCII = /^[\x00-\x7F]*$/;

// ───────────────────────────────────────────── fixture de BOM (Tecido 1 + forro) ─────────────────────────────────────────────
type Fx = { art: string; artF: string; artF2: string; artE: string; cor: Record<string, string>; vt: Record<string, string> };
/** artigos + cores + variantes de tecido (cada variante com a cor dada); como postgres, sem JWT. */
async function fixture(c: PgClient, cores: string[], variantes: ([string, string] | [string, string, "forro" | "forro2" | "ent"])[]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1B2 t1', 'metro', 10) RETURNING id`, [T]);
    const artF = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1B2 forro', 'metro', 5) RETURNING id`, [T]);
    const artF2 = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1B2 forro 2', 'metro', 5) RETURNING id`, [T]);
    const artE = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST E1B2 entretela', 'metro', 5) RETURNING id`, [T]);
    const cor: Record<string, string> = {};
    for (const n of cores) cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1B2 cor ${n}`]);
    const vt: Record<string, string> = {};
    for (const [nome, corN, de] of variantes) {
      // artigo do forro à parte: há índice único (artigo, cor, apelido) em variantes_tecido
      vt[nome] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, de === "forro" ? artF : de === "forro2" ? artF2 : de === "ent" ? artE : art, nome, cor[corN]]);
    }
    return { art, artF, artF2, artE, cor, vt };
  });
}
/** Bloco do BOM com as variantes nas `ordem`s dadas (pode ter "buraco"): [variante, ordem]. */
async function bloco(c: PgClient, m: string, fx: Fx, tipo: string, numero: number, vars: [string, number, string[] | null][], artigo?: string): Promise<string> {
  return semJwt(c, async () => {
    const mt = (
      await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo) VALUES ($1, $2, $3, $4, 1) RETURNING id`, [m, artigo ?? fx.art, numero, tipo])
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

/**
 * CAD do card (como postgres, sem JWT) com o T1 DO CAD (cad_tecidos tipo 'tecido' nr 1 + variantes [variante, ordem]) e as cad_grades [numero, marcador, total]:
 * `grades_planejadas` = {<marcador>: 1} (diz de que COR a linha e: o teste confere "cor a cor", nunca so por numero). `vars = null` = CAD sem cad_tecidos.
 */
async function cadComT1(c: PgClient, m: string, fx: Fx, vars: [string, number][] | null, grades: [number, string, number][] = []): Promise<string> {
  return semJwt(c, async () => {
    const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, m])).id;
    if (vars) {
      const ct = (await um<{ id: string }>(c, `INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id`, [cad, fx.art])).id;
      for (const [nome, ordem] of vars) {
        await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, $3::int)`, [ct, fx.vt[nome], ordem]);
      }
    }
    for (const [vn, marca, tot] of grades) {
      await c.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grade_total_planejada) VALUES ($1, $2::int, $3::jsonb, $4::int)`, [cad, vn, J({ [marca]: 1 }), tot]);
    }
    return cad;
  });
}
/** [ordem, nome_variante] do T1 do CAD, na ordem. */
const ctvDoCad = async (c: PgClient, cad: string): Promise<[number, string][]> =>
  (
    await c.query(
      `SELECT x.ordem, vt.nome_variante AS n FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id JOIN public.variantes_tecido vt ON vt.id = x.variante_tecido_id
        WHERE ct.cad_id = $1 AND ct.tipo = 'tecido' AND ct.numero = 1 ORDER BY x.ordem`,
      [cad],
    )
  ).rows.map((r) => [r.ordem, r.n] as [number, string]);
/** [numero, marcador] das cad_grades do CAD, na ordem. */
const cadGrades = async (c: PgClient, cad: string): Promise<[number, string][]> =>
  (await c.query(`SELECT variante_numero AS v, grades_planejadas AS g FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero`, [cad])).rows.map((r) => [r.v, Object.keys(r.g)[0]] as [number, string]);
/** ctid de TODAS as linhas que a compactacao pode mexer (BOM, grade do card, CAD): prova "nada mudou". */
const fotoFisica = async (c: PgClient, m: string): Promise<string[]> =>
  (
    await c.query(
      `SELECT 'mtv:' || mtv.ctid::text AS x FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1
       UNION ALL SELECT 'mg:' || ctid::text FROM public.modelo_grades WHERE modelo_id = $1
       UNION ALL SELECT 'ctv:' || x.ctid::text FROM public.cad JOIN public.cad_tecidos ct ON ct.cad_id = cad.id JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE cad.modelo_id = $1
       UNION ALL SELECT 'cg:' || g.ctid::text FROM public.cad JOIN public.cad_grades g ON g.cad_id = cad.id WHERE cad.modelo_id = $1
       ORDER BY 1`,
      [m],
    )
  ).rows.map((r) => r.x);

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe.skipIf(!RODA)("E1 T2 — gravação única da grade do card (_e1_grade_gravar e cia.)", () => {
  // ───────────────────────────────────────────── modo TAMANHOS ─────────────────────────────────────────────
  it("tamanhos: total = Σ; 10/20/30/31 grava 91 (total ausente = a soma; texto numérico vale; linha sem peça não grava)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      const g = { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 };
      const r = await grava(c, m, [{ variante_numero: 1, grades: g, grade_total: 91 }]);
      expect(await ler(c, m)).toEqual([{ v: 1, g, t: 91, p: null }]);
      expect(r.refeitas).toEqual([]);
      expect(r.avisos).toEqual([]); // a derivação é o STUB da T2
      // total ausente = a soma
      await grava(c, m, [{ variante_numero: 1, grades: g }, { variante_numero: 2, grades: { "34|PPP": 1, "36|PP": "2" } }]);
      const l = await ler(c, m);
      expect(l.map((x) => [x.v, x.t])).toEqual([[1, 91], [2, 3]]);
      // linha sem peça (total 0 e tamanhos 0) NÃO é gravada, e a antiga da mesma cor sai
      await grava(c, m, [{ variante_numero: 1, grades: g }, { variante_numero: 2, grades: { "34|PPP": 0, "36|PP": 0 }, grade_total: 0 }]);
      expect((await ler(c, m)).map((x) => x.v)).toEqual([1]);
      // lista vazia = a grade do card some (estado completo)
      await grava(c, m, []);
      expect(await ler(c, m)).toEqual([]);
    });
  });

  it("tamanhos incoerente em linha MUDADA → P0001 grade_nao_fecha: v1 total 74 soma 1044, nada gravado (mensagem ASCII)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 5, "36|PP": 5 }, t: 10 }, { v: 2, g: { "34|PPP": 1 }, t: 1 }]);
      const antes = { grades: await ler(c, m), x: await xmins(c, m) };
      const grande = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 }; // Σ 1044
      const e = await tentaGravar(c, m, [{ variante_numero: 1, grades: grande, grade_total: 74 }, { variante_numero: 2, grades: { "34|PPP": 9 }, grade_total: 9 }]);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toBe("grade_nao_fecha: v1 total 74 soma 1044");
      expect(e?.msg).toMatch(ASCII);
      expect(await ler(c, m)).toEqual(antes.grades); // nada gravado (a 2ª linha, válida, também não)
      expect(await xmins(c, m)).toEqual(antes.x);
      // linha NOVA que não fecha também recusa
      const e2 = await tentaGravar(c, m, [{ variante_numero: 1, grades: { "34|PPP": 5, "36|PP": 5 }, grade_total: 10 }, { variante_numero: 7, grades: { "34|PPP": 3 }, grade_total: 4 }]);
      expect(e2?.msg).toBe("grade_nao_fecha: v7 total 4 soma 3");
    });
  });

  it("linha legada incoerente NÃO mexida passa (Salvar só de consumo): fica como está, sem escrita; mexida recusa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c);
      const grande = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 };
      await semeia(c, m, [{ v: 1, g: grande, t: 74 }, { v: 2, g: { "34|PPP": 4 }, t: 4 }]);
      const x0 = await xmins(c, m);
      // o Salvar manda a MESMA grade de volta (só mudou o consumo, que não é grade): passa sem tocar nada
      const r = await grava(c, m, [{ variante_numero: 1, grades: grande, grade_total: 74 }, { variante_numero: 2, grades: { "34|PPP": 4 }, grade_total: 4 }]);
      expect(r.refeitas).toEqual([]);
      expect(await xmins(c, m)).toEqual(x0);
      expect((await ler(c, m))[0]).toMatchObject({ v: 1, g: grande, t: 74 });
      // outra linha coerente muda e a legada (igual) continua passando
      await grava(c, m, [{ variante_numero: 1, grades: grande, grade_total: 74 }, { variante_numero: 2, grades: { "34|PPP": 8 }, grade_total: 8 }]);
      const l = await ler(c, m);
      expect(l[0]).toMatchObject({ v: 1, g: grande, t: 74 });
      expect(l[1]).toMatchObject({ v: 2, t: 8 });
      expect((await xmins(c, m))[0]).toBe(x0[0]); // a legada não foi regravada
      // mexer na legada (um tamanho) a torna "mudada": recusa
      const e = await tentaGravar(c, m, [{ variante_numero: 1, grades: { ...grande, "34|PPP": 101 }, grade_total: 74 }]);
      expect(e?.msg).toBe("grade_nao_fecha: v1 total 74 soma 1045");
    });
  });

  // ───────────────────────────────────────────── modo PÇ ─────────────────────────────────────────────
  it("pç: só destrincha se pç ou proporção mudou (ou cor nova, refazer, pç 0); mesmo pç e proporção → tamanhos à mão ficam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { prop: PROP_MARIENE });
      const feita = { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31, "42|G": 0, "44|GG": 0 }; // 91 à mão, fora da proporção
      await semeia(c, m, [{ v: 1, g: feita, t: 91 }]);
      const x0 = await xmins(c, m);
      // mesmo pç, sem `_proporcoes` → fica
      let r = await grava(c, m, [{ variante_numero: 1, grade_total: 91 }]);
      expect(r.refeitas).toEqual([]);
      expect((await ler(c, m))[0].g).toEqual(feita);
      expect(await xmins(c, m)).toEqual(x0);
      // mesmo pç e MESMA proporção que a gravada → fica
      r = await grava(c, m, [{ variante_numero: 1, grade_total: 91 }], PROP_MARIENE);
      expect((await ler(c, m))[0].g).toEqual(feita);
      expect(await xmins(c, m)).toEqual(x0);
      // proporção DIFERENTE → refaz pela conta única (91 em 1-1-1-1-1-1: 15 cada + 1 de resto para a menor chave) e grava a proporção
      const igual = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 };
      r = await grava(c, m, [{ variante_numero: 1, grade_total: 91 }], igual);
      expect((await ler(c, m))[0]).toMatchObject({ t: 91, g: { "34|PPP": 16, "36|PP": 15, "38|P": 15, "40|M": 15, "42|G": 15, "44|GG": 15 } });
      expect(await propDe(c, m)).toEqual(igual);
      expect(r.refeitas).toHaveLength(1);
      expect(r.refeitas[0]).toMatchObject({ variante_numero: 1, fora_antes: true, antes: { grade_total: 91 }, depois: { grade_total: 91 } });
      // `refazer` força mesmo com pç e proporção iguais: volta ao que a conta dá
      await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1`, [m, J(feita)]);
      r = await grava(c, m, [{ variante_numero: 1, grade_total: 91, refazer: true }]);
      expect((await ler(c, m))[0].g).toEqual({ "34|PPP": 16, "36|PP": 15, "38|P": 15, "40|M": 15, "42|G": 15, "44|GG": 15 });
      // pç 0 = cor não usada: a linha SAI (D3/D4), mesmo com pç "igual" ao gravado 0 e tamanhos à mão (G2)
      await c.query(`UPDATE public.modelo_grades SET grade_total = 0, grades = $2::jsonb WHERE modelo_id = $1`, [m, J(feita)]);
      await grava(c, m, [{ variante_numero: 1, grade_total: 0 }]);
      expect(await ler(c, m)).toEqual([]);
      // cor NOVA (sem linha antiga) em modo pç: destrincha
      await grava(c, m, [{ variante_numero: 3, grade_total: 74 }], PROP_MARIENE);
      expect((await ler(c, m))[0]).toMatchObject({ v: 3, t: 74, g: MARIENE_74 });
    });
  });

  it("pç novo → conta única (MARIENE 74 → 8/16/25/25/0/0) e refeitas[].fora_antes (feita à mão antes = true; dentro da proporção = false)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { prop: PROP_MARIENE });
      // v1 dentro da proporção (72 = 8/16/24/24), v2 feita à mão (70 = 10/20/20/20: fora da proporção)
      await semeia(c, m, [
        { v: 1, g: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }, t: 72 },
        { v: 2, g: { "34|PPP": 10, "36|PP": 20, "38|P": 20, "40|M": 20, "42|G": 0, "44|GG": 0 }, t: 70 },
      ]);
      const r = await grava(c, m, [{ variante_numero: 1, grade_total: 74 }, { variante_numero: 2, grade_total: 74 }]);
      expect((await ler(c, m)).map((x) => [x.v, x.t, x.g])).toEqual([[1, 74, MARIENE_74], [2, 74, MARIENE_74]]);
      expect(r.refeitas).toHaveLength(2);
      const por = Object.fromEntries(r.refeitas.map((x) => [x.variante_numero, x]));
      expect(por[1].fora_antes).toBe(false);
      expect(por[2].fora_antes).toBe(true);
      expect(por[2].antes).toEqual({ grades: { "34|PPP": 10, "36|PP": 20, "38|P": 20, "40|M": 20, "42|G": 0, "44|GG": 0 }, grade_total: 70 });
      expect(por[2].depois).toEqual({ grades: MARIENE_74, grade_total: 74 });
    });
  });

  it("pc_vale: total 74 + tamanhos de 1044 → 8/16/25/25/0/0 (o pç manda); em card que não é interno recusa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { prop: PROP_MARIENE });
      const grande = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 }; // Σ 1044 — a aba velha do Plan. Tecido
      const r = await grava(c, m, [{ variante_numero: 1, grades: grande, grade_total: 74 }], null, "pc_vale");
      expect(await ler(c, m)).toEqual([{ v: 1, g: MARIENE_74, t: 74, p: null }]);
      expect(r.refeitas).toEqual([]); // linha nova: não há "antes"
      // linha que JÁ existia incoerente (legado: total 74, tamanhos de 1044) e chega IGUAL (mesmo pç, mesma proporção).
      // §13 (13.2; D2 "PÇ: inalterada → mantém tudo"): é linha INALTERADA — não é mais refeita calada (antes da 176000 o pc_vale a corrigia e a listava em refeitas); quem corrige o legado é a correção única (13.5).
      await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1`, [m, J(grande)]);
      const r2 = await grava(c, m, [{ variante_numero: 1, grades: grande, grade_total: 74 }], null, "pc_vale");
      expect((await ler(c, m))[0].g).toEqual(grande);
      expect(r2.refeitas).toEqual([]);
      // pç MUDADO (90 = 10 × 9, sem sobra) com os mesmos tamanhos de 1044: o pç manda — a linha incoerente é refeita pela conta (10/20/30/30) e aparece em refeitas
      const r2b = await grava(c, m, [{ variante_numero: 1, grades: grande, grade_total: 90 }], null, "pc_vale");
      expect(await ler(c, m)).toEqual([{ v: 1, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 }, t: 90, p: null }]);
      expect(r2b.refeitas[0]).toMatchObject({ variante_numero: 1, fora_antes: true, depois: { grade_total: 90 } });
      // coerente em pc_vale: respeita os tamanhos que vieram (não destrincha)
      await grava(c, m, [{ variante_numero: 1, grades: { "34|PPP": 70, "36|PP": 4 }, grade_total: 74 }], null, "pc_vale");
      expect((await ler(c, m))[0].g).toEqual({ "34|PPP": 70, "36|PP": 4 });
      // card de revenda: pc_vale NÃO tem conta (Ruling 16) → recusa linha mudada que não fecha; coerente grava como veio
      const rv = await novoCard(c, { origem: "revenda" });
      const e = await tentaGravar(c, rv, [{ variante_numero: 1, grades: { UN: 5 }, grade_total: 9 }], null, "pc_vale");
      expect(e?.msg).toBe("grade_nao_fecha: v1 total 9 soma 5");
      await grava(c, rv, [{ variante_numero: 1, grades: { UN: 9 }, grade_total: 9 }], null, "pc_vale");
      expect(await ler(c, rv)).toEqual([{ v: 1, g: { UN: 9 }, t: 9, p: null }]);
    });
  });

  it("card que não é interno: sem conta única nem 'fora da proporção' (chave UN do acessório grava como veio); linha sem tamanhos (modo pç) recusa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const rv = await novoCard(c, { origem: "revenda", oc: true });
      await grava(c, rv, [{ variante_numero: 1, grades: { UN: 12 }, grade_total: 12 }, { variante_numero: 2, grades: { "40|M": 3, "42|G": 2 } }]);
      expect((await ler(c, rv)).map((x) => [x.v, x.t, x.p])).toEqual([[1, 12, null], [2, 5, null]]); // sem captura da Programada (revenda)
      const e = await tentaGravar(c, rv, [{ variante_numero: 1, grade_total: 12 }]);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^grade_pc_so_interno: v1/);
      expect(e?.msg).toMatch(ASCII);
      const imp = await novoCard(c, { origem: "importado" });
      expect((await tentaGravar(c, imp, [{ variante_numero: 1, grade_total: 5 }]))?.msg).toMatch(/^grade_pc_so_interno/);
    });
  });

  // ───────────────────────────────────────────── Programada ─────────────────────────────────────────────
  it("Programada preservada; segue a cor quando de=3 vira 2 (o `de` explícito vence o implícito); cor nova nasce sem; linha que sai leva a Programada junto", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { oc: true });
      const P1 = { "34|PPP": 5, "36|PP": 5 }, P2 = { "34|PPP": 2, "36|PP": 3 }, P3 = { "34|PPP": 7, "36|PP": 1 };
      await semeia(c, m, [
        { v: 1, g: { "34|PPP": 6, "36|PP": 6 }, t: 12, p: P1 },
        { v: 2, g: { "34|PPP": 1 }, t: 1, p: P2 },
        { v: 3, g: { "34|PPP": 4, "36|PP": 4 }, t: 8, p: P3 },
      ]);
      // a cor 2 saiu: a 3 vira 2 (`de` = 3) e carrega a Programada dela; a 1 muda a grade e MANTÉM a Programada
      await grava(c, m, [
        { variante_numero: 1, grades: { "34|PPP": 9, "36|PP": 9 }, grade_total: 18 },
        { variante_numero: 2, de: 3, grades: { "34|PPP": 4, "36|PP": 4 }, grade_total: 8 },
      ]);
      expect(await ler(c, m)).toEqual([
        { v: 1, g: { "34|PPP": 9, "36|PP": 9 }, t: 18, p: P1 },
        { v: 2, g: { "34|PPP": 4, "36|PP": 4 }, t: 8, p: P3 },
      ]);
      // uma cor NOVA no número 5 (sem `de` e sem linha antiga 5) nasce SEM Programada (o card já tem Programada: sem captura)
      await grava(c, m, [
        { variante_numero: 1, grades: { "34|PPP": 9, "36|PP": 9 }, grade_total: 18 },
        { variante_numero: 2, grades: { "34|PPP": 4, "36|PP": 4 }, grade_total: 8 },
        { variante_numero: 5, grades: { "40|M": 3 }, grade_total: 3 },
      ]);
      expect((await ler(c, m)).map((x) => [x.v, x.p])).toEqual([[1, P1], [2, P3], [5, null]]);
      // `de` explícito vence o implícito: [{vn 1, de 2}, {vn 2}] → a linha 2 NOVA (não leva a antiga 2, que a linha 1 reivindicou)
      await grava(c, m, [
        { variante_numero: 1, de: 2, grades: { "34|PPP": 1 }, grade_total: 1 },
        { variante_numero: 2, grades: { "34|PPP": 2 }, grade_total: 2 },
      ]);
      expect((await ler(c, m)).map((x) => [x.v, x.t, x.p])).toEqual([[1, 1, P3], [2, 2, null]]);
    });
  });

  it("captura (R3): OC enviada, card sem meta ganha a 1ª grade com peças → Programada = grade; revenda não captura; card que já tinha peças não captura", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // interno + Ordem enviada, sem grade nenhuma: a 1ª grade vira a meta de toda linha COM peças
      const m = await novoCard(c, { oc: true });
      const g1 = { "34|PPP": 5, "36|PP": 5 }, g2 = { "38|P": 7 };
      await grava(c, m, [{ variante_numero: 1, grades: g1, grade_total: 10 }, { variante_numero: 2, grades: g2, grade_total: 7 }]);
      expect(await ler(c, m)).toEqual([{ v: 1, g: g1, t: 10, p: g1 }, { v: 2, g: g2, t: 7, p: g2 }]);
      // depois disso a meta NUNCA some nem acompanha: muda a grade, a Programada fica
      await grava(c, m, [{ variante_numero: 1, grades: { "34|PPP": 8 }, grade_total: 8 }, { variante_numero: 2, grades: g2, grade_total: 7 }]);
      expect((await ler(c, m)).map((x) => x.p)).toEqual([g1, g2]);
      // lista vazia e depois grade de novo: a Programada se foi junto com as linhas; o card não tinha peça → captura de novo (a meta nova = a grade nova)
      await grava(c, m, []);
      await grava(c, m, [{ variante_numero: 1, grades: { "40|M": 4 }, grade_total: 4 }]);
      expect((await ler(c, m))[0].p).toEqual({ "40|M": 4 });
      // sem Ordem enviada: NÃO captura (a Programada nasce pelo gatilho da Ordem, não por aqui)
      const sem = await novoCard(c, { oc: false });
      await grava(c, sem, [{ variante_numero: 1, grades: g1, grade_total: 10 }]);
      expect((await ler(c, sem))[0].p).toBeNull();
      // revenda com Ordem: não captura
      const rv = await novoCard(c, { oc: true, origem: "revenda" });
      await grava(c, rv, [{ variante_numero: 1, grades: { UN: 10 }, grade_total: 10 }]);
      expect((await ler(c, rv))[0].p).toBeNull();
      // interno com Ordem que JÁ tinha peças (legado sem meta): a captura é da 1ª grade; o legado fica para a correção única (nada de DML a toa)
      const leg = await novoCard(c, { oc: true });
      await semeia(c, leg, [{ v: 1, g: g1, t: 10 }]);
      await grava(c, leg, [{ variante_numero: 1, grades: g1, grade_total: 10 }, { variante_numero: 2, grades: g2, grade_total: 7 }]);
      expect((await ler(c, leg)).map((x) => x.p)).toEqual([null, null]);
      // Programada `{}` conta como "sem meta": card sem peça com linha vazia... (a linha sem peça não existe) → o caso é só o da Programada de outra linha
      const pr = await novoCard(c, { oc: true });
      await grava(c, pr, [{ variante_numero: 1, grades: g1, grade_total: 10 }]);
      await grava(c, pr, [{ variante_numero: 1, grades: g1, grade_total: 10 }, { variante_numero: 2, grades: g2, grade_total: 7 }]);
      expect((await ler(c, pr)).map((x) => x.p)).toEqual([g1, null]); // já havia meta numa linha: a linha nova NÃO captura
    });
  });

  // ───────────────────────────────────────────── só a diferença ─────────────────────────────────────────────
  it("conjunto igual → nenhuma DML (xmin e contadores de tupla da txn de modelo_grades/modelos, fila de custo/kanban e rev intactos); mudar de verdade escreve", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { oc: true });
      const linhas = [
        { variante_numero: 1, grades: { "34|PPP": 5, "36|PP": 5 }, grade_total: 10 },
        { variante_numero: 2, grades: { "38|P": 7 }, grade_total: 7 },
      ];
      // controle positivo: a 1ª gravação (card que ainda NAO foi escrito nesta txn) cria as linhas e sobe o rev
      const rev00 = await revDe(c, m);
      await grava(c, m, linhas);
      expect(await revDe(c, m)).toBeGreaterThan(rev00);
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [m]);
        await c.query(`DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = $1`, [m]);
      });
      const rev0 = await revDe(c, m);
      const x0 = await xmins(c, m);
      const tuplas = async () =>
        (
          await um<{ g: string; m: string }>(
            c,
            `SELECT (SELECT coalesce(n_tup_ins + n_tup_upd + n_tup_del, 0) FROM pg_stat_xact_all_tables WHERE relid = 'public.modelo_grades'::regclass)::text AS g,
                    (SELECT coalesce(n_tup_ins + n_tup_upd + n_tup_del, 0) FROM pg_stat_xact_all_tables WHERE relid = 'public.modelos'::regclass)::text AS m`,
          )
        );
      const filas = async () =>
        Number((await um<{ n: string }>(c, `SELECT ((SELECT count(*) FROM public.custo_recalculo_fila WHERE modelo_id = $1) + (SELECT count(*) FROM public.kanban_recalculo_fila WHERE modelo_id = $1))::text AS n`, [m])).n);
      const t0 = await tuplas();
      // a MESMA grade de novo (também com `_proporcoes` igual ao gravado e com a ordem das linhas trocada)
      await grava(c, m, linhas, {});
      await grava(c, m, [...linhas].reverse(), {});
      await grava(c, m, linhas, { ...(await propDe(c, m) as object) });
      expect(await tuplas()).toEqual(t0); // nenhum INSERT/UPDATE/DELETE em modelo_grades nem em modelos
      expect(await xmins(c, m)).toEqual(x0);
      expect(await revDe(c, m)).toBe(rev0);
      expect(await filas()).toBe(0);
      // mudar de verdade escreve: só a linha mudada é regravada
      await grava(c, m, [{ ...linhas[0], grades: { "34|PPP": 6, "36|PP": 5 }, grade_total: 11 }, linhas[1]]);
      const x1 = await xmins(c, m);
      expect(x1[0]).not.toBe(x0[0]);
      expect(x1[1]).toBe(x0[1]);
      expect(await tuplas()).not.toEqual(t0);
    });
  });

  it("validação das linhas: estado inválido recusa com código ASCII e nada é gravado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { prop: PROP_MARIENE });
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 2 }, t: 2 }]);
      const base = await ler(c, m);
      const casos: [string, unknown, unknown, string, RegExp][] = [
        ["lista", { a: 1 }, null, "recusa", /^grade_linhas_invalidas/],
        ["incoerente invalido", [], null, "talvez", /^grade_incoerente_invalido/],
        ["linha nao objeto", [3], null, "recusa", /^grade_linha_invalida: a linha 1/],
        ["variante_numero ausente", [{ grade_total: 3, grades: { "34|PPP": 3 } }], null, "recusa", /^grade_linha_invalida: variante_numero da linha 1/],
        ["variante_numero repetido", [{ variante_numero: 1, grades: { "34|PPP": 1 } }, { variante_numero: 1, grades: { "34|PPP": 2 } }], null, "recusa", /^grade_linha_invalida: variante_numero 1 repetido/],
        ["de repetido", [{ variante_numero: 1, de: 1, grades: { "34|PPP": 1 } }, { variante_numero: 2, de: 1, grades: { "34|PPP": 2 } }], null, "recusa", /^grade_linha_invalida: duas linhas reivindicam a mesma cor de origem \(de 1\)/],
        ["de invalido", [{ variante_numero: 1, de: "x", grades: { "34|PPP": 1 } }], null, "recusa", /^grade_linha_invalida: de da linha 1/],
        ["variante_numero que nao cabe em integer", [{ variante_numero: "9999999999", grades: { "34|PPP": 1 } }], null, "recusa", /^grade_linha_invalida: variante_numero da linha 1/],
        // `grade_total` que nao e numero: P0001 ASCII (antes: o 22P02 cru do ::numeric), nada gravado - nem a linha valida que vem antes
        ["grade_total texto", [{ variante_numero: 1, grades: { "34|PPP": 2 }, grade_total: 2 }, { variante_numero: 2, grades: { "34|PPP": 1 }, grade_total: "abc" }], null, "recusa", /^grade_linha_invalida: v2 grade_total/],
        ["grade_total objeto", [{ variante_numero: 3, grades: { "34|PPP": 1 }, grade_total: { a: 1 } }], null, "recusa", /^grade_linha_invalida: v3 grade_total/],
        ["grade_total booleano", [{ variante_numero: 3, grade_total: true }], null, "recusa", /^grade_linha_invalida: v3 grade_total/],
        ["grade_total notacao cientifica", [{ variante_numero: 4, grades: { "34|PPP": 1 }, grade_total: "1e3" }], null, "pc_vale", /^grade_linha_invalida: v4 grade_total/],
        ["grade_total fora de integer", [{ variante_numero: 5, grades: { "34|PPP": 1 }, grade_total: 99999999999 }], null, "recusa", /^grade_linha_invalida: v5 grade_total/],
        ["tamanhos somam mais que integer", [{ variante_numero: 6, grades: { "34|PPP": 2000000000, "36|PP": 2000000000 } }], null, "recusa", /^grade_linha_invalida: v6 soma dos tamanhos fora do limite/],
      ];
      for (const [nome, linhas, prop, inc, re] of casos) {
        const e = await tentaGravar(c, m, linhas, prop, inc);
        expect(e?.code, nome).toBe("P0001");
        expect(e?.msg, nome).toMatch(re);
        expect(e?.msg, nome).toMatch(ASCII);
      }
      const inexistente = await tenta(c, () => grava(c, "00000000-0000-4000-8000-0000000000e1", []));
      expect(inexistente?.msg).toBe("grade_modelo_inexistente");
      expect(await ler(c, m)).toEqual(base);
    });
  });

  // ───────────────────────────────────────────── _e1_t1_compactar ─────────────────────────────────────────────
  it("_e1_t1_compactar: cores 2 e 4 → 1 e 2 com grade (e Programada), oc_links e cad_grades (CAD não enviado) acompanhando; já contíguo = nenhuma DML", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b"], [["a", "a"], ["b", "b"]]);
      const m = await novoCard(c, { oc: true });
      await bloco(c, m, fx, "tecido", 1, [["a", 2, null], ["b", 4, null]]);
      const P2 = { "34|PPP": 1 }, P4 = { "36|PP": 2 };
      await semeia(c, m, [{ v: 2, g: { "34|PPP": 3 }, t: 3, p: P2 }, { v: 4, g: { "36|PP": 5 }, t: 5, p: P4 }]);
      const { oc, item } = await semJwt(c, async () => {
        const o = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido (tenant_id, numero_pedido) VALUES ($1, 'ITEST-E1B2') RETURNING id`, [T])).id;
        const it = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, quantidade_pedida) VALUES ($1, $2, 50) RETURNING id`, [o, fx.art])).id;
        return { oc: o, item: it };
      });
      expect(oc).toBeTruthy();
      const cad = await cadComT1(c, m, fx, [["a", 2], ["b", 4]], [[2, "cor_a", 3], [4, "cor_b", 5]]);
      await semJwt(c, async () => {
        for (const [ord, qtd] of [[2, 10], [4, 20]]) {
          await c.query(
            `INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade) VALUES ($1, $2, 'tecido', 1, $3, $4, $5, $6, 1)`,
            [T, m, ord, fx.vt[ord === 2 ? "a" : "b"], item, qtd],
          );
        }
      });
      const r = await um<{ r: Record<string, number> }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [m]);
      expect(r.r).toEqual({ "2": 1, "4": 2 });
      const ordens = (await c.query(`SELECT mtv.ordem, vt.nome_variante AS n FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id WHERE mt.modelo_id = $1 ORDER BY mtv.ordem`, [m])).rows;
      expect(ordens).toEqual([{ ordem: 1, n: "a" }, { ordem: 2, n: "b" }]);
      expect(await ler(c, m)).toEqual([{ v: 1, g: { "34|PPP": 3 }, t: 3, p: P2 }, { v: 2, g: { "36|PP": 5 }, t: 5, p: P4 }]); // grade e Programada seguem a cor
      const links = (await c.query(`SELECT ordem, quantidade_m::float AS q FROM public.modelo_tecido_oc_links WHERE modelo_id = $1 ORDER BY ordem`, [m])).rows;
      expect(links).toEqual([{ ordem: 1, q: 10 }, { ordem: 2, q: 20 }]);
      const cg = (await c.query(`SELECT variante_numero AS v, grade_total_planejada AS t FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero`, [cad])).rows;
      expect(cg).toEqual([{ v: 1, t: 3 }, { v: 2, t: 5 }]);
      // ruling 21: o T1 do CAD acompanha POR COR (variante_tecido_id) e a cad_grade de cada cor continua sendo a DELA
      expect(await ctvDoCad(c, cad)).toEqual([[1, "a"], [2, "b"]]);
      expect(await cadGrades(c, cad)).toEqual([[1, "cor_a"], [2, "cor_b"]]);
      // já contíguo: devolve {} e não escreve nada (BOM, grade do card e CAD)
      const f0 = await fotoFisica(c, m);
      expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [m])).r).toEqual({});
      expect(await fotoFisica(c, m)).toEqual(f0);
    });
  });

  it("_e1_t1_compactar: cores 2,3,4 → 1,2,3 sem esbarrar nos unique (oc_links e cad_grades em 2 fases); card enviado à Explosão/revenda = {} sem mexer", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["a", "a"], ["b", "b"], ["c", "c"]]);
      const mk = async (o: CardOpts) => {
        const m = await novoCard(c, o);
        await bloco(c, m, fx, "tecido", 1, [["a", 2, null], ["b", 3, null], ["c", 4, null]]);
        await semeia(c, m, [{ v: 2, g: { "34|PPP": 2 }, t: 2 }, { v: 3, g: { "34|PPP": 3 }, t: 3 }, { v: 4, g: { "34|PPP": 4 }, t: 4 }]);
        return m;
      };
      const m = await mk({});
      const item = await semJwt(c, async () => {
        const o = (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido (tenant_id, numero_pedido) VALUES ($1, 'ITEST-E1B2b') RETURNING id`, [T])).id;
        return (await um<{ id: string }>(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, quantidade_pedida) VALUES ($1, $2, 50) RETURNING id`, [o, fx.art])).id;
      });
      const cad = await cadComT1(c, m, fx, [["a", 2], ["b", 3], ["c", 4]], [[2, "cor_a", 2], [3, "cor_b", 3], [4, "cor_c", 4]]);
      await semJwt(c, async () => {
        for (const [o, n] of [[2, "a"], [3, "b"], [4, "c"]] as [number, string][]) {
          await c.query(
            `INSERT INTO public.modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade) VALUES ($1, $2, 'tecido', 1, $3::int, $4, $5, $6::numeric, 1)`,
            [T, m, o, fx.vt[n], item, o],
          );
        }
      });
      const r = await um<{ r: Record<string, number> }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [m]);
      expect(r.r).toEqual({ "2": 1, "3": 2, "4": 3 });
      expect((await ler(c, m)).map((x) => [x.v, x.t])).toEqual([[1, 2], [2, 3], [3, 4]]);
      expect((await c.query(`SELECT ordem, quantidade_m::int AS q FROM public.modelo_tecido_oc_links WHERE modelo_id = $1 ORDER BY ordem`, [m])).rows).toEqual([{ ordem: 1, q: 2 }, { ordem: 2, q: 3 }, { ordem: 3, q: 4 }]);
      expect((await c.query(`SELECT variante_numero AS v, grade_total_planejada AS t FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero`, [cad])).rows).toEqual([{ v: 1, t: 2 }, { v: 2, t: 3 }, { v: 3, t: 4 }]);
      expect(await ctvDoCad(c, cad)).toEqual([[1, "a"], [2, "b"], [3, "c"]]);
      expect(await cadGrades(c, cad)).toEqual([[1, "cor_a"], [2, "cor_b"], [3, "cor_c"]]);
      // card já enviado à Explosão e card de revenda: no-op {} (nenhuma escrita)
      for (const o of [{ enviadoCad: true }, { origem: "revenda" }]) {
        const x = await mk(o);
        const x0 = await xmins(c, x);
        expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [x])).r, JSON.stringify(o)).toEqual({});
        expect(await xmins(c, x)).toEqual(x0);
        expect((await ler(c, x)).map((l) => l.v)).toEqual([2, 3, 4]);
      }
      // sem Tecido 1: {}
      const sem = await novoCard(c);
      expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [sem])).r).toEqual({});
    });
  });

  it("compactar com linha em cq_variantes / cq_pos_variantes / direcionamento / direcionamento_lojas (ou CAD já cortado, ou grade sem cor no destino) → P0001 renumerar_bloqueado: <tabela>; nada muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b"], [["a", "a"], ["b", "b"]]);
      const mk = async () => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["a", 2, null], ["b", 4, null]]);
        await semeia(c, m, [{ v: 2, g: { "34|PPP": 3 }, t: 3 }, { v: 4, g: { "36|PP": 5 }, t: 5 }]);
        const cad = await cadComT1(c, m, fx, [["a", 2], ["b", 4]], [[2, "cor_a", 3], [4, "cor_b", 5]]);
        return { m, cad };
      };
      const checa = async (m: string, esperado: string) => {
        const x0 = await xmins(c, m);
        const e = await tenta(c, () => um(c, `SELECT public._e1_t1_compactar($1::uuid)`, [m]));
        expect(e?.code, esperado).toBe("P0001");
        expect(e?.msg, esperado).toBe(`renumerar_bloqueado: ${esperado}`);
        expect(await xmins(c, m)).toEqual(x0);
        expect((await ler(c, m)).map((l) => l.v)).toEqual([2, 4]);
        expect((await c.query(`SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 ORDER BY 1`, [m])).rows.map((r) => r.ordem)).toEqual([2, 4]);
      };
      // cq_variantes
      let k = await mk();
      const cq = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.controle_qualidade (cad_id, tenant_id, status) VALUES ($1, $2, 'pendente') RETURNING id`, [k.cad, T])).id);
      await semJwt(c, () => c.query(`INSERT INTO public.cq_variantes (controle_qualidade_id, variante_numero, etapa, grades, grade_total) VALUES ($1, 2, 'pre', '{}'::jsonb, 0)`, [cq]));
      await checa(k.m, "cq_variantes");
      // cq_pos_variantes
      k = await mk();
      const cq2 = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.controle_qualidade (cad_id, tenant_id, status) VALUES ($1, $2, 'pendente') RETURNING id`, [k.cad, T])).id);
      const pt = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.producao_terceirizados (cad_id, tenant_id) VALUES ($1, $2) RETURNING id`, [k.cad, T])).id);
      await semJwt(c, () => c.query(`INSERT INTO public.cq_pos_variantes (controle_qualidade_id, producao_terceirizado_id, variante_numero, etapa, grades, grade_total) VALUES ($1, $2, 2, 'pos', '{}'::jsonb, 0)`, [cq2, pt]));
      await checa(k.m, "cq_pos_variantes");
      // direcionamento (legado) e direcionamento_lojas
      k = await mk();
      await semJwt(c, () => c.query(`INSERT INTO public.direcionamento (cad_id, tenant_id, variante_numero) VALUES ($1, $2, 2)`, [k.cad, T]));
      await checa(k.m, "direcionamento");
      k = await mk();
      const loja = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, 'ITEST E1B2') RETURNING id`, [T])).id);
      await semJwt(c, () => c.query(`INSERT INTO public.direcionamento_lojas (tenant_id, cad_id, loja_id, variante_numero, grades) VALUES ($1, $2, $3, 2, '{}'::jsonb)`, [T, k.cad, loja]));
      await checa(k.m, "direcionamento_lojas");
      // CAD já cortado (com enviado_cad falso: dado incoerente, mas não se renumera)
      k = await mk();
      await semJwt(c, () => c.query(`UPDATE public.cad SET enviado_corte = true WHERE id = $1`, [k.cad]));
      await checa(k.m, "cad_enviado_corte");
      // grade SEM cor (variante_numero que não é ordem do T1) num número que seria destino da renumeração (1): não decide por ninguém
      k = await mk();
      await semeia(c, k.m, [{ v: 1, g: { "40|M": 1 }, t: 1 }]);
      const x0 = await xmins(c, k.m);
      const e = await tenta(c, () => um(c, `SELECT public._e1_t1_compactar($1::uuid)`, [k.m]));
      expect(e?.msg).toBe("renumerar_bloqueado: grade_sem_cor");
      expect(await xmins(c, k.m)).toEqual(x0);
    });
  });

  it("compactar (ruling 21): cad_grades SEM cor no T1 do CAD (os 3 cards reais: BOM {1,2,4}, cad_grades {2,3,4,5}) saem e o resto compacta; o T1 do CAD e a grade acompanham a cor", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["a", "a"], ["b", "b"], ["c", "c"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["a", 1, null], ["b", 2, null], ["c", 4, null]]);
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 1 }, t: 1 }, { v: 2, g: { "34|PPP": 2 }, t: 2 }, { v: 4, g: { "34|PPP": 4 }, t: 4 }]);
      // o CAD tem as 3 cores do BOM (mesma numeração) e cad_grades {2,3,4,5}: 3 e 5 não são cor de ninguém (órfãs); 4 (cor c) cairia em cima da órfã 3
      const cad = await cadComT1(c, m, fx, [["a", 1], ["b", 2], ["c", 4]], [[2, "cor_b", 2], [3, "orfa_3", 3], [4, "cor_c", 4], [5, "orfa_5", 5]]);
      const r = await um<{ r: Record<string, number> }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [m]);
      expect(r.r).toEqual({ "4": 3 });
      expect(await cadGrades(c, cad)).toEqual([[2, "cor_b"], [3, "cor_c"]]); // órfãs apagadas; a cor c foi para o 3 com a grade DELA
      expect(await ctvDoCad(c, cad)).toEqual([[1, "a"], [2, "b"], [3, "c"]]);
      expect((await ler(c, m)).map((x) => [x.v, x.t])).toEqual([[1, 1], [2, 2], [3, 4]]);
      // já compacto: a 2ª chamada não escreve mais nada
      const f0 = await fotoFisica(c, m);
      expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [m])).r).toEqual({});
      expect(await fotoFisica(c, m)).toEqual(f0);
    });
  });

  it("compactar (ruling 21): o CAD é remapeado POR COR e nunca por número (numeração do CAD ≠ a do BOM); a grade do CAD fica com a cor dela", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b"], [["a", "a"], ["b", "b"]]);
      const mk = async (cadVars: [string, number][], cadGr: [number, string, number][]) => {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["a", 2, null], ["b", 4, null]]); // BOM: a=2, b=4 -> a=1, b=2
        await semeia(c, m, [{ v: 2, g: { "34|PPP": 2 }, t: 2 }, { v: 4, g: { "34|PPP": 4 }, t: 4 }]);
        return { m, cad: await cadComT1(c, m, fx, cadVars, cadGr) };
      };
      // (i) o CAD já está contíguo (a=1, b=2): o mapa por NÚMERO do BOM ({2:1, 4:2}) levaria a grade da cor b (vn 2) para o 1 — por cor nada muda no CAD
      let k = await mk([["a", 1], ["b", 2]], [[1, "cor_a", 1], [2, "cor_b", 2]]);
      expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [k.m])).r).toEqual({ "2": 1, "4": 2 });
      expect(await ctvDoCad(c, k.cad)).toEqual([[1, "a"], [2, "b"]]);
      expect(await cadGrades(c, k.cad)).toEqual([[1, "cor_a"], [2, "cor_b"]]);
      // (ii) o CAD numera ao contrário (a=4, b=2): a cor a vai 4 -> 1, a b fica no 2; a grade de cada uma vai junto
      k = await mk([["a", 4], ["b", 2]], [[2, "cor_b", 2], [4, "cor_a", 4]]);
      await um(c, `SELECT public._e1_t1_compactar($1::uuid)`, [k.m]);
      expect(await ctvDoCad(c, k.cad)).toEqual([[1, "a"], [2, "b"]]);
      expect(await cadGrades(c, k.cad)).toEqual([[1, "cor_a"], [2, "cor_b"]]);
      // (iii) sem CAD: só o BOM e a grade do card
      const sem = await novoCard(c);
      await bloco(c, sem, fx, "tecido", 1, [["a", 2, null], ["b", 4, null]]);
      await semeia(c, sem, [{ v: 2, g: { "34|PPP": 2 }, t: 2 }]);
      expect((await um<{ r: unknown }>(c, `SELECT public._e1_t1_compactar($1::uuid) AS r`, [sem])).r).toEqual({ "2": 1, "4": 2 });
      expect((await ler(c, sem)).map((x) => x.v)).toEqual([1]);
    });
  });

  it("compactar (ruling 21): CAD cujas cores do T1 NÃO são as do BOM → P0001 renumerar_bloqueado: cad_diverge, antes de qualquer DML (BOM, grade e CAD intactos)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["a", "b", "c"], [["a", "a"], ["b", "b"], ["c", "c"]]);
      const casos: [string, [string, number][] | null, [string, number][] | undefined][] = [
        ["CAD com uma cor a MAIS", [["a", 2], ["b", 4], ["c", 5]], undefined],
        ["CAD com uma cor a MENOS", [["a", 2]], undefined],
        ["CAD sem cad_tecidos", null, undefined],
        ["CAD com outra cor no lugar da b", [["a", 2], ["c", 4]], undefined],
        ["CAD com a mesma cor repetida", [["a", 2], ["a", 3], ["b", 4]], undefined],
        ["CAD com ordem repetida", [["a", 2], ["b", 2]], undefined],
      ];
      for (const [nome, vars] of casos) {
        const m = await novoCard(c);
        await bloco(c, m, fx, "tecido", 1, [["a", 2, null], ["b", 4, null]]);
        await semeia(c, m, [{ v: 2, g: { "34|PPP": 2 }, t: 2 }, { v: 4, g: { "34|PPP": 4 }, t: 4 }]);
        const cad = await cadComT1(c, m, fx, vars, [[2, "cor_a", 2], [4, "cor_b", 4]]);
        const f0 = await fotoFisica(c, m);
        const e = await tenta(c, () => um(c, `SELECT public._e1_t1_compactar($1::uuid)`, [m]));
        expect(e?.code, nome).toBe("P0001");
        expect(e?.msg, nome).toBe("renumerar_bloqueado: cad_diverge");
        expect(await fotoFisica(c, m), `${nome}: nada muda`).toEqual(f0);
        expect(await cadGrades(c, cad), nome).toEqual([[2, "cor_a"], [4, "cor_b"]]); // as cad_grades (inclusive as que seriam órfãs) NÃO foram apagadas
      }
    });
  });

  // ───────────────────────────────────────────── _e1_card_ligar_forros ─────────────────────────────────────────────
  it("ligar forros: sem complementa e com par de cor base → ganha a ligação; sem par → NULL; com lista à mão → intocada e reivindica a cor; entretela intocada (ruling 28); só interno; idempotente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const fx = await fixture(c, ["x", "y", "z", "w"], [["t1x", "x"], ["t1y", "y"], ["t1z", "z"], ["fx", "x", "forro"], ["fw", "w", "forro"], ["fy3", "y", "forro"], ["fz", "z", "forro"], ["fy5", "y", "forro2"], ["ex", "x", "ent"]]);
      const m = await novoCard(c);
      await bloco(c, m, fx, "tecido", 1, [["t1x", 1, null], ["t1y", 2, null], ["t1z", 3, null]]);
      // forro (bloco 2): F1 cor X (auto), F2 cor W sem par, F3 cor Y com lista à mão [t1z], F4 cor Z (a t1z já é de F3 a mão), F5 cor Y (auto → t1y)
      await bloco(c, m, fx, "forro", 2, [["fx", 1, null], ["fw", 2, null], ["fy3", 3, ["t1z"]], ["fz", 4, null], ["fy5", 5, null]], fx.artF);
      // entretela (bloco 3): cor X → também ligada (todo bloco fora do T1)
      await bloco(c, m, fx, "entretela", 3, [["ex", 1, null]], fx.artE);
      const compl = async () =>
        Object.fromEntries(
          (
            await c.query(
              `SELECT vt.nome_variante AS n, mtv.complementa_variante_ids AS l FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                 JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id WHERE mt.modelo_id = $1 AND NOT (mt.tipo = 'tecido' AND mt.numero = 1)`,
              [m],
            )
          ).rows.map((r) => [r.n, r.l]),
        ) as Record<string, string[] | null>;
      await c.query(`SELECT public._e1_card_ligar_forros($1::uuid)`, [m]);
      const v = fx.vt;
      // `ex: null`: ruling 28 (E1 T4, 160000) — a ENTRETELA fica INTOCADA (o Plan. Tecido só tem tecido e forro); o texto da 140000 a ligava (`ex: [t1x]`) — com a cadeia viva vale a da 160000, não a 176000
      expect(await compl()).toEqual({ fx: [v.t1x], fw: null, fy3: [v.t1z], fz: null, fy5: [v.t1y], ex: null });
      // idempotente: a 2ª chamada não escreve (ctid das linhas do BOM igual)
      const xm = async () => (await c.query(`SELECT mtv.id::text AS i, mtv.ctid::text AS x FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 ORDER BY 1`, [m])).rows;
      const x0 = await xm();
      await c.query(`SELECT public._e1_card_ligar_forros($1::uuid)`, [m]);
      expect(await xm()).toEqual(x0);
      // card de revenda: não mexe
      const rv = await novoCard(c, { origem: "revenda" });
      await bloco(c, rv, fx, "tecido", 1, [["t1x", 1, null]]);
      await bloco(c, rv, fx, "forro", 2, [["fx", 1, null]], fx.artF);
      await c.query(`SELECT public._e1_card_ligar_forros($1::uuid)`, [rv]);
      expect(Object.values(await (async () => (await c.query(`SELECT mtv.complementa_variante_ids AS l FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id WHERE mt.modelo_id = $1 AND mt.tipo = 'forro'`, [rv])).rows)())).toEqual([{ l: null }]);
    });
  });

  // ───────────────────────────────────────────── os 6 gravadores redefinidos ─────────────────────────────────────────────
  it("salvar_card_planejamento ponta a ponta (papel authenticated): BOM + CAD numa txn grava pela gravação única; Programada capturada no 1º Salvar e intacta no 2º", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const U = "e1b20000-0000-4000-8000-0000000000a1";
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E1B2 comum', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U, T, `${U}@teste`]);
      await semJwt(c, async () => {
        for (const mod of ["criacao", "entrada_saida"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U]);
        for (const pg of ["criacao_planejamento", "criacao_desenvolvimento"]) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U, T, pg]);
      });
      const fx = await fixture(c, ["a", "b", "c"], [["v1a", "a"], ["v1b", "b"], ["v1c", "c"]]);
      const m = await novoCard(c, { oc: true });
      const SQL = `select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
      const salva = async (bom: unknown, cad: unknown) => {
        await c.query("SAVEPOINT e1b2_scp");
        try {
          await c.query("SET LOCAL ROLE authenticated");
          await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
          const r = await c.query(SQL, [m, J(bom), J(cad)]);
          await c.query("RESET ROLE");
          await c.query("RELEASE SAVEPOINT e1b2_scp");
          return { ok: true as const, r: r.rows[0].r };
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT e1b2_scp");
          await c.query("RELEASE SAVEPOINT e1b2_scp");
          const er = e as { code?: string; message?: string };
          return { ok: false as const, code: String(er.code ?? ""), msg: String(er.message ?? "") };
        }
      };
      const tec = { artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12, variantes: [fx.vt.v1a, fx.vt.v1b] };
      const g1 = [{ variante_numero: 1, grades: { "34|PPP": 5, "36|PP": 5 }, grade_total: 10 }, { variante_numero: 2, grades: { "34|PPP": 2, "36|PP": 3 }, grade_total: 5 }];
      const r1 = await salva({ tecidos: [tec], aviamentos: [], grades: g1 }, null);
      expect(r1.ok, JSON.stringify(r1)).toBe(true);
      expect(await ler(c, m)).toEqual([
        { v: 1, g: g1[0].grades, t: 10, p: g1[0].grades },
        { v: 2, g: g1[1].grades, t: 5, p: g1[1].grades },
      ]); // total = soma e Programada capturada (card com Ordem que ganhou a 1ª grade)
      // 2º Salvar: BOM com 3 cores e a grade da 1 mudada + CAD na mesma transação; a Programada segue intacta
      const tec3 = { ...tec, variantes: [fx.vt.v1a, fx.vt.v1b, fx.vt.v1c] };
      const g2 = [
        { variante_numero: 1, grades: { "34|PPP": 6, "36|PP": 6 }, grade_total: 12 },
        { variante_numero: 2, grades: { "34|PPP": 2, "36|PP": 3 }, grade_total: 5 },
        { variante_numero: 3, grades: { "40|M": 4 }, grade_total: 4 },
      ];
      const cad = {
        tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1.4, loss_percent_cad: 6, custo_cad: 14, tamanho_folha: 1.8, variantes: [fx.vt.v1a, fx.vt.v1b, fx.vt.v1c].map((id, i) => ({ variante_tecido_id: id, ordem: i + 1, multiplicador: 1, quantidade_folhas: 1, metragem_planejada: 1, metragem_enviada: 0 })) }],
        grades: g2, aviamentos: [], etiquetas: [], proporcoes: { "34|PPP": 1, "36|PP": 1 }, observacoes_molde: null, data_previsao_corte: null,
      };
      const r2 = await salva({ tecidos: [tec3], aviamentos: [], grades: g2 }, cad);
      expect(r2.ok, JSON.stringify(r2)).toBe(true);
      expect(await ler(c, m)).toEqual([
        { v: 1, g: g2[0].grades, t: 12, p: g1[0].grades }, // a grade mudou, a Programada NÃO
        { v: 2, g: g2[1].grades, t: 5, p: g1[1].grades },
        { v: 3, g: g2[2].grades, t: 4, p: null }, // cor nova: sem meta (o card já tinha)
      ]);
      expect(await propDe(c, m)).toEqual({ "34|PPP": 1, "36|PP": 1 }); // a proporção do CAD gravou
      const cg = (await c.query(`SELECT cg.variante_numero AS v, cg.grade_total_planejada AS t, cg.grades_planejadas AS g FROM public.cad_grades cg JOIN public.cad ON cad.id = cg.cad_id WHERE cad.modelo_id = $1 ORDER BY 1`, [m])).rows;
      expect(cg).toEqual([{ v: 1, t: 12, g: g2[0].grades }, { v: 2, t: 5, g: g2[1].grades }, { v: 3, t: 4, g: g2[2].grades }]); // cad_grades copiam o RESULTADO
      // 3º: linha MUDADA que não fecha pelo Planejamento → o Salvar inteiro recusa (nada grava)
      const ruim = [{ variante_numero: 1, grades: { "34|PPP": 1, "36|PP": 1 }, grade_total: 74 }, g2[1], g2[2]];
      const r3 = await salva({ tecidos: [tec3], aviamentos: [], grades: ruim }, null);
      expect(r3.ok).toBe(false);
      if (!r3.ok) expect(r3.msg).toBe("grade_nao_fecha: v1 total 74 soma 2");
      expect((await ler(c, m))[0]).toMatchObject({ v: 1, t: 12 });
    });
  });

  it("_salvar_grade_revenda_core: revenda grava pela gravação única (total = soma, recusa linha mudada que não fecha) e PRESERVA a Programada que antes sumia", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = await novoCard(c, { origem: "revenda", oc: true });
      const PU = { UN: 4 };
      await semeia(c, m, [{ v: 1, g: { UN: 5 }, t: 5, p: PU }]);
      await comoUsuario(c, USER_TESTE);
      await c.query(`SELECT public._salvar_grade_revenda_core($1::uuid, $2::jsonb, null)`, [m, J([{ variante_numero: 1, grades: { UN: 9 }, grade_total: 9 }, { variante_numero: 2, grades: { "40|M": 2, "42|G": 1 } }])]);
      expect(await ler(c, m)).toEqual([{ v: 1, g: { UN: 9 }, t: 9, p: PU }, { v: 2, g: { "40|M": 2, "42|G": 1 }, t: 3, p: null }]);
      const e = await tenta(c, () => c.query(`SELECT public._salvar_grade_revenda_core($1::uuid, $2::jsonb, null)`, [m, J([{ variante_numero: 1, grades: { UN: 1 }, grade_total: 7 }])]));
      expect(e?.msg).toBe("grade_nao_fecha: v1 total 7 soma 1");
      // grade vazia (estado completo) apaga, como o DELETE de antes
      await c.query(`SELECT public._salvar_grade_revenda_core($1::uuid, '[]'::jsonb, null)`, [m]);
      expect(await ler(c, m)).toEqual([]);
    });
  });

  it("replicar e importar: grade coerente na cópia (replicar = 'pc_vale', importar = 'recusa')", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // ---- replicar: o original tem 1 linha legada incoerente (74 / tamanhos de 1044), 1 coerente e 1 sem peça
      const o = await novoCard(c, { prop: PROP_MARIENE, oc: true });
      const grande = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 };
      await semeia(c, o, [{ v: 1, g: grande, t: 74, p: { "34|PPP": 1 } }, { v: 2, g: { "34|PPP": 3, "36|PP": 3 }, t: 6 }]);
      await semJwt(c, () => c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 3, '{"34|PPP":0}'::jsonb, 0)`, [o]));
      const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, 'ITEST E1B2 rep', 'rascunho') RETURNING id`, [T])).id;
      await comoUsuario(c, USER_TESTE); // o Replicar roda com o JWT de um usuário da loja (gatilhos leem get_user_tenant_id)
      const rep = await um<{ out: { origem_modelo_id: string; novo_modelo_id: string }[] }>(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], null::integer) AS out`, [T, col, o]);
      const novo = rep.out[0].novo_modelo_id;
      expect(await ler(c, novo)).toEqual([
        { v: 1, g: MARIENE_74, t: 74, p: null }, // refeita pela proporção do original; a Programada NÃO é copiada
        { v: 2, g: { "34|PPP": 3, "36|PP": 3 }, t: 6, p: null },
      ]);
      expect((await ler(c, o)).length).toBe(3); // o original não foi tocado
      // ---- importar: planilha com grade coerente cria o card com a grade (variante 1); a que não fecha recusa e não cria o card
      await comoUsuario(c, USER_TESTE);
      const cat = (await um<{ id: string }>(c, `SELECT id FROM public.categorias_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T]))?.id
        ?? (await um<{ id: string }>(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST E1B2 cat') RETURNING id`, [T])).id;
      const importa = (nome: string, grades: unknown) =>
        c.query(`SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb) AS r`, [J({ nome, categoria_principal_id: cat }), J(grades)]);
      const ok = (await importa("ITEST E1B2 import ok", [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, grade_total: 91 }])).rows[0].r as { modelo_id: string; acao: string };
      expect(ok.acao).toBe("criado");
      expect(await ler(c, ok.modelo_id)).toEqual([{ v: 1, g: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, t: 91, p: null }]);
      const e = await tenta(c, () => importa("ITEST E1B2 import ruim", [{ variante_numero: 1, grades: { "34|PPP": 10 }, grade_total: 74 }]));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toBe("grade_nao_fecha: v1 total 74 soma 10");
      expect((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM public.modelos WHERE nome = 'ITEST E1B2 import ruim'`)).n).toBe("0"); // o card novo também não nasceu
      // sem variante_numero na linha da planilha: padrão 1 (como antes)
      const sem = (await importa("ITEST E1B2 import sem vn", [{ grades: { "36|PP": 2 }, grade_total: 2 }])).rows[0].r as { modelo_id: string };
      expect((await ler(c, sem.modelo_id)).map((l) => l.v)).toEqual([1]);
    });
  });

  it("_aplicar_plan_tecido_grade_core: pc_vale (o pç manda), variantes que o plano não traz saem e `changed` só quando o conjunto mudou", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const o = await novoCard(c, { prop: PROP_MARIENE });
      const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, 'ITEST E1B2 apl', 'rascunho') RETURNING id`, [T])).id;
      await comoUsuario(c, USER_TESTE);
      const rep = await um<{ out: { novo_modelo_id: string; slot_id: string }[] }>(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, ARRAY[$3]::uuid[], null::integer) AS out`, [T, col, o]);
      const { novo_modelo_id: m, slot_id: slot } = rep.out[0];
      await semeia(c, m, [{ v: 1, g: { "34|PPP": 1 }, t: 1 }, { v: 9, g: { "34|PPP": 2 }, t: 2 }]);
      await comoUsuario(c, USER_TESTE);
      const aplica = async (variantes: unknown) => (await um<{ r: { changed: boolean } }>(c, `SELECT public._aplicar_plan_tecido_grade_core($1::uuid, $2::jsonb) AS r`, [slot, J(variantes)])).r;
      const grande = { "34|PPP": 100, "36|PP": 200, "38|P": 300, "40|M": 444 };
      const a = await aplica([{ ordem: 1, grade_total: 74, grades: grande }, { ordem: 2, grade_total: 6, grades: { "34|PPP": 3, "36|PP": 3 } }]);
      expect(a.changed).toBe(true);
      expect((await ler(c, m)).map((x) => [x.v, x.t, x.g])).toEqual([[1, 74, MARIENE_74], [2, 6, { "34|PPP": 3, "36|PP": 3 }]]); // 9 saiu (o plano não a traz)
      const x0 = await xmins(c, m);
      const b = await aplica([{ ordem: 1, grade_total: 74, grades: MARIENE_74 }, { ordem: 2, grade_total: 6, grades: { "34|PPP": 3, "36|PP": 3 } }]);
      expect(b.changed).toBe(false);
      expect(await xmins(c, m)).toEqual(x0);
    });
  });

  // ───────────────────────────────────────────── a migration ─────────────────────────────────────────────
  it("ACL e atributos: as 4 novas DEFINER, search_path=public, EXECUTE só service_role (anon/authenticated/PUBLIC sem), nenhuma sobrecarga; os 6 cores mantêm a ACL; md5 = E1_MD5", async () => {
    await withTx(async (c) => {
      await viva(c);
      const r = reg();
      expect(Object.keys(r).sort()).toEqual([...NOVAS, ...CORES].sort());
      for (const sig of NOVAS) {
        const p = await um<{ acl: string[]; sd: boolean; vol: string; cfg: string[] | null; anon: boolean; auth: boolean; sr: boolean; publico: boolean }>(
          c,
          `SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl, p.prosecdef AS sd, p.provolatile::text AS vol, p.proconfig AS cfg,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr,
                  EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=%') AS publico
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(p, sig).toEqual({ acl: ACL_NOVAS, sd: true, vol: "v", cfg: ["search_path=public"], anon: false, auth: false, sr: true, publico: false });
        expect(r[sig].antes, sig).toBeNull();
        expect(await md5Fn(c, sig), sig).toBe(r[sig].depois);
      }
      for (const sig of CORES) {
        expect(await md5Fn(c, sig), sig).toBe(r[sig].depois);
        expect(r[sig].antes, sig).not.toBeNull();
        expect(r[sig].antes, sig).not.toBe(r[sig].depois);
      }
      // os cores seguem executáveis por quem já executava (a migration não mexe em ACL deles): confere contra o estado de ANTES
      const depois = Object.fromEntries(await Promise.all(CORES.map(async (s) => [s, await aclDe(c, s)] as const)));
      await voltaE1SePreciso(c, "130000");
      for (const s of CORES) {
        expect(await md5Fn(c, s), s).toBe(r[s].antes);
        expect(await aclDe(c, s), s).toEqual(depois[s]);
      }
      // exatamente as 4 novas (sem sobrecarga nem função esquecida) — o `_down` tirou todas
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBeNull();
    });
  });

  it("trava: SÓ catálogo (nenhuma trava de tabela de public além de AccessShare, nada em auth/storage/realtime, nenhum AccessExclusive)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c, "130000"); // parte do estado de ANTES (a conta única da T1 fica de pé) para a ida ter o que criar/trocar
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
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBe(reg()[s].depois);
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novas.filter((t) => t.nsp === "public" && t.mode !== "AccessShareLock")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock")).toEqual([]);
    });
  });

  it("idempotente e volta: ida 2× / _down 2× / ida; o _down devolve exatamente os 6 ANTES e tira as 4 novas (nenhuma outra função do public muda)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c, "130000");
      const r = reg();
      const qtd = async () => Number((await um<{ n: string }>(c, "SELECT count(*)::text AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace")).n);
      const base = await qtd();
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBeNull();
      for (const s of CORES) expect(await md5Fn(c, s), s).toBe(r[s].antes);
      await aplicarArquivo(c, MIG);
      expect(await qtd()).toBe(base + 4);
      for (const s of [...NOVAS, ...CORES]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      await aplicarArquivo(c, MIG); // idempotente: tudo no DEPOIS → nada muda
      expect(await qtd()).toBe(base + 4);
      for (const s of [...NOVAS, ...CORES]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      await aplicarArquivo(c, DOWN);
      expect(await qtd()).toBe(base);
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBeNull();
      for (const s of CORES) expect(await md5Fn(c, s), s).toBe(r[s].antes);
      await aplicarArquivo(c, DOWN); // idempotente: 2ª vez = no-op
      expect(await qtd()).toBe(base);
      await aplicarArquivo(c, MIG);
      for (const s of [...NOVAS, ...CORES]) expect(await md5Fn(c, s), s).toBe(r[s].depois);
      // as 6 da T1 (conta única) não foram tocadas em nenhum passo
      for (const s of Object.keys(E1_MD5["130000"])) expect(await md5Fn(c, s), s).toBe(E1_MD5["130000"][s].depois);
    });
  });

  it("guarda: core com texto alheio, derivação já trocada pela T3, dependência da T1 mexida e estado misto → P0001 e1b2_dep (nada muda); o _down também recusa texto alheio", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await viva(c);
      const r = reg();
      const tentar = async (arq: string): Promise<{ code: string; msg: string } | null> => tenta(c, () => aplicarArquivo(c, arq));
      const def = async (sig: string) => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      // (1) um core com outro texto: a ida e o _down recusam
      const core = CORES[2];
      const dCore = await def(core);
      await c.query(dCore.replace("AS $function$", "AS $function$ /* alterado por outra frente */"));
      const alterado = await md5Fn(c, core);
      expect(alterado).not.toBe(r[core].depois);
      const e1 = await tentar(MIG);
      expect(e1?.code).toBe("P0001");
      expect(e1?.msg).toMatch(/e1b2_dep/);
      expect(await md5Fn(c, core)).toBe(alterado);
      const e1d = await tentar(DOWN);
      expect(e1d?.code).toBe("P0001");
      expect(e1d?.msg).toMatch(/e1b2_down/);
      await c.query(dCore);
      expect(await md5Fn(c, core)).toBe(r[core].depois);
      // (2) a _e1_plano_derivar substituída (a T3 faz isto): a ida recusa ("ja existe com outro texto") e o _down manda desfazer a 150000 antes
      const dDer = await def(SIG_DERIVAR);
      await c.query(dDer.replace("RETURN '[]'::jsonb;", "RETURN '[{\"tipo\":\"t3\"}]'::jsonb;"));
      const e2 = await tentar(MIG);
      expect(e2?.msg).toMatch(/e1b2_dep.*_e1_plano_derivar/);
      const e2d = await tentar(DOWN);
      expect(e2d?.msg).toMatch(/e1b2_down.*_e1_plano_derivar/);
      expect(await md5Fn(c, SIG_GRAVAR)).toBe(r[SIG_GRAVAR].depois); // o _down recusado não derrubou nada
      await c.query(dDer);
      // (3) estado misto: uma nova ausente com os cores no DEPOIS
      await c.query(`DROP FUNCTION ${SIG_FORROS}`);
      const e3 = await tentar(MIG);
      expect(e3?.msg).toMatch(/e1b2_dep.*misto/);
      await aplicarArquivo(c, DOWN); // o _down aceita estado parcial: termina o que falta
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBeNull();
      // (4) dependência da T1 mexida (`_e1_destrinchar` com outro texto): a ida recusa
      await c.query("SET LOCAL check_function_bodies = off");
      const SIG_DEP = "public._e1_destrinchar(integer,jsonb,text[],text)";
      const dDep = await def(SIG_DEP);
      await c.query(dDep.replace("AS $function$", "AS $function$ /* alterado */"));
      const e4 = await tentar(MIG);
      expect(e4?.msg).toMatch(/e1b2_dep: public\._e1_destrinchar/);
      for (const s of NOVAS) expect(await md5Fn(c, s), s).toBeNull();
    });
  });

  it("md5E1Sucessor: pino do ANTES de um core aceita o DEPOIS desta migration; outro md5 ou outra função = só o pinado", () => {
    const r = reg();
    // a cadeia segue em frente (delta da sobra: a 176000 redefine 3 destes cores de novo): os 2 primeiros degraus são o ANTES e o DEPOIS desta migration; o resto é o dos sucessores
    for (const s of CORES) {
      const cadeia = md5E1Sucessor(s, r[s].antes as string);
      expect(cadeia.slice(0, 2)).toEqual([r[s].antes, r[s].depois]);
      // sucessores em ordem de E1_MIGS: a 176000, só no replicar a 330000 (Debugger O-1), só no Salvar do Sheet e no envio, a 430000 (LOSS GERAL: conferência da Explosão) e, só no `importar_modelo_linha`, a 997500 (Deploy E, Task 5B: trava dos obrigatórios no Importar) — cada uma encadeia pelo ANTES = o DEPOIS da anterior
      const sucessores = ["176000", "330000", "430000", "997500"].map((id) => E1_MD5_CADEIA[id]?.[s]).filter((x): x is NonNullable<typeof x> => !!x);
      expect(cadeia).toEqual([r[s].antes, r[s].depois, ...sucessores.map((x) => x.depois)]);
    }
    expect(md5E1Sucessor(CORES[0].replace("public.", ""), r[CORES[0]].antes as string).slice(0, 2)).toEqual([r[CORES[0]].antes, r[CORES[0]].depois]);
    expect(md5E1Sucessor(CORES[0], "0".repeat(32))).toEqual(["0".repeat(32)]);
    expect(md5E1Sucessor("public._split_maior_resto(integer,jsonb)", r[CORES[0]].antes as string)).toEqual([r[CORES[0]].antes]);
  });
});
