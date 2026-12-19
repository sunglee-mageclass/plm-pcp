/**
 * Auditoria global — Task 4 (Deploy B): a LEITURA da Auditoria por RPC, com máscara de custo e índices.
 * Migrations `20261231650000_auditoria_leitura` (17 funções: 3 públicas + 14 auxiliares) e `20261231660000_auditoria_indices` (3 índices, CREATE INDEX CONCURRENTLY, FORA de txn);
 * plano `docs/superpowers/plans/2026-12-18-auditoria-global.md` (D2, D3, D4, D9; RF-3, RF-4, RF-7); contrato e exemplos em `.superpowers/sdd/2026-12-18-auditoria-global/task-4-report.md`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local: as migrations 600000, 610000, 620000 e 650000 são aplicadas DENTRO da txn do teste (`aplicarArquivo`: sem BEGIN/COMMIT, nunca `\i`).
 * A 660000 NÃO roda em txn (CONCURRENTLY): aqui ela é testada (a) pelo TEXTO do arquivo e (b) criando, dentro da txn, os MESMOS índices lidos do arquivo, sem CONCURRENTLY, para o EXPLAIN.
 * Os dados de teste entram por INSERT direto em `audit_log` com `created_at` explícito (dentro de uma txn o `now()` é constante) — em 2031, longe do que a cópia já tem.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { hasDb, withTx, comoUsuario, semUsuario, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as SUPER } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { AUDG_ARQUIVOS, ROOT, dropAudgSePreciso, zeraTravas, criaUsuario, comoLogin, erroDe, tentaSql, lerArquivo, UID } from "./audg-helpers";
import { MD5_650 } from "./audg-leitura-md5";
import { AREAS, AREAS_POR_TABELA, CASOS_CAMPO, COLUNAS_DINHEIRO, EXCECOES_DINHEIRO, OCS_SEGURAS, OCS_SENSIVEIS, PALAVRAS_DINHEIRO, TABELAS_DINHEIRO } from "../fixtures/audit-campos-sensiveis";
import { VERBOS } from "../fixtures/audit-verbo-casos";

const MIG650 = AUDG_ARQUIVOS["650000"].mig;
const DOWN650 = AUDG_ARQUIVOS["650000"].down;
const MIG660 = AUDG_ARQUIVOS["660000"].mig;
const DOWN660 = AUDG_ARQUIVOS["660000"].down;
const DROP660 = AUDG_ARQUIVOS["660000"].drop!;

const HELPERS = [
  "_auditoria_area(text)", "_auditoria_campo_sensivel(text,text)", "_auditoria_sem_valor(text)", "_auditoria_dados_mascarados(text,jsonb,integer)", "_auditoria_rotulo_ef(text,text)",
  "_auditoria_descricao_segura(text,text,text,text)", "_auditoria_origem_ef(text,uuid)", "_auditoria_pessoa_nome(uuid,text,text,text,text)",
  "_auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)", "_auditoria_verbo_ef(text,text,text,jsonb)", "_auditoria_verbo_grupo(text[])", "_auditoria_where(jsonb,boolean,uuid,boolean)",
  "_auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)",
  "_auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)",
];
const PUBLICAS = ["auditoria_listar(jsonb,jsonb,integer)", "auditoria_pessoas(uuid)", "auditoria_falhas_listar(integer,uuid)"];

// ───────────────────────── infraestrutura ─────────────────────────
/** 600000 → 610000 → 620000 → 650000, uma a uma (nunca `aplicaAudg(c, "650000")`: ele aplicaria também os arquivos das outras Tasks que já estiverem no disco). */
async function prepara(c: Client): Promise<void> {
  for (const id of ["600000", "610000", "620000", "650000"] as const) {
    await aplicarArquivo(c, AUDG_ARQUIVOS[id].mig);
    await zeraTravas(c);
  }
}
async function como(c: Client, quem: "super" | string | null): Promise<void> {
  if (quem === "super") await comoUsuario(c, SUPER);
  else if (quem === null) await semUsuario(c);
  else await comoLogin(c, quem);
}
async function comoRole<R>(c: Client, role: "authenticated" | "service_role" | "anon", fn: () => Promise<R>): Promise<R> {
  await c.query("SAVEPOINT audg_role");
  await c.query(`SET LOCAL ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT audg_role");
  }
}
const md5Texto = (s: string): string => createHash("md5").update(s, "utf8").digest("hex");

// pessoas e lojas
const ADM = UID(41); // admin da loja T
const VER = UID(42); // só "Ver Auditoria" (SEM custos)
const VERC = UID(43); // "Ver Auditoria" + enxerga custos
const NADA = UID(44); // usuário comum sem permissão
const ADMB = UID(45); // admin da loja B
const FANTASMA = UID(46); // pessoa REMOVIDA (não existe em users)
const ID = (n: number) => `a0d84000-0000-4000-8000-${String(n).padStart(12, "0")}`; // ids de registro dos fixtures

const ts = (min: number, sec = 0, us = 0, ano = 2031) => `${ano}-03-01T10:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(us).padStart(6, "0")}Z`;
/** Janela do ano dos dados de teste: longe do que a cópia já tem. */
const F31 = { de: "2031-01-01T00:00:00Z", ate: "2032-01-01T00:00:00Z" };
const F32 = { de: "2032-01-01T00:00:00Z", ate: "2033-01-01T00:00:00Z" };

interface Ln {
  ts: string;
  t?: string | null;
  u?: string | null;
  nome?: string | null;
  acao?: string;
  ent?: string;
  tab?: string;
  reg?: string | null;
  desc?: string | null;
  dados?: unknown;
  verbo?: string | null;
  modelo?: string | null;
  rotulo?: string | null;
  origem?: string | null;
  motivo?: string | null;
  salvar?: string | null;
}
let TB = ""; // a loja B (criada no cenário)
async function ins(c: Client, o: Ln): Promise<string> {
  const r = await c.query(
    `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at, verbo, modelo_id, rotulo, origem, motivo, salvar_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [o.t === undefined ? T : o.t, o.u === undefined ? ADM : o.u, o.nome === undefined ? "Ana Admin" : o.nome, o.acao ?? "editar", o.ent ?? "Modelo", o.tab ?? "modelos", o.reg ?? null, o.desc ?? null,
      o.dados === undefined ? null : JSON.stringify(o.dados), o.ts, o.verbo ?? null, o.modelo ?? null, o.rotulo ?? null, o.origem ?? null, o.motivo ?? null, o.salvar ?? null],
  );
  return r.rows[0].id;
}
/** Concede a permissão como o SUPER ADMIN (única forma de a chave `auditoria` entrar) e confere que a linha existe. */
async function concede(c: Client, uid: string, pagina: string): Promise<void> {
  await comoUsuario(c, SUPER);
  await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [uid, T, pagina]);
  const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [uid, pagina]);
  expect(n.n).toBe("1");
}
/** Loja B, os 5 usuários (a pessoa removida NÃO é criada) e as permissões. Deixa o JWT = ninguém. */
async function cenario(c: Client): Promise<void> {
  await prepara(c);
  TB = (await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('Loja B AUDG') RETURNING id`)).id;
  await criaUsuario(c, ADM, T, "Ana Admin");
  await criaUsuario(c, VER, T, "Vera Leitora");
  await criaUsuario(c, VERC, T, "Caio Custos");
  await criaUsuario(c, NADA, T, "Nando Nada");
  await criaUsuario(c, ADMB, TB, "Beto Admin B");
  await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'), ($2, 'tenant_admin')`, [ADM, ADMB]);
  await concede(c, VER, "auditoria");
  await concede(c, VERC, "auditoria");
  await concede(c, VERC, "dashboard_custos");
  await semUsuario(c);
}
async function listar(c: Client, quem: "super" | string | null, filtros: Record<string, unknown> = F31, cursor: unknown = null, limite = 50): Promise<any> {
  await como(c, quem);
  const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, $2::jsonb, $3::int) AS j`, [JSON.stringify(filtros), cursor === null ? null : JSON.stringify(cursor), limite]);
  return r.rows[0].j;
}
const linhas = (r: any): any[] => r.grupos.flatMap((g: any) => g.linhas);
const ids = (r: any): string[] => linhas(r).map((l: any) => l.id);
const chaves = (r: any): string[] => r.grupos.map((g: any) => g.chave);

/** Um modelo da Loja Teste com CAD e CQ (a cópia tem). */
async function produto(c: Client): Promise<{ m: string; ref: string; nome: string; cad: string; cq: string }> {
  const r = await c.query(
    `SELECT m.id AS m, m.ref, m.nome, ca.id AS cad, q.id AS cq FROM public.modelos m JOIN public.cad ca ON ca.modelo_id = m.id JOIN public.controle_qualidade q ON q.cad_id = ca.id
      WHERE m.tenant_id = $1 AND m.ref IS NOT NULL ORDER BY m.ref LIMIT 1`, [T]);
  if (r.rows.length === 0) throw new Error("a cópia precisa de um modelo da Loja Teste com ref, CAD e CQ");
  return r.rows[0];
}
const ehLocal = hasDb && ehBancoLocal();
const sufixo = (e: any): string => `${e.code} ${e.message}`;

// ───────────────────────── 1. os arquivos ─────────────────────────
describe("auditoria global T4 — arquivos (texto)", () => {
  const sql650 = lerArquivo(MIG650);
  const down650 = lerArquivo(DOWN650);
  const sql660 = lerArquivo(MIG660);

  it("650000: ASCII puro, 1 BEGIN e 1 COMMIT, guarda, pg_trgm no schema extensions, pos-condicao, NOTIFY", () => {
    for (const s of [sql650, down650, sql660, lerArquivo(DOWN660), lerArquivo(DROP660)]) expect(/[^\x00-\x7F]/.test(s)).toBe(false);
    expect((sql650.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((sql650.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    expect(sql650).toContain("DO $guarda$");
    expect(sql650).toContain("DO $pos$");
    expect(sql650).toContain("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;");
    expect(sql650).toContain("audg650_trgm");
    expect(sql650).toContain("NOTIFY pgrst, 'reload schema';");
    expect(sql650).toContain("SET client_encoding = 'UTF8';");
    expect(sql650).toContain("SET LOCAL lock_timeout");
    // a guarda não cita md5 de função de OUTRA migration (o md5 delas muda na revisão da Task 2)
    for (const velho of ["63e5855f24d17914aef609e35ffc499b", "b102e335029fcd1e14bdb6369ffef74a", "238c83e980f22e06ec1ba6364d90c6b0", "08c3b4e28a7540713f136e37d18efca5"]) expect(sql650).not.toContain(velho);
  });
  it("650000: o cabeçalho ACCEPTED-MD5 e o registro gerado têm as 17 funções e o mesmo md5", () => {
    expect(Object.keys(MD5_650).length).toBe(17);
    for (const [sig, md] of Object.entries(MD5_650)) expect(sql650).toContain(`--   ${sig}  ANTES (ausente: funcao NOVA)  DEPOIS ${md}`);
  });
  it("650000: o texto de cada função no arquivo bate com o md5 registrado (formato do pg_get_functiondef)", () => {
    for (const [sig, md] of Object.entries(MD5_650)) {
      const nome = sig.replace(/^public\./, "").replace(/\(.*$/, "");
      const ini = sql650.indexOf(`-- ${nome}\nCREATE OR REPLACE FUNCTION`);
      expect(ini, nome).toBeGreaterThan(-1);
      const corpo = sql650.slice(ini).replace(/^-- [^\n]*\n/, "");
      // o arquivo termina o corpo em `$function$;` (o pg_get_functiondef termina em `$function$` + quebra de linha, sem o `;`)
      const fim = corpo.indexOf("\n$function$;");
      expect(fim, nome).toBeGreaterThan(0);
      expect(md5Texto(corpo.slice(0, fim + 1) + "$function$\n"), nome).toBe(md);
    }
  });
  it("660000: sem BEGIN/COMMIT, 3 índices CONCURRENTLY IF NOT EXISTS, derruba só os INVÁLIDOS antes, exige indisvalid depois, tempos e RESET", () => {
    expect(/^\s*(BEGIN|COMMIT)\s*;/im.test(sql660.replace(/--[^\n]*/g, ""))).toBe(false);
    expect((sql660.match(/^CREATE INDEX CONCURRENTLY IF NOT EXISTS /gm) ?? []).length).toBe(3);
    expect(sql660).toContain("idx_audit_log_tenant_user_created");
    expect(sql660).toContain("idx_audit_log_tenant_modelo_created");
    expect(sql660).toContain("idx_audit_log_busca_trgm");
    expect(sql660).toContain("(tenant_id, user_id, created_at DESC)");
    expect(sql660).toContain("(tenant_id, modelo_id, created_at DESC) WHERE modelo_id IS NOT NULL");
    expect(sql660).toContain("extensions.gin_trgm_ops");
    // índice INVÁLIDO deixado por uma tentativa interrompida: o IF NOT EXISTS o pularia; por isso se apaga ANTES (só os inválidos) e se exige indisvalid DEPOIS
    expect(sql660).toContain("NOT i.indisvalid");
    expect(sql660).toContain("DROP INDEX CONCURRENTLY IF EXISTS");
    expect(sql660).toContain("\\gexec");
    expect(sql660.indexOf("\n\\gexec\n")).toBeLessThan(sql660.search(/^CREATE INDEX CONCURRENTLY/m));
    expect(sql660).toContain("indisvalid");
    expect(sql660).toContain("SET lock_timeout = '60s';");
    expect(sql660).toContain("SET statement_timeout = '15min';");
    expect(sql660).toContain("RESET lock_timeout;");
    expect(sql660).toContain("RESET statement_timeout;");
    expect(sql660).toContain("audg660_trgm"); // guarda: pg_trgm no schema extensions (650000 aplicada antes)
    // o índice antigo do plano (idx_audit_user) NÃO sai aqui
    expect(sql660).not.toMatch(/DROP INDEX[^;]*idx_audit_user/);
    const drop = lerArquivo(DROP660);
    expect((drop.match(/DROP INDEX CONCURRENTLY IF EXISTS public\.idx_audit_log_/g) ?? []).length).toBe(3);
    expect(drop).not.toMatch(/DROP INDEX[^;]*idx_audit_user\b/);
  });
});

// ───────────────────────── 2. o banco ─────────────────────────
describe.skipIf(!ehLocal)("auditoria global T4 — leitura da Auditoria (650000/660000)", () => {
  // ── registro, ACL, idempotência, guarda, volta
  describe("a migration 650000", () => {
    it("registro: as 17 funções no md5 do arquivo, 1 assinatura por nome, ACL (3 públicas só authenticated+service_role; 14 auxiliares só service_role), pg_trgm no schema extensions", async () => {
      await withTx(async (c) => {
        await prepara(c);
        for (const [sig, md] of Object.entries(MD5_650)) {
          const m = await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig]);
          expect(m.m, sig).toBe(md);
        }
        for (const s of [...HELPERS, ...PUBLICAS]) {
          const nome = s.replace(/\(.*$/, "");
          const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [nome]);
          expect(n.n, nome).toBe("1");
          const p = await um<any>(c,
            `SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS auth,
                    has_function_privilege('service_role', $1::regprocedure, 'EXECUTE') AS srv,
                    EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = $1::regprocedure AND x.grantee = 0) AS pub`, ["public." + s]);
          expect(p.anon, s).toBe(false);
          expect(p.pub, s).toBe(false);
          expect(p.srv, s).toBe(true);
          expect(p.auth, s).toBe(PUBLICAS.includes(s));
        }
        const ext = await um<{ s: string }>(c, `SELECT n.nspname AS s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm'`);
        expect(ext.s).toBe("extensions");
        // as 3 públicas são DEFINER com search_path fixo
        for (const s of PUBLICAS) {
          const d = await um<any>(c, `SELECT prosecdef, proconfig FROM pg_proc WHERE oid = $1::regprocedure`, ["public." + s]);
          expect(d.prosecdef, s).toBe(true);
          expect((d.proconfig ?? []).join(","), s).toContain("search_path=public");
        }
      });
    });
    it("idempotente (reaplicar não muda nada); texto desconhecido = P0001 audg650_texto e NADA muda; sem a 600000/610000 = audg650_dep", async () => {
      await withTx(async (c) => {
        await prepara(c);
        await aplicarArquivo(c, MIG650);
        await zeraTravas(c);
        const antes = await um<{ m: string }>(c, `SELECT md5(string_agg(pg_get_functiondef(p.oid), '' ORDER BY p.proname)) AS m FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%auditoria%'`);
        await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_origem_ef(_origem text, _user_id uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'x'::text $$`);
        let e: any;
        try {
          await aplicarArquivo(c, MIG650);
        } catch (x) {
          e = x;
        }
        await zeraTravas(c);
        expect(e?.code).toBe("P0001");
        expect(String(e?.message)).toContain("audg650_texto");
        const v = await um<{ r: string }>(c, `SELECT public._auditoria_origem_ef(NULL, NULL) AS r`);
        expect(v.r).toBe("x"); // nada foi mudado pela migration que recusou
        expect(antes.m).toMatch(/^[0-9a-f]{32}$/);
      });
      await withTx(async (c) => {
        // só a 600000 (sem a 610000): a guarda pede a base da auditoria. Sob o gancho AUDG_TXN a base já veio na txn: tira (leitura e base, em LIFO) antes
        if ((await um<{ ok: boolean }>(c, `SELECT to_regprocedure('public._audit_verbo(text,text,jsonb)') IS NOT NULL AS ok`)).ok) await dropAudgSePreciso(c);
        await aplicarArquivo(c, AUDG_ARQUIVOS["600000"].mig);
        await zeraTravas(c);
        let e: any;
        try {
          await aplicarArquivo(c, MIG650);
        } catch (x) {
          e = x;
        }
        await zeraTravas(c);
        expect(e?.code).toBe("P0001");
        expect(String(e?.message)).toContain("audg650_dep");
      });
    });
    it("o _down apaga as 17 funções (a extensão fica) e a ida de novo volta ao mesmo md5; _down com texto desconhecido recusa", async () => {
      await withTx(async (c) => {
        await prepara(c);
        await aplicarArquivo(c, DOWN650);
        await zeraTravas(c);
        const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%auditoria%' AND proname <> '_auditoria_pode'`);
        expect(n.n).toBe("0");
        const ext = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_extension WHERE extname = 'pg_trgm'`);
        expect(ext.n).toBe("1");
        await aplicarArquivo(c, MIG650);
        await zeraTravas(c);
        for (const [sig, md] of Object.entries(MD5_650)) expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m, sig).toBe(md);
        await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_origem_ef(_origem text, _user_id uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'x'::text $$`);
        let e: any;
        try {
          await aplicarArquivo(c, DOWN650);
        } catch (x) {
          e = x;
        }
        await zeraTravas(c);
        expect(e?.code).toBe("P0001");
        expect(String(e?.message)).toContain("audg650_down_texto");
      });
    });
    it("a 600000_down recusa enquanto a 650000 existe (as funções citam _auditoria_pode) e volta a passar depois do _down da 650000", async () => {
      await withTx(async (c) => {
        await prepara(c);
        let e: any;
        try {
          await aplicarArquivo(c, AUDG_ARQUIVOS["600000"].down);
        } catch (x) {
          e = x;
        }
        await zeraTravas(c);
        expect(e?.code).toBe("P0001");
        await aplicarArquivo(c, DOWN650);
        await zeraTravas(c);
        await aplicarArquivo(c, AUDG_ARQUIVOS["600000"].down);
        await zeraTravas(c);
        expect((await um<{ ok: boolean }>(c, `SELECT to_regprocedure('public._auditoria_pode()') IS NULL AS ok`)).ok).toBe(true);
      });
    });
  });

  // ── a máscara de custo, função a função
  describe("máscara de custo (RF-4): _auditoria_campo_sensivel, _auditoria_sem_valor, _auditoria_dados_mascarados, _auditoria_descricao_segura", () => {
    it("fixture CASOS_CAMPO: cada (tabela, campo) → sensível ou não, e entrada vazia/nula = sensível (fail closed)", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const erros: string[] = [];
        for (const k of CASOS_CAMPO) {
          const r = await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, $2) AS s`, [k.tabela, k.campo]);
          if (r.s !== k.sensivel) erros.push(`${k.tabela}.${JSON.stringify(k.campo)} esperado ${k.sensivel} veio ${r.s}`);
        }
        expect(erros).toEqual([]);
        expect((await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel('modelos', NULL) AS s`)).s).toBe(true);
        expect((await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel(NULL, 'nome') AS s`)).s).toBe(true);
        // sem acento ou com: a mesma resposta
        for (const [a, b] of [["Preço", "preco"], ["CUSTO TOTAL", "custo total"], ["Orçamento", "orcamento"], ["Cotação", "cotacao"]]) {
          const r = await um<{ a: boolean; b: boolean }>(c, `SELECT public._auditoria_campo_sensivel('colecoes', $1) AS a, public._auditoria_campo_sensivel('colecoes', $2) AS b`, [a, b]);
          expect(r.a, a).toBe(true);
          expect(r.b, b).toBe(true);
        }
      });
    });
    it("anti-drift no catálogo: toda coluna das tabelas de dinheiro está classificada na fixture e a função concorda; toda ocs_* idem", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const cols = await c.query(
          `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'
              AND (table_name = ANY($1::text[]) OR (table_name LIKE 'ocs\\_%' AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public')))`, [[...TABELAS_DINHEIRO]]);
        expect(cols.rows.length).toBeGreaterThan(100);
        const naoClassificadas: string[] = [];
        const divergentes: string[] = [];
        for (const { t, c: col } of cols.rows as Array<{ t: string; c: string }>) {
          const s = await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, $2) AS s`, [t, col]);
          let esperado: boolean | null = null;
          if (t.startsWith("ocs_")) {
            const sens = (OCS_SENSIVEIS as readonly string[]).includes(col);
            const seg = Object.values(COLUNAS_DINHEIRO).some((d) => d.seguras.includes(col)) || (OCS_SEGURAS as readonly string[]).includes(col);
            esperado = sens ? true : seg ? false : null;
          } else {
            const d = COLUNAS_DINHEIRO[t];
            esperado = d.sensiveis.includes(col) ? true : d.seguras.includes(col) ? false : null;
          }
          if (esperado === null) naoClassificadas.push(`${t}.${col}`);
          else if (s.s !== esperado) divergentes.push(`${t}.${col}: fixture ${esperado}, função ${s.s}`);
        }
        expect(naoClassificadas).toEqual([]);
        expect(divergentes).toEqual([]);
      });
    });
    it("anti-drift no catálogo: coluna com palavra de dinheiro de tabela AUDITADA (com o gatilho fn_audit) é sensível, salvo as exceções de fechamento", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const r = await c.query(
          `SELECT DISTINCT k.relname AS t, a.attname AS c FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid JOIN pg_namespace n ON n.oid = k.relnamespace
             JOIN pg_attribute a ON a.attrelid = k.oid AND a.attnum > 0 AND NOT a.attisdropped
            WHERE n.nspname = 'public' AND NOT g.tgisinternal AND g.tgfoid = 'public.fn_audit()'::regprocedure
              AND a.attname ~* '(pre[cç]o|custo|valor|markup|desconto|multa|frete|moeda|cota[cç][aã]o|cambio|taxa|transporte|or[cç]amento|margem|landed|tarifa)'`);
        expect(r.rows.length).toBeGreaterThan(20);
        const furos: string[] = [];
        for (const { t, c: col } of r.rows as Array<{ t: string; c: string }>) {
          const s = await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, $2) AS s`, [t, col]);
          const excecao = (EXCECOES_DINHEIRO as readonly string[]).includes(col);
          if (s.s === excecao) furos.push(`${t}.${col}: sensível=${s.s}`);
        }
        expect(furos).toEqual([]);
      });
    });
    it("anti-drift com a Task 3: as tabelas que a 630000 liga ao fn_audit (lidas do ARQUIVO dela, se existir) caem numa área própria e suas colunas de dinheiro saem mascaradas", async () => {
      const arq630 = ROOT + AUDG_ARQUIVOS["630000"].mig;
      if (!existsSync(arq630)) return; // a Task 3 ainda não entregou: nada a conferir
      const tabelas = [...new Set([...readFileSync(arq630, "utf8").matchAll(/^\s+\('([a-z0-9_]+)', 'audit_[a-z0-9_]+'/gm)].map((m) => m[1]))];
      expect(tabelas.length).toBeGreaterThan(15);
      await withTx(async (c) => {
        await prepara(c);
        const outros: string[] = [];
        const furos: string[] = [];
        for (const t of tabelas) {
          if ((await um<{ a: string }>(c, `SELECT public._auditoria_area($1) AS a`, [t])).a === "outros") outros.push(t);
          const cols = await c.query(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t]);
          expect(cols.rows.length, t).toBeGreaterThan(0);
          for (const { c: col } of cols.rows as Array<{ c: string }>) {
            const s2 = (await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, $2) AS s`, [t, col])).s;
            const palavra = /(pre[cç]o|custo|valor|markup|desconto|multa|frete|moeda|cota[cç][aã]o|cambio|taxa|transporte|or[cç]amento|margem|landed|tarifa)/i.test(col);
            if (palavra && !(EXCECOES_DINHEIRO as readonly string[]).includes(col) && !s2) furos.push(`${t}.${col}`);
            if (t.startsWith("ocs_") && !(OCS_SEGURAS as readonly string[]).includes(col) && !(OCS_SENSIVEIS as readonly string[]).includes(col)) furos.push(`${t}.${col} (coluna de ocs_* fora das duas listas)`);
          }
        }
        expect(outros, "tabela do fn_audit sem área própria: ensine a _auditoria_area e a fixture AREAS_POR_TABELA").toEqual([]);
        expect(furos).toEqual([]);
      });
    });
    it("_auditoria_sem_valor: tira R$/US$, palavra de dinheiro + número e número + 'reais'; nome com número (1,40m; 00001654/18.08) NÃO é tocado", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const casos: Array<[string | null, string | null]> = [
          ["Parcela 1 R$ 55,00", "Parcela 1 [valor oculto]"],
          ["Pagou R$1.234,56 hoje", "Pagou [valor oculto] hoje"],
          ["Total US$ 10 e EUR", "Total [valor oculto] e EUR"],
          ["Mudou o preço para 55", "Mudou o [valor oculto]"],
          ["custo: 12,5", "[valor oculto]"],
          ["desconto de 10", "[valor oculto]"],
          ["pagou 55 reais", "pagou [valor oculto]"],
          ["Crinol 1,40m", "Crinol 1,40m"],
          ["00001654/18.08", "00001654/18.08"],
          ["Vestido Longo 2026", "Vestido Longo 2026"],
          ["Tecido de valor agregado", "Tecido de valor agregado"],
          ["", ""],
          [null, null],
        ];
        for (const [e, s] of casos) {
          const r = await um<{ v: string | null }>(c, `SELECT public._auditoria_sem_valor($1) AS v`, [e]);
          expect(r.v, String(e)).toBe(s);
        }
      });
    });
    it("_auditoria_dados_mascarados: valor some, chave e nome ficam; aninhado (par de/para, lista, objeto) passa pelo mesmo crivo; forma desconhecida some", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const M = async (tab: string, d: unknown) => (await um<{ j: any }>(c, `SELECT public._auditoria_dados_mascarados($1, $2::jsonb) AS j`, [tab, JSON.stringify(d)])).j;
        const OC = { de: null, para: null, oculto: true };
        // gatilho de modelos: preço some, nome e fechamento ficam
        expect(await M("modelos", { preco_venda: { de: 10, para: 999 }, nome: { de: "a", para: "b" }, custo_fechado_em: { de: null, para: "2031-01-01" } }))
          .toEqual({ preco_venda: OC, nome: { de: "a", para: "b" }, custo_fechado_em: { de: null, para: "2031-01-01" } });
        // tabela de dinheiro: status (seguro) passa mesmo sendo par de/para; valor some; coluna desconhecida some
        expect(await M("parcelas", { valor: { de: 1, para: 2 }, status: { de: "pendente", para: "pago" }, coluna_x: { de: 1, para: 2 } })).toEqual({ valor: OC, status: { de: "pendente", para: "pago" }, coluna_x: OC });
        // seção: ` · adicionado` é valor; decisão não é
        expect(await M("modelo_servico_mo", { "Costura · adicionado": { para: 55 }, "Costura: aprovado": { para: true } })).toEqual({ "Costura · adicionado": OC, "Costura: aprovado": { para: true } });
        // ficha do excluído (mesmo formato): valor some
        expect(await M("parcelas", { valor: { de: 123.45, para: null }, numero_parcela: { de: 2, para: null }, status: { de: "pago", para: null } })).toEqual({ valor: OC, numero_parcela: { de: 2, para: null }, status: { de: "pago", para: null } });
        // aninhado: objeto dentro de de/para e lista de objetos
        expect(await M("modelos", { x: { de: { preco: 1, nome: "n" }, para: { preco: 2, nome: "m" } } })).toEqual({ x: { de: { preco: OC, nome: "n" }, para: { preco: OC, nome: "m" } } });
        expect(await M("modelos", { lista: [{ valor: 5, nome: "a" }, 3, "x"] })).toEqual({ lista: [{ valor: OC, nome: "a" }, 3, "x"] });
        // regerar SKUs (chave = produto, valor = mapa de SKUs): nada some
        expect(await M("modelo_skus", { "BRINCO ANNY (ACBR0339) #30fbd580": { de: { "x|UN": "ACBR0339MT" }, para: { "x|UN": "ACBR0339082" } } }))
          .toEqual({ "BRINCO ANNY (ACBR0339) #30fbd580": { de: { "x|UN": "ACBR0339MT" }, para: { "x|UN": "ACBR0339082" } } });
        // nulo, vazio, escalar solto
        expect((await um<{ j: any }>(c, `SELECT public._auditoria_dados_mascarados('modelos', NULL) AS j`)).j).toBeNull();
        expect(await M("modelos", {})).toEqual({});
        expect(await M("modelos", 55)).toEqual(OC);
        // aninhamento fundo demais = some (nunca devolve o que não conseguiu julgar)
        let fundo: any = { valor: 1 };
        for (let i = 0; i < 8; i++) fundo = { n: fundo };
        expect(JSON.stringify(await M("modelos", fundo))).toContain("oculto");
      });
    });
    it("_auditoria_descricao_segura: a descrição é REMONTADA (ação + entidade + rótulo sem valor); texto livre nunca passa; só o texto do sistema 'regerar_skus_loja' passa", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const D = async (a: string | null, e: string | null, r: string | null, d: string | null) => (await um<{ v: string }>(c, `SELECT public._auditoria_descricao_segura($1, $2, $3, $4) AS v`, [a, e, r, d])).v;
        expect(await D("editar", "Parcela", "Parcela 1 R$ 55,00", "Editou Parcela \"Parcela 1 R$ 55,00\"")).toBe('Editou Parcela "Parcela 1 [valor oculto]"');
        expect(await D("criar", "Modelo", "Vestido X", "Criou Modelo \"Vestido X\"")).toBe('Criou Modelo "Vestido X"');
        expect(await D("excluir", "Modelo", null, "Excluiu Modelo")).toBe("Excluiu Modelo");
        expect(await D("aprovar_mo", "Preço", "Vestido Z", "Mudou o preco para 55")).toBe('Preço "Vestido Z"');
        expect(await D("editar", null, null, "qualquer coisa 99")).toBe("Editou Registro");
        expect(await D("regerar_skus_loja", "SKU", null, "Regerou os SKUs de 1 produto(s) (lote da loja)")).toBe("Regerou os SKUs de 1 produto(s) (lote da loja)");
        expect(await D("regerar_skus_loja", "SKU", null, "Regerou R$ 55")).toBe("Regerou [valor oculto]");
      });
    });
  });

  // ── pureza e regras derivadas
  describe("regras derivadas (linha antiga com as 6 colunas nulas): verbo, origem, pessoa, chave, área", () => {
    it("_auditoria_verbo_ef: coluna > regra única > 'salvou' nas seções antigas > 'editou' para ação fora do vocabulário; só devolve verbo do vocabulário", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const V = async (v: string | null, a: string, t: string, d: unknown = null) =>
          (await um<{ v: string }>(c, `SELECT public._auditoria_verbo_ef($1, $2, $3, $4::jsonb) AS v`, [v, a, t, d === null ? null : JSON.stringify(d)])).v;
        expect(await V("pagou", "editar", "parcelas")).toBe("pagou");
        expect(await V(null, "criar", "ocs_tecido")).toBe("criou");
        expect(await V(null, "excluir", "ocs_tecido")).toBe("excluiu");
        expect(await V(null, "editar", "parcelas", { valor: { de: 1, para: 2 } })).toBe("editou");
        expect(await V(null, "editar", "modelos", { custo_fechado_em: { de: null, para: "2031-01-01T00:00:00Z" } })).toBe("fechou_custo");
        expect(await V(null, "editar", "modelos", { lacrado: { de: true, para: false } })).toBe("reabriu_lacrado");
        for (const t of ["modelo_tecidos", "modelo_aviamentos", "modelo_etiquetas", "modelo_grades", "modelo_servico_mo"]) expect(await V(null, "editar", t, { x: { para: 1 } })).toBe("salvou");
        for (const a of ["regerar_skus_loja", "confirmar_sobra", "resetar", "acao_que_nao_existe"]) expect(await V(null, a, "modelos")).toBe("editou");
        for (const a of ["criar", "editar", "excluir", "regerar_skus_loja"]) expect(VERBOS as readonly string[]).toContain(await V(null, a, "cad"));
      });
    });
    it("_auditoria_origem_ef / _auditoria_pessoa_nome: a mesma regra para linha antiga e nova; user_id nunca é inventado", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const O = async (o: string | null, u: string | null) => (await um<{ v: string }>(c, `SELECT public._auditoria_origem_ef($1, $2::uuid) AS v`, [o, u])).v;
        expect(await O(null, null)).toBe("sistema");
        expect(await O(null, ADM)).toBe("pessoa");
        expect(await O("pessoa", ADM)).toBe("pessoa");
        expect(await O("sistema", null)).toBe("sistema");
        const N = async (u: string | null, nome: string | null, o: string | null, m: string | null, atual: string | null) =>
          (await um<{ v: string }>(c, `SELECT public._auditoria_pessoa_nome($1::uuid, $2, $3, $4, $5) AS v`, [u, nome, o, m, atual])).v;
        expect(await N(ADM, "Ana Admin", "pessoa", null, "Outro")).toBe("Ana Admin"); // o nome gravado na linha
        expect(await N(ADM, null, "pessoa", null, "Ana Atual")).toBe("Ana Atual");
        expect(await N(null, null, "sistema", "manutenção", null)).toBe("Sistema (manutenção)");
        expect(await N(null, null, "sistema", "servidor", null)).toBe("Sistema (servidor)");
        expect(await N(null, null, null, null, null)).toBe("Sistema (não identificado)"); // linha antiga
        expect(await N(null, "Sistema", null, null, null)).toBe("Sistema (não identificado)"); // linha antiga com user_nome 'Sistema' e sem pessoa: o mesmo texto
        expect(await N(null, "Sistema (manutenção)", "sistema", null, null)).toBe("Sistema (não identificado)"); // texto novo e antigo iguais: o motivo manda, não o user_nome
        expect(await N(ADM, null, "pessoa", null, null)).toBe("Sistema (não identificado)");
      });
    });
    it("_auditoria_chave: salvar_id manda; sem ele hora(µs, UTC)+pessoa+loja; sem pessoa/loja não vira NULL; é estável e ordenável", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const K = async (s: string | null, t: string, u: string | null, m: string | null, ten: string | null) =>
          (await um<{ k: string }>(c, `SELECT public._auditoria_chave($1::uuid, $2::timestamptz, $3::uuid, $4, $5::uuid) AS k`, [s, t, u, m, ten])).k;
        expect(await K(ID(1), ts(0), ADM, null, T)).toBe(`s:${ID(1)}`);
        const k1 = await K(null, "2031-03-01T10:00:00.000001Z", ADM, null, T);
        expect(k1).toBe(`t:2031-03-01T10:00:00.000001|${ADM}|${T}`);
        expect(await K(null, "2031-03-01T07:00:00.000001-03:00", ADM, null, T)).toBe(k1); // o fuso não muda a chave
        expect(await K(null, ts(0), null, "servidor", null)).toBe("t:2031-03-01T10:00:00.000000|sistema:servidor|-");
        expect(await K(null, ts(0), null, null, T)).toBe(`t:2031-03-01T10:00:00.000000|sistema:-|${T}`);
        expect(await K(null, ts(0, 0, 1), ADM, null, T)).not.toBe(await K(null, ts(0), ADM, null, T)); // 1 µs de diferença = outro grupo
        expect(await K(null, ts(0), ADM, null, T)).not.toBe(await K(null, ts(0), VER, null, T));
      });
    });
    it("_auditoria_verbo_grupo: o mais específico; sem específico o único; misturado = 'salvou'", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const G = async (vs: string[]) => (await um<{ v: string }>(c, `SELECT public._auditoria_verbo_grupo($1::text[]) AS v`, [vs])).v;
        expect(await G(["editou", "fechou_custo", "editou"])).toBe("fechou_custo");
        expect(await G(["mudou_etapa", "fechou_custo"])).toBe("fechou_custo");
        expect(await G(["criou", "recebeu"])).toBe("recebeu");
        expect(await G(["editou", "editou"])).toBe("editou");
        expect(await G(["criou", "editou"])).toBe("salvou");
        expect(await G(["excluiu"])).toBe("excluiu");
        expect(await G([])).toBe("editou");
      });
    });
    it("_auditoria_area: a fixture (inclui tabelas novas: OCs e itens, papéis, variantes, coleções) e tabela desconhecida = 'outros'; toda tabela AUDITADA cai numa área própria", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const erros: string[] = [];
        for (const [t, a] of Object.entries(AREAS_POR_TABELA)) {
          const r = await um<{ a: string }>(c, `SELECT public._auditoria_area($1) AS a`, [t]);
          if (r.a !== a) erros.push(`${t}: esperado ${a} veio ${r.a}`);
        }
        expect(erros).toEqual([]);
        expect((await um<{ a: string }>(c, `SELECT public._auditoria_area(NULL) AS a`)).a).toBe("outros");
        expect(new Set(Object.values(AREAS_POR_TABELA))).toEqual(new Set(AREAS));
        const audit = await c.query(
          `SELECT DISTINCT k.relname AS t FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid JOIN pg_namespace n ON n.oid = k.relnamespace
            WHERE n.nspname = 'public' AND NOT g.tgisinternal AND g.tgfoid = 'public.fn_audit()'::regprocedure`);
        expect(audit.rows.length).toBeGreaterThan(25);
        const outros: string[] = [];
        for (const { t } of audit.rows as Array<{ t: string }>) {
          const r = await um<{ a: string }>(c, `SELECT public._auditoria_area($1) AS a`, [t]);
          if (r.a === "outros") outros.push(t);
        }
        expect(outros, "tabela AUDITADA que caiu em 'outros': ensine a _auditoria_area (e a fixture AREAS_POR_TABELA)").toEqual([]);
      });
    });
  });

  // ── permissão e loja (RF-3)
  describe("permissão e loja: 3 perfis × loja própria / outra loja / sem loja, em CADA RPC", () => {
    it("auditoria_listar: super admin vê as 3; admin da loja e 'Ver Auditoria' só a própria; linha sem loja nunca; tenant_id de outra loja é ignorado", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await produto(c);
        const rT = await ins(c, { ts: ts(0), reg: p.m, desc: `Editou Modelo "${p.nome}"` });
        const rB = await ins(c, { ts: ts(1), t: TB, u: ADMB, nome: "Beto Admin B", reg: ID(1), desc: 'Editou Modelo "Vestido B"' });
        const rN = await ins(c, { ts: ts(2), t: null, u: SUPER, nome: "Super", ent: "Usuário", tab: "users", reg: ID(2), desc: 'Editou Usuário "x"' });
        expect(ids(await listar(c, "super")).sort()).toEqual([rT, rB, rN].sort());
        expect(ids(await listar(c, "super", { ...F31, tenant_id: TB }))).toEqual([rB]);
        expect(ids(await listar(c, "super", { ...F31, tenant_id: T }))).toEqual([rT]);
        for (const quem of [ADM, VER, VERC]) {
          expect(ids(await listar(c, quem)), quem).toEqual([rT]); // loja própria, e só ela
          expect(ids(await listar(c, quem, { ...F31, tenant_id: TB })), "filtro de outra loja é ignorado").toEqual([rT]);
          expect(ids(await listar(c, quem, { ...F31, tenant_id: "isto-nao-e-uuid" })), "lixo no tenant_id de quem não é super: ignorado").toEqual([rT]);
        }
        // a outra loja só vê a dela
        expect(ids(await listar(c, ADMB))).toEqual([rB]);
        // a pessoa sem permissão e sem login: 42501
        for (const quem of [NADA, null]) {
          await como(c, quem);
          const x = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 10)`, [JSON.stringify(F31)]);
          expect(x.code).toBe("42501");
          expect(x.message).toContain("sem_permissao_ver: auditoria");
        }
      });
    });
    it("auditoria_pessoas: mesma regra de loja (super vê todas ou a pedida; os demais só a própria); sem permissão = 42501", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await ins(c, { ts: ts(0), u: ADM, nome: "Ana Admin" });
        await ins(c, { ts: ts(1), u: VER, nome: "Vera Leitora" });
        await ins(c, { ts: ts(2), t: TB, u: ADMB, nome: "Beto Admin B" });
        await ins(c, { ts: ts(3), t: null, u: SUPER, nome: "Super", tab: "users" });
        await ins(c, { ts: ts(4), u: FANTASMA, nome: "Fulano Removido" });
        const P = async (quem: "super" | string | null, t: string | null = null) => {
          await como(c, quem);
          return (await um<{ j: any }>(c, `SELECT public.auditoria_pessoas($1::uuid) AS j`, [t])).j;
        };
        const nomes = (j: any) => j.pessoas.map((x: any) => x.nome);
        const sup = await P("super");
        expect(nomes(sup)).toEqual(expect.arrayContaining(["Ana Admin", "Vera Leitora", "Beto Admin B", "Fulano Removido"]));
        expect(sup.pessoas.find((x: any) => x.nome === "Fulano Removido")).toMatchObject({ user_id: FANTASMA, removida: true });
        expect(sup.pessoas.find((x: any) => x.nome === "Ana Admin")).toMatchObject({ user_id: ADM, removida: false });
        const pedida = await P("super", TB);
        expect(nomes(pedida)).toEqual(["Beto Admin B"]);
        for (const quem of [ADM, VER, VERC]) {
          const j = await P(quem);
          expect(nomes(j), quem).toEqual(expect.arrayContaining(["Ana Admin", "Vera Leitora", "Fulano Removido"]));
          expect(nomes(j), quem).not.toContain("Beto Admin B");
          expect(nomes(j), quem).not.toContain("Super");
          expect(nomes(await P(quem, TB)), "tenant_id de outra loja é ignorado").not.toContain("Beto Admin B");
        }
        for (const quem of [NADA, null]) {
          await como(c, quem);
          const x = await erroDe(c, `SELECT public.auditoria_pessoas(NULL)`);
          expect(x.code).toBe("42501");
          expect(x.message).toContain("sem_permissao_ver: auditoria");
        }
      });
    });
    it("auditoria_pessoas: 'sistema' só aparece se a loja tem registro automático (loja B, sem linha antiga); nunca inventa user_id", async () => {
      await withTx(async (c) => {
        await cenario(c);
        // a montagem do cenário (usuários/papéis/permissões da loja B) já gerou linhas AUTOMÁTICAS de auditoria: aqui parte-se de uma loja B sem nenhuma linha
        await c.query(`DELETE FROM public.audit_log WHERE tenant_id = $1`, [TB]);
        const P = async () => {
          await como(c, ADMB);
          return (await um<{ j: any }>(c, `SELECT public.auditoria_pessoas(NULL) AS j`)).j;
        };
        await ins(c, { ts: ts(0), t: TB, u: ADMB, nome: "Beto Admin B" });
        let j = await P();
        expect(j.sistema).toBeNull();
        expect(j.pessoas.map((x: any) => x.nome)).toEqual(["Beto Admin B"]);
        await ins(c, { ts: ts(1), t: TB, u: null, nome: null, origem: null }); // linha antiga sem pessoa
        j = await P();
        expect(j.sistema).not.toBeNull();
        expect(typeof j.sistema.ultima_acao).toBe("string");
        expect(j.pessoas.length).toBe(1); // o Sistema não vira "pessoa" na lista
        expect(j.pessoas.every((x: any) => typeof x.user_id === "string")).toBe(true);
      });
    });
    // ── pessoa SEM LOJA ativa: a regra decide por "é super admin", nunca por "a loja veio nula" (falha fechado em CADA RPC)
    const SEMLOJA_VER = UID(47); // permissão "Ver Auditoria", users.tenant_id NULL
    const SEMLOJA_ADM = UID(48); // admin da loja, users.tenant_id NULL
    const SEMROW_ADM = UID(49); // admin da loja, SEM linha em public.users
    const INATIVA_VER = UID(50); // "Ver Auditoria" numa loja INATIVADA (o helper devolve o uuid nulo)
    async function cenarioSemLoja(c: Client): Promise<void> {
      await cenario(c);
      const p = await produto(c);
      await ins(c, { ts: ts(0), reg: p.m, desc: 'Editou Modelo "Dado da loja T"' });
      await ins(c, { ts: ts(1), t: TB, u: ADMB, nome: "Beto Admin B", reg: ID(1), desc: 'Editou Modelo "Dado da loja B"' });
      await ins(c, { ts: ts(2), t: null, u: SUPER, nome: "Super", ent: "Usuário", tab: "users", reg: ID(2), desc: 'Editou Usuário "sem loja"' });
      await ins(c, { ts: ts(3), t: null, u: null, nome: null, origem: "sistema", motivo: "manutenção", reg: ID(3) });
      await ins(c, { ts: ts(4), u: null, nome: null, origem: "sistema", motivo: "manutenção", reg: ID(4) });
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [SEMROW_ADM, `${SEMROW_ADM}@teste`]);
      await criaUsuario(c, SEMLOJA_VER, null as unknown as string, "Sem Loja Leitor");
      await criaUsuario(c, SEMLOJA_ADM, null as unknown as string, "Sem Loja Admin");
      await criaUsuario(c, INATIVA_VER, TB, "Leitor da Inativa");
      await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'), ($2, 'tenant_admin')`, [SEMLOJA_ADM, SEMROW_ADM]);
      await concede(c, SEMLOJA_VER, "auditoria");
      await concede(c, INATIVA_VER, "auditoria");
      await c.query(`UPDATE public.tenants SET ativo = false WHERE id = $1`, [TB]);
      await semUsuario(c);
      p.nome;
    }
    /** Tudo vazio (ou recusa): nunca dado de loja alheia, com e sem período, com tenant_id/_tenant_id de outra loja. */
    async function tudoVazio(c: Client, quem: string, rotulo: string): Promise<void> {
      const p = await produto(c);
      const filtros: Array<Record<string, unknown>> = [
        {}, { mostrar_sistema: true }, F31, { ...F31, mostrar_sistema: true }, { ...F31, tenant_id: TB, mostrar_sistema: true }, { ...F31, tenant_id: T, mostrar_sistema: true },
        { ...F31, busca: p.ref, mostrar_sistema: true }, { ...F31, busca: "Dado da loja", mostrar_sistema: true }, { ...F31, user_id: "sistema" }, { ...F31, user_id: SUPER },
      ];
      for (const f of filtros) {
        const r = await listar(c, quem, f);
        expect(r.grupos, `${rotulo} listar ${JSON.stringify(f)}`).toEqual([]);
        expect(r.proximo_cursor, rotulo).toBeNull();
      }
      await como(c, quem);
      for (const t of [null, TB, T]) {
        const j = (await um<{ j: any }>(c, `SELECT public.auditoria_pessoas($1::uuid) AS j`, [t])).j;
        expect(j.pessoas, `${rotulo} pessoas(${t})`).toEqual([]);
        expect(j.sistema, `${rotulo} pessoas(${t}) sistema`).toBeNull();
      }
      for (const t of [null, TB, T]) {
        const x = await erroDe(c, `SELECT public.auditoria_falhas_listar(50, $1::uuid)`, [t]);
        expect(x.code, `${rotulo} falhas`).toBe("42501");
      }
    }
    it("SEM LOJA ATIVA (sem loja no cadastro, sem linha de usuário, loja inativada): 'Ver Auditoria' e admin da loja não enxergam NADA de nenhuma loja, em CADA RPC", async () => {
      await withTx(async (c) => {
        await cenarioSemLoja(c);
        for (const [uid, rotulo] of [[SEMLOJA_VER, "só 'Ver Auditoria' sem loja"], [SEMLOJA_ADM, "admin da loja sem loja"], [SEMROW_ADM, "admin sem linha em users"], [INATIVA_VER, "leitor de loja inativada"]] as const) {
          await tudoVazio(c, uid, rotulo);
        }
        // a prova de que o cenário tem o que ver: o super admin e a própria loja (admin) enxergam
        expect(linhas(await listar(c, "super", { ...F31, mostrar_sistema: true })).length).toBeGreaterThanOrEqual(5);
        expect(linhas(await listar(c, ADM, { ...F31, mostrar_sistema: true })).length).toBeGreaterThanOrEqual(2);
      });
    });
    it("mesmo que o helper get_user_tenant_id() devolvesse NULL (a regra decide por 'é super admin', nunca por 'a loja veio nula'): admin e leitor da loja T enxergam NADA; o super admin segue vendo tudo", async () => {
      await withTx(async (c) => {
        await cenarioSemLoja(c);
        await c.query(`UPDATE public.tenants SET ativo = true WHERE id = $1`, [TB]);
        await c.query(`CREATE OR REPLACE FUNCTION public.get_user_tenant_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT NULL::uuid $$`);
        for (const [uid, rotulo] of [[ADM, "admin da loja T (helper nulo)"], [VER, "'Ver Auditoria' da loja T (helper nulo)"], [VERC, "leitor com custos (helper nulo)"], [ADMB, "admin da loja B (helper nulo)"]] as const) {
          await tudoVazio(c, uid, rotulo);
        }
        // o super admin NÃO depende da loja: continua vendo as lojas e as linhas sem loja
        const sup = await listar(c, "super", { ...F31, mostrar_sistema: true });
        expect(linhas(sup).length).toBeGreaterThanOrEqual(5);
        await como(c, "super");
        const ps = (await um<{ j: any }>(c, `SELECT public.auditoria_pessoas(NULL) AS j`)).j;
        expect(ps.pessoas.length).toBeGreaterThan(3);
        expect(ps.sistema).not.toBeNull();
        const pt = (await um<{ j: any }>(c, `SELECT public.auditoria_pessoas($1::uuid) AS j`, [TB])).j;
        expect(pt.pessoas.map((x: any) => x.nome)).toContain("Beto Admin B");
        expect(pt.pessoas.map((x: any) => x.nome)).not.toContain("Ana Admin"); // a pessoa da loja T não aparece na lista da loja B
      });
    });
    it("auditoria_falhas_listar: só super admin (admin da loja e 'Ver Auditoria' = 42501); filtro por loja; qtd_24h", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await c.query(`INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id) VALUES ('parcelas', 'UPDATE', '23505', 'duplicado', $1, $2), ('modelos', 'INSERT', '22001', 'longo', $3, $4)`, [ADM, T, ADMB, TB]);
        await como(c, "super");
        const todas = (await um<{ j: any }>(c, `SELECT public.auditoria_falhas_listar(50, NULL) AS j`)).j;
        expect(todas.falhas.length).toBeGreaterThanOrEqual(2);
        expect(todas.qtd_24h).toBeGreaterThanOrEqual(2);
        const so = (await um<{ j: any }>(c, `SELECT public.auditoria_falhas_listar(50, $1::uuid) AS j`, [TB])).j;
        expect(so.falhas.length).toBe(1);
        expect(so.falhas[0]).toMatchObject({ tabela: "modelos", operacao: "INSERT", sqlstate: "22001", tenant_id: TB, loja_nome: "Loja B AUDG", user_nome: "Beto Admin B" });
        for (const quem of [ADM, VER, VERC, ADMB, NADA, null]) {
          await como(c, quem);
          const x = await erroDe(c, `SELECT public.auditoria_falhas_listar(50, NULL)`);
          expect(x.code, String(quem)).toBe("42501");
          expect(x.message).toContain("sem_permissao_ver: auditoria");
        }
      });
    });
    it("ACL de verdade: authenticated chama as 3 públicas e NÃO as auxiliares; anon não chama nenhuma; service_role sem JWT cai em 42501", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await ins(c, { ts: ts(0) });
        await como(c, ADM);
        const ok = await comoRole(c, "authenticated", async () => (await um<{ j: any }>(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5) AS j`, [JSON.stringify(F31)])).j);
        expect(ok.grupos.length).toBe(1);
        await comoRole(c, "authenticated", async () => {
          const e = await erroDe(c, `SELECT public._auditoria_area('modelos')`);
          expect(e.code).toBe("42501");
          const e2 = await erroDe(c, `SELECT public._auditoria_where('{}'::jsonb, true, NULL, false)`);
          expect(e2.code).toBe("42501");
        });
        await comoRole(c, "anon", async () => {
          for (const s of [`SELECT public.auditoria_listar('{}'::jsonb, NULL, 5)`, `SELECT public.auditoria_pessoas(NULL)`, `SELECT public.auditoria_falhas_listar(5, NULL)`]) {
            const e = await erroDe(c, s);
            expect(e.code, s).toBe("42501");
          }
        });
        await como(c, null);
        await comoRole(c, "service_role", async () => {
          const e = await erroDe(c, `SELECT public.auditoria_listar('{}'::jsonb, NULL, 5)`);
          expect(e.code).toBe("42501");
          expect(e.message).toContain("sem_permissao_ver: auditoria");
        });
      });
    });
  });

  // ── a máscara de custo ponta a ponta
  describe("máscara de custo ponta a ponta: dados, ficha do excluído, descrição, rótulo e BUSCA (sem oráculo)", () => {
    async function dadosMascara(c: Client) {
      await cenario(c);
      const m1 = await ins(c, { ts: ts(10), tab: "parcelas", ent: "Parcela", desc: 'Editou Parcela "Parcela 1 R$ 55,00"', dados: { valor: { de: 100, para: 55 }, status: { de: "pendente", para: "pago" } } });
      const m2 = await ins(c, { ts: ts(11), desc: 'Editou Modelo "Vestido Preto"', dados: { preco_venda: { de: 10, para: 999 }, nome: { de: "a", para: "b" }, custo_fechado_em: { de: null, para: "2031-03-01T10:00:00Z" } } });
      const m3 = await ins(c, { ts: ts(12), acao: "excluir", tab: "parcelas", ent: "Parcela", desc: 'Excluiu Parcela "Parcela 2"', dados: { valor: { de: 123.45, para: null }, numero_parcela: { de: 2, para: null }, status: { de: "pago", para: null } } });
      const m4 = await ins(c, { ts: ts(13), tab: "modelo_servico_mo", ent: "Mão de obra", desc: 'Editou Mão de obra "Vestido Preto"', dados: { "Costura · adicionado": { para: 55 }, "Costura: aprovado": { para: true } } });
      const m5 = await ins(c, { ts: ts(14), acao: "acao_livre", ent: "Preço", rotulo: "Vestido Z", desc: "Mudou o preco para 55", verbo: "editou" });
      return { m1, m2, m3, m4, m5 };
    }
    const OC = { de: null, para: null, oculto: true };
    const linha = (r: any, id: string) => linhas(r).find((l: any) => l.id === id);

    it("quem não é admin e não vê custos: valores ocultos em dados, ficha e descrição; nomes de campo e verbo ficam; oculto=true; mascarado=true", async () => {
      await withTx(async (c) => {
        const { m1, m2, m3, m4, m5 } = await dadosMascara(c);
        const r = await listar(c, VER);
        expect(r.mascarado).toBe(true);
        expect(linha(r, m1).dados).toEqual({ valor: OC, status: { de: "pendente", para: "pago" } });
        expect(linha(r, m1).descricao).toBe('Editou Parcela "Parcela 1 [valor oculto]"');
        expect(linha(r, m1).rotulo).toBe("Parcela 1 [valor oculto]");
        expect(linha(r, m1).oculto).toBe(true);
        expect(linha(r, m2).dados).toEqual({ preco_venda: OC, nome: { de: "a", para: "b" }, custo_fechado_em: { de: null, para: "2031-03-01T10:00:00Z" } });
        expect(linha(r, m2).verbo).toBe("fechou_custo");
        expect(linha(r, m3).dados).toEqual({ valor: OC, numero_parcela: { de: 2, para: null }, status: { de: "pago", para: null } }); // a ficha do excluído
        expect(linha(r, m3).verbo).toBe("excluiu");
        expect(linha(r, m4).dados).toEqual({ "Costura · adicionado": OC, "Costura: aprovado": { para: true } });
        expect(linha(r, m5).descricao).toBe('Preço "Vestido Z"'); // texto livre nunca passa
        // nenhum dos valores escapa em lugar nenhum da resposta (procura o valor como número JSON e como texto; os ids e as horas não confundem)
        const txt = JSON.stringify(r);
        for (const proibido of ["R$", "55,00", '"para":999', '"para":55', '"de":100', '"de":10,', "123.45", "para 55"]) expect(txt, proibido).not.toContain(proibido);
      });
    });
    it("quem vê custos (admin, super admin, 'Ver Auditoria' + custos) recebe tudo cru, com mascarado=false", async () => {
      await withTx(async (c) => {
        const { m1, m2, m3, m5 } = await dadosMascara(c);
        for (const quem of ["super", ADM, VERC]) {
          const r = await listar(c, quem, { ...F31, tenant_id: T });
          expect(r.mascarado, quem).toBe(false);
          expect(linha(r, m1).dados.valor, quem).toEqual({ de: 100, para: 55 });
          expect(linha(r, m1).descricao).toBe('Editou Parcela "Parcela 1 R$ 55,00"');
          expect(linha(r, m1).oculto).toBe(false);
          expect(linha(r, m2).dados.preco_venda).toEqual({ de: 10, para: 999 });
          expect(linha(r, m3).dados.valor).toEqual({ de: 123.45, para: null });
          expect(linha(r, m5).descricao).toBe("Mudou o preco para 55");
        }
      });
    });
    it("a BUSCA não é oráculo: o perfil mascarado procurando um valor (de descrição ou rótulo) acha 0 grupos; o admin acha; '55' sozinho (2 letras) é recusado", async () => {
      await withTx(async (c) => {
        const { m1, m5 } = await dadosMascara(c);
        for (const termo of ["55,00", "R$ 55", "para 55", "Parcela 1 R$"]) {
          const mascarado = await listar(c, VER, { ...F31, busca: termo });
          expect(mascarado.grupos.length, `VER procurando ${termo}`).toBe(0);
        }
        const adm = await listar(c, ADM, { ...F31, busca: "55,00" });
        expect(ids(adm)).toEqual([m1]);
        const adm2 = await listar(c, ADM, { ...F31, busca: "para 55" });
        expect(ids(adm2)).toEqual([m5]);
        expect(ids(await listar(c, VERC, { ...F31, busca: "55,00" }))).toEqual([m1]);
        // o que o perfil mascarado VÊ ele acha
        expect(ids(await listar(c, VER, { ...F31, busca: "Vestido Z" }))).toEqual([m5]);
        expect(ids(await listar(c, VER, { ...F31, busca: "Parcela 1" }))).toEqual([m1]);
        // 2 caracteres: recusa clara
        await como(c, VER);
        const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, busca: "55" })]);
        expect(e.code).toBe("P0001");
        expect(e.message).toContain("auditoria_busca_curta");
      });
    });
  });

  // ── a lupa por produto
  describe("busca por REF: acha o card, o CAD, a Explosão e o CQ do mesmo produto (linhas antigas pelo registro; novas pelo modelo_id); outra loja não vê", () => {
    it("REF do produto → as linhas do card, do CAD, do CQ (antigas, sem modelo_id) e a nova (modelo_id); não traz outro produto; vale também para o perfil mascarado", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await produto(c);
        const a = await ins(c, { ts: ts(20), reg: p.m, desc: 'Editou Modelo "algo sem a REF"' });
        const b = await ins(c, { ts: ts(21), tab: "cad", ent: "CAD", reg: p.cad, desc: 'Editou CAD "algo sem a REF"' });
        const q = await ins(c, { ts: ts(22), tab: "controle_qualidade", ent: "CQ", reg: p.cq, desc: 'Editou CQ "algo sem a REF"' });
        const n = await ins(c, { ts: ts(23), tab: "producao_terceirizados", ent: "Serviço", reg: ID(77), modelo: p.m, desc: 'Editou Serviço "Costura"' });
        const outro = await ins(c, { ts: ts(24), reg: ID(78), desc: 'Editou Modelo "Outro produto"' });
        for (const quem of ["super", ADM, VER]) {
          const r = await listar(c, quem, { ...F31, busca: p.ref });
          expect(ids(r).sort(), String(quem)).toEqual([a, b, q, n].sort());
          expect(ids(r)).not.toContain(outro);
        }
        // pelo nome do produto (parte dele)
        expect(ids(await listar(c, ADM, { ...F31, busca: p.nome.slice(0, 5) }))).toEqual(expect.arrayContaining([a, b, q, n]));
        // pelo texto da descrição
        expect(ids(await listar(c, ADM, { ...F31, busca: "Outro produto" }))).toEqual([outro]);
        // a outra loja não enxerga o produto da Loja Teste, mesmo procurando pela REF
        expect((await listar(c, ADMB, { ...F31, busca: p.ref })).grupos.length).toBe(0);
        // escapes do LIKE: '%' e '_' valem como texto
        await ins(c, { ts: ts(25), reg: ID(79), desc: 'Editou Modelo "100% algodao_1"' });
        expect((await listar(c, ADM, { ...F31, busca: "100% alg" })).grupos.length).toBe(1);
        expect((await listar(c, ADM, { ...F31, busca: "odao_1" })).grupos.length).toBe(1);
        expect((await listar(c, ADM, { ...F31, busca: "odaoX1" })).grupos.length).toBe(0);
        expect((await listar(c, ADM, { ...F31, busca: "10%%%%" })).grupos.length).toBe(0);
      });
    });
  });

  // ── filtros
  describe("filtros: pessoa (inclusive removida e 'sistema'), período, verbos, áreas; automáticos escondidos por padrão; inválido = P0001", () => {
    it("só o que se sabe automático ('sistema') fica escondido por padrão: origem desconhecida (nunca gravada hoje) continua na lista e nunca some", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const pessoa = await ins(c, { ts: ts(40), u: ADM, origem: "pessoa" });
        const estranha = await ins(c, { ts: ts(41), u: ADM, origem: "zz_outra" });
        const sem = await ins(c, { ts: ts(42), u: null, nome: null, origem: "zz_outra" }); // sem pessoa e origem desconhecida: também NÃO é 'sistema'
        const auto = await ins(c, { ts: ts(43), u: null, nome: null, origem: "sistema", motivo: "manutenção" });
        expect(ids(await listar(c, ADM)).sort()).toEqual([pessoa, estranha, sem].sort());
        expect(ids(await listar(c, ADM, { ...F31, mostrar_sistema: true })).sort()).toEqual([pessoa, estranha, sem, auto].sort());
        expect(ids(await listar(c, ADM, { ...F31, user_id: "sistema" }))).toEqual([auto]);
        const r = await listar(c, ADM);
        expect(r.grupos.find((g: any) => g.linhas.some((l: any) => l.id === estranha)).origem).toBe("zz_outra"); // mostrada como veio: nada inventado
      });
    });
    it("pessoa, 'sistema', removida, período [de, ate), verbos, áreas e mostrar_sistema", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const a = await ins(c, { ts: ts(30), u: ADM, tab: "parcelas", ent: "Parcela", verbo: "pagou", origem: "pessoa" });
        const b = await ins(c, { ts: ts(31), u: VER, nome: "Vera Leitora", tab: "ocs_tecido", ent: "OC Tecido", acao: "criar" }); // antiga: verbo derivado criou, área compras
        const f = await ins(c, { ts: ts(32), u: FANTASMA, nome: "Fulano Removido", tab: "cad", ent: "CAD" });
        const s1 = await ins(c, { ts: ts(33), u: null, nome: null, tab: "modelos", origem: null }); // antiga sem pessoa = sistema
        const s2 = await ins(c, { ts: ts(34), u: null, nome: null, origem: "sistema", motivo: "manutenção", verbo: "editou" });
        const todos = [a, b, f];
        // padrão: o automático fica escondido
        expect(ids(await listar(c, ADM)).sort()).toEqual(todos.sort());
        expect(ids(await listar(c, ADM, { ...F31, mostrar_sistema: true })).sort()).toEqual([...todos, s1, s2].sort());
        // pessoa
        expect(ids(await listar(c, ADM, { ...F31, user_id: ADM }))).toEqual([a]);
        expect(ids(await listar(c, ADM, { ...F31, user_id: FANTASMA }))).toEqual([f]);
        expect(ids(await listar(c, ADM, { ...F31, user_id: "sistema" })).sort()).toEqual([s1, s2].sort()); // pedir o Sistema pelo nome o mostra, sem mostrar_sistema
        // período: de inclusive, ate exclusivo
        expect(ids(await listar(c, ADM, { de: ts(31), ate: ts(32) }))).toEqual([b]);
        expect(ids(await listar(c, ADM, { de: ts(31), ate: ts(31, 0, 1) }))).toEqual([b]);
        expect(ids(await listar(c, ADM, { de: ts(31, 0, 1), ate: ts(32) })).length).toBe(0);
        // verbos (o derivado vale no filtro): pagou (coluna), criou (derivado de acao criar)
        expect(ids(await listar(c, ADM, { ...F31, verbos: ["pagou"] }))).toEqual([a]);
        expect(ids(await listar(c, ADM, { ...F31, verbos: ["criou"] }))).toEqual([b]);
        expect(ids(await listar(c, ADM, { ...F31, verbos: ["pagou", "criou"] })).sort()).toEqual([a, b].sort());
        // áreas
        expect(ids(await listar(c, ADM, { ...F31, areas: ["compras"] }))).toEqual([b]);
        expect(ids(await listar(c, ADM, { ...F31, areas: ["financeiro", "explosao"] })).sort()).toEqual([a, f].sort());
        // o grupo mostra verbo/area/origem/motivo/pessoa já derivados
        const r = await listar(c, ADM, { ...F31, mostrar_sistema: true });
        const gs1 = r.grupos.find((g: any) => g.linhas[0].id === s1);
        expect(gs1).toMatchObject({ origem: "sistema", motivo: null, pessoa: { user_id: null, nome: "Sistema (não identificado)", removida: false } });
        const gs2 = r.grupos.find((g: any) => g.linhas[0].id === s2);
        expect(gs2).toMatchObject({ origem: "sistema", motivo: "manutenção", pessoa: { user_id: null, nome: "Sistema (manutenção)" } });
        const gf = r.grupos.find((g: any) => g.linhas[0].id === f);
        expect(gf).toMatchObject({ pessoa: { user_id: FANTASMA, nome: "Fulano Removido", removida: true }, origem: "pessoa", area: "explosao", verbo: "editou" });
        const gb = r.grupos.find((g: any) => g.linhas[0].id === b);
        expect(gb).toMatchObject({ verbo: "criou", area: "compras", origem: "pessoa", pessoa: { user_id: VER, nome: "Vera Leitora" } });
      });
    });
    it("filtro inválido = P0001 auditoria_filtro_invalido: <campo>; cursor inválido = P0001; verbo/área fora do vocabulário recusados; sem filtro nenhum funciona", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await ins(c, { ts: ts(0) });
        await como(c, ADM);
        const casos: Array<[Record<string, unknown> | string, string]> = [
          [{ user_id: "nao-e-uuid" }, "user_id"], [{ de: "ontem" }, "de"], [{ ate: "amanha" }, "ate"], [{ verbos: ["inventado"] }, "verbos"], [{ verbos: "pagou" }, "verbos"],
          [{ areas: ["mesa"] }, "areas"], [{ areas: "estoque" }, "areas"], [{ mostrar_sistema: "talvez" }, "mostrar_sistema"], ['"texto"', "filtros"], ["[1,2]", "filtros"],
        ];
        for (const [f, campo] of casos) {
          const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [typeof f === "string" ? f : JSON.stringify(f)]);
          expect(e.code, JSON.stringify(f)).toBe("P0001");
          expect(e.message, JSON.stringify(f)).toContain(`auditoria_filtro_invalido: ${campo}`);
        }
        for (const cur of ['{"q":"ontem","c":"x"}', '{"q":"2031-03-01T10:00:00Z"}', '{"c":"x"}', '"texto"', "[]"]) {
          const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, $2::jsonb, 5)`, [JSON.stringify(F31), cur]);
          expect(e.code, cur).toBe("P0001");
          expect(e.message, cur).toContain("auditoria_cursor_invalido");
        }
        const sem = await um<{ j: any }>(c, `SELECT public.auditoria_listar(NULL, NULL, NULL) AS j`);
        expect(Array.isArray(sem.j.grupos)).toBe(true);
        expect((await um<{ j: any }>(c, `SELECT public.auditoria_listar('{}'::jsonb, 'null'::jsonb, 5) AS j`)).j.grupos.length).toBeLessThanOrEqual(5);
        // filtros desconhecidos são ignorados (não viram SQL)
        const e2 = await um<{ j: any }>(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5) AS j`, [JSON.stringify({ ...F31, x: "'; DROP TABLE audit_log; --" })]);
        expect(e2.j.grupos.length).toBe(1);
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n).not.toBe("0");
      });
    });
    it("injeção: o texto da busca e os valores dos filtros nunca viram SQL", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const a = await ins(c, { ts: ts(0), desc: "Editou Modelo \"O'Brien ' OR 1=1 --\"" });
        for (const termo of ["' OR 1=1 --", "'; DROP TABLE audit_log; --", "a\\b\\c", "%%%", "O'Brien", "$q$ x $q$"]) {
          const r = await listar(c, ADM, { ...F31, busca: termo });
          expect(r.grupos.length, termo).toBeLessThanOrEqual(1);
        }
        expect(ids(await listar(c, ADM, { ...F31, busca: "O'Brien" }))).toEqual([a]);
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE id = $1`, [a])).n).toBe("1");
      });
    });
  });

  // ── grupos e cursor (D9)
  describe("grupos e cursor estável (D9): salvar_id, senão (hora, pessoa, loja); sem repetir, sem sumir, sem cortar o grupo", () => {
    it("grupo = salvar_id (atravessa transações e minutos); sem ele, mesma hora + pessoa + loja; 1 µs de diferença, outra pessoa ou outra loja = outro grupo", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const sv = ID(9);
        const g1a = await ins(c, { ts: ts(0), salvar: sv });
        const g1b = await ins(c, { ts: ts(5), salvar: sv, tab: "modelo_tecidos" }); // outra transação, 5 min depois, mesmo clique
        const g2a = await ins(c, { ts: ts(10, 0, 0) });
        const g2b = await ins(c, { ts: ts(10, 0, 0), tab: "cad" }); // mesma hora/pessoa/loja
        const g3 = await ins(c, { ts: ts(10, 0, 1) }); // 1 µs depois
        const g4 = await ins(c, { ts: ts(10, 0, 0), u: VER, nome: "Vera Leitora" }); // outra pessoa
        const r = await listar(c, ADM);
        const porId = (id: string) => r.grupos.find((g: any) => g.linhas.some((l: any) => l.id === id));
        expect(porId(g1a)).toBe(porId(g1b));
        expect(porId(g1a).qtd).toBe(2);
        expect(porId(g1a).chave).toBe(`s:${sv}`);
        expect(porId(g2a)).toBe(porId(g2b));
        expect(porId(g2a).qtd).toBe(2);
        expect(new Set([porId(g1a), porId(g2a), porId(g3), porId(g4)]).size).toBe(4);
        expect(r.grupos.length).toBe(4);
        // o grupo do clique tem a hora da MAIOR linha; ordem: mais novo primeiro
        expect(porId(g1a).quando).toBe("2031-03-01T10:05:00.000000Z");
        expect(r.grupos.map((g: any) => g.quando)).toEqual([...r.grupos.map((g: any) => g.quando)].sort().reverse());
        // dentro do grupo: a linha mais nova primeiro
        expect(porId(g1a).linhas.map((l: any) => l.id)).toEqual([g1b, g1a]);
        // linhas de outra loja com a MESMA hora e pessoa não entram no grupo
        const other = await ins(c, { ts: ts(10, 0, 0), t: TB });
        const rs = await listar(c, "super");
        expect(rs.grupos.find((g: any) => g.linhas.some((l: any) => l.id === other)).qtd).toBe(1);
      });
    });
    it("cursor: andar de 1 em 1 e de 2 em 2 devolve exatamente a mesma lista da página cheia, sem repetir nem sumir (empate de hora, 1 µs, salvar_id na fronteira, grupo grande)", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const sv = ID(10);
        await ins(c, { ts: ts(0, 0, 0), u: ADM });
        await ins(c, { ts: ts(0, 0, 0), u: VER, nome: "Vera Leitora" }); // mesma hora, outra pessoa
        await ins(c, { ts: ts(0, 0, 1), u: ADM }); // 1 µs depois
        await ins(c, { ts: ts(1, 0, 0), salvar: sv });
        await ins(c, { ts: ts(4, 0, 0), salvar: sv });
        await ins(c, { ts: ts(2, 0, 0), u: ADM }); // no meio do intervalo do salvar_id
        for (let i = 0; i < 4; i++) await ins(c, { ts: ts(3, 0, 0), u: VERC, nome: "Caio Custos", reg: ID(100 + i) }); // grupo de 4 linhas na mesma hora
        await ins(c, { ts: ts(7), t: null, u: SUPER, nome: "Super", tab: "users" }); // sem loja (só o super vê)
        const cheia = await listar(c, "super", F31, null, 100);
        expect(cheia.proximo_cursor).toBeNull();
        const todas = chaves(cheia);
        expect(new Set(todas).size).toBe(todas.length);
        expect(todas.length).toBe(7); // (0 ADM) (0 Vera) (0+1µs ADM) (salvar_id das 10:01 e 10:04) (10:02) (4 linhas de 10:03) (sem loja)
        expect(cheia.grupos.find((g: any) => g.qtd === 4).linhas.length).toBe(4);
        for (const tam of [1, 2, 3]) {
          const andadas: string[] = [];
          let cur: unknown = null;
          for (let guarda = 0; guarda < 20; guarda++) {
            const p = await listar(c, "super", F31, cur, tam);
            expect(p.grupos.length).toBeLessThanOrEqual(tam);
            for (const g of p.grupos) {
              // o grupo nunca vem cortado: tem todas as linhas dele
              const dela = cheia.grupos.find((x: any) => x.chave === g.chave);
              expect(g.qtd).toBe(dela.qtd);
              expect(g.linhas.map((l: any) => l.id)).toEqual(dela.linhas.map((l: any) => l.id));
            }
            andadas.push(...chaves(p));
            cur = p.proximo_cursor;
            if (cur === null) break;
          }
          expect(andadas, `tamanho ${tam}`).toEqual(todas);
        }
        // o cursor é opaco (texto de µs, não uma data JS) e traz a chave
        const p1 = await listar(c, "super", F31, null, 1);
        expect(p1.proximo_cursor.q).toMatch(/^2031-03-01T10:\d\d:\d\d\.\d{6}Z$/);
        expect(typeof p1.proximo_cursor.c).toBe("string");
      });
    });
    it("grupo gigante: qtd é a contagem real e a lista é cortada em 500 (linhas_truncadas); a página respeita o orçamento de 5.000 linhas sem cortar grupo", async () => {
      await withTx(async (c) => {
        await cenario(c);
        // 1 grupo de 505 linhas
        await c.query(
          `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, created_at, origem)
           SELECT $1, $2, 'Ana Admin', 'excluir', 'Modelo', 'modelos', gen_random_uuid(), $3::timestamptz, 'pessoa' FROM generate_series(1, 505)`, [T, ADM, ts(0)]);
        const r = await listar(c, ADM, F31, null, 5);
        expect(r.grupos.length).toBe(1);
        expect(r.grupos[0].qtd).toBe(505);
        expect(r.grupos[0].linhas.length).toBe(500);
        expect(r.grupos[0].linhas_truncadas).toBe(true);
        // 11 grupos de 500 linhas = 5.500: a 1ª página leva 10 (5.000), a 2ª o 11º
        for (let g = 1; g <= 10; g++) {
          await c.query(
            `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, created_at, origem)
             SELECT $1, $2, 'Ana Admin', 'editar', 'Modelo', 'modelos', gen_random_uuid(), ($3::timestamptz + make_interval(mins => $4)), 'pessoa' FROM generate_series(1, 500)`, [T, ADM, ts(0), g * 40]);
        }
        const p1 = await listar(c, ADM, F31, null, 50);
        expect(p1.grupos.length).toBe(10);
        expect(linhas(p1).length).toBeLessThanOrEqual(5000);
        expect(p1.proximo_cursor).not.toBeNull();
        const p2 = await listar(c, ADM, F31, p1.proximo_cursor, 50);
        expect(p2.grupos.length).toBe(1);
        expect(p2.grupos[0].qtd).toBe(505);
        expect(p2.proximo_cursor).toBeNull();
        // ao menos 1 grupo por página, mesmo que sozinho passe do orçamento
        const p3 = await listar(c, ADM, F31, null, 1);
        expect(p3.grupos.length).toBe(1);
      });
    });
    it("limite: padrão 50, mínimo 1, teto 500; limite nulo ou absurdo não quebra", async () => {
      await withTx(async (c) => {
        await cenario(c);
        for (let i = 0; i < 3; i++) await ins(c, { ts: ts(i) });
        for (const [lim, max] of [[0, 1], [-5, 1], [2, 2], [1000000, 3]] as const) {
          await como(c, ADM);
          const x = await um<{ j: any }>(c, `SELECT public.auditoria_listar($1::jsonb, NULL, $2::int) AS j`, [JSON.stringify(F31), lim]);
          expect(x.j.grupos.length, String(lim)).toBe(Math.min(max, 3));
        }
        await como(c, ADM);
        const nulo = await um<{ j: any }>(c, `SELECT public.auditoria_listar($1::jsonb, NULL, NULL) AS j`, [JSON.stringify(F31)]);
        expect(nulo.j.grupos.length).toBe(3);
      });
    });
  });

  // ── linhas antigas e exemplos do contrato
  describe("linha antiga (as 6 colunas novas nulas): lê, deriva verbo/área/origem, nunca inventa pessoa; formato da resposta", () => {
    it("o contrato da resposta: chaves do grupo e da linha (Task 8 depende disto)", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await produto(c);
        const a = await ins(c, { ts: ts(0), reg: p.m, desc: `Editou Modelo "${p.nome}"`, dados: { custo_fechado_em: { de: null, para: "2031-03-01T10:00:00Z" } } });
        const r = await listar(c, ADM);
        expect(Object.keys(r).sort()).toEqual(["grupos", "mascarado", "proximo_cursor"]);
        const g = r.grupos[0];
        expect(Object.keys(g).sort()).toEqual(["area", "chave", "linhas", "linhas_truncadas", "loja_nome", "modelo_id", "motivo", "origem", "pessoa", "qtd", "quando", "rotulo", "tenant_id", "verbo"].sort());
        expect(Object.keys(g.pessoa).sort()).toEqual(["nome", "removida", "user_id"]);
        expect(Object.keys(g.linhas[0]).sort()).toEqual(
          ["acao", "area", "dados", "descricao", "entidade", "id", "modelo_id", "motivo", "oculto", "origem", "quando", "registro_id", "rotulo", "tabela", "tenant_id", "user_id", "user_nome", "verbo"].sort());
        expect(g).toMatchObject({ verbo: "fechou_custo", area: "planejamento", origem: "pessoa", rotulo: p.nome, modelo_id: p.m, qtd: 1, linhas_truncadas: false, tenant_id: T });
        expect(g.linhas[0]).toMatchObject({ id: a, acao: "editar", tabela: "modelos", registro_id: p.m, modelo_id: p.m, verbo: "fechou_custo", origem: "pessoa", user_id: ADM, user_nome: "Ana Admin", oculto: false });
        expect(g.quando).toMatch(/^2031-03-01T10:00:00\.000000Z$/);
        expect(typeof g.loja_nome).toBe("string");
      });
    });
    it("linha nova (colunas preenchidas) tem prioridade sobre a regra derivada; rótulo, modelo_id e verbo vêm da coluna", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const mid = ID(55);
        const a = await ins(c, { ts: ts(0), tab: "parcelas", ent: "Parcela", verbo: "pagou", modelo: mid, rotulo: "Parcela 3", origem: "pessoa", desc: "texto qualquer" });
        const r = await listar(c, ADM);
        expect(r.grupos[0]).toMatchObject({ verbo: "pagou", rotulo: "Parcela 3", modelo_id: mid, area: "financeiro" });
        expect(r.grupos[0].linhas[0]).toMatchObject({ id: a, verbo: "pagou", rotulo: "Parcela 3", modelo_id: mid, descricao: "texto qualquer" });
      });
    });
    it("a regra do grupo: verbo específico vence; área do grupo = a da linha do verbo", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await ins(c, { ts: ts(0), tab: "cad", ent: "CAD", salvar: ID(60) });
        await ins(c, { ts: ts(1), tab: "parcelas", ent: "Parcela", verbo: "pagou", salvar: ID(60) });
        await ins(c, { ts: ts(2), tab: "modelos", ent: "Modelo", salvar: ID(60) });
        const r = await listar(c, ADM);
        expect(r.grupos.length).toBe(1);
        expect(r.grupos[0]).toMatchObject({ verbo: "pagou", area: "financeiro", qtd: 3 });
      });
    });
  });

  // ── a base REAL da cópia (linhas antigas: as 6 colunas novas nulas)
  describe("dados REAIS da cópia: andar por TODA a Auditoria de uma loja, página a página", () => {
    /** Anda de `limite` em `limite` até acabar; devolve os grupos e o nº de páginas. */
    async function anda(c: Client, quem: "super" | string, filtros: Record<string, unknown>, limite: number): Promise<{ grupos: any[]; paginas: number }> {
      const grupos: any[] = [];
      let cur: unknown = null;
      let paginas = 0;
      for (; paginas < 400; ) {
        const p = await listar(c, quem, filtros, cur, limite);
        paginas++;
        grupos.push(...p.grupos);
        cur = p.proximo_cursor;
        if (cur === null) break;
      }
      expect(cur, "o cursor tem de acabar").toBeNull();
      return { grupos, paginas };
    }
    const PALAVRAS = new RegExp(`(${PALAVRAS_DINHEIRO.join("|").replace(/ /g, "[ _]")})`);
    const norm = (k: string) => k.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

    it("Loja Teste (admin da loja): cada linha aparece 1 vez, a soma das qtd = a contagem do banco, sem pessoa inventada, verbo/área do vocabulário, ordem estável", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const { grupos, paginas } = await anda(c, ADM, { mostrar_sistema: true }, 100);
        const total = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE tenant_id = $1`, [T])).n);
        expect(total).toBeGreaterThan(4000);
        expect(paginas).toBeGreaterThan(5);
        expect(new Set(grupos.map((g) => g.chave)).size).toBe(grupos.length); // grupo nenhum repetido entre páginas
        expect(grupos.reduce((a, g) => a + g.qtd, 0)).toBe(total); // linha nenhuma sumiu
        const todas = grupos.flatMap((g) => g.linhas);
        expect(todas.length).toBe(total - grupos.reduce((a, g) => a + (g.qtd - g.linhas.length), 0));
        expect(new Set(todas.map((l: any) => l.id)).size).toBe(todas.length);
        // ordem: mais novo primeiro; empate de hora = chave maior primeiro (ordem "C")
        for (let i = 1; i < grupos.length; i++) {
          const a = grupos[i - 1];
          const b = grupos[i];
          const ordenado = a.quando > b.quando || (a.quando === b.quando && Buffer.compare(Buffer.from(a.chave), Buffer.from(b.chave)) > 0);
          expect(ordenado, `${a.quando} ${a.chave} antes de ${b.quando} ${b.chave}`).toBe(true);
        }
        // as linhas reais: verbo/área do vocabulário, pessoa nunca inventada
        const reais = await c.query(`SELECT id, user_id, user_nome, origem, motivo FROM public.audit_log WHERE tenant_id = $1`, [T]);
        const porId = new Map<string, any>(reais.rows.map((r: any) => [r.id, r]));
        let semPessoa = 0;
        for (const g of grupos) {
          expect(g.linhas.length === Math.min(g.qtd, 500)).toBe(true);
          for (const l of g.linhas) {
            expect(VERBOS as readonly string[], l.tabela).toContain(l.verbo);
            expect(AREAS as readonly string[], l.tabela).toContain(l.area);
            expect(["pessoa", "sistema"]).toContain(l.origem);
            const r = porId.get(l.id);
            expect(l.user_id, "user_id vem do banco, nunca é inventado").toBe(r.user_id);
            if (r.user_id === null) {
              semPessoa++;
              expect(l.origem).toBe("sistema");
              expect(l.user_nome).toBe(`Sistema (${r.motivo ?? "não identificado"})`); // linha antiga = "não identificado"; a gravada pelo sistema (setup do teste) = o motivo
            } else {
              expect(l.origem).toBe("pessoa");
              expect(l.user_nome).toBe(r.user_nome ?? l.user_nome); // o nome gravado na linha
              expect(l.user_nome.length).toBeGreaterThan(0);
            }
          }
        }
        expect(semPessoa).toBeGreaterThan(1000); // a cópia tem linhas antigas sem pessoa: elas aparecem como Sistema, só com mostrar_sistema
        // sem mostrar_sistema elas somem (a lista normal só tem gente)
        const so = await anda(c, ADM, {}, 500);
        expect(so.grupos.reduce((a, g) => a + g.qtd, 0)).toBe(total - semPessoa);
        expect(so.grupos.every((g) => g.origem === "pessoa")).toBe(true);
      });
    }, 120000);
    it("antes e DEPOIS da passagem do passado (670000): o verbo e a origem que a leitura DERIVA da linha antiga são os mesmos que a passagem grava; a pessoa do sistema vira 'Sistema (<motivo>)' com o motivo gravado", async () => {
      const a670 = AUDG_ARQUIVOS["670000"];
      if (!existsSync(ROOT + a670.mig)) return; // a Task 5 ainda não entregou
      await withTx(async (c) => {
        await cenario(c);
        const antes = await anda(c, ADM, { mostrar_sistema: true }, 500);
        const derivado = new Map<string, any>(antes.grupos.flatMap((g) => g.linhas).map((l: any) => [l.id, l]));
        expect(derivado.size).toBeGreaterThan(4000);
        await aplicarArquivo(c, a670.mig);
        await zeraTravas(c);
        await semUsuario(c);
        let faltam = Number((await um<{ n: string }>(c, `SELECT public._audit_passado_rodar(20000) AS n`)).n);
        for (let i = 0; faltam > 0 && i < 10; i++) faltam = Number((await um<{ n: string }>(c, `SELECT public._audit_passado_rodar(20000) AS n`)).n);
        expect(faltam).toBe(0);
        const depois = await anda(c, ADM, { mostrar_sistema: true }, 500);
        const reais = new Map<string, any>((await c.query(`SELECT id, verbo, origem, motivo, user_id, rotulo, modelo_id FROM public.audit_log WHERE tenant_id = $1`, [T])).rows.map((r: any) => [r.id, r]));
        let sistema = 0;
        let diferentes = 0;
        for (const l of depois.grupos.flatMap((g) => g.linhas)) {
          const r = reais.get(l.id);
          expect(l.verbo, `${l.tabela}/${l.acao}`).toBe(r.verbo);
          expect(l.origem).toBe(r.origem);
          expect(l.user_id).toBe(r.user_id);
          if (r.user_id === null) {
            sistema++;
            expect(l.user_nome).toBe(`Sistema (${r.motivo})`);
          }
          const d = derivado.get(l.id);
          if (d && (d.verbo !== l.verbo || d.origem !== l.origem)) diferentes++;
        }
        expect(sistema).toBeGreaterThan(1000);
        expect(diferentes, "o que a leitura deriva da linha antiga = o que a passagem do passado grava").toBe(0);
        // o filtro 'sistema' e o de motivo seguem a mesma regra depois do preenchimento
        const so = await anda(c, ADM, { user_id: "sistema" }, 500);
        expect(so.grupos.every((g) => g.origem === "sistema")).toBe(true);
        expect(so.grupos.reduce((a, g) => a + g.qtd, 0)).toBe(sistema);
      });
    }, 300000);
    it("Loja Teste ('Ver Auditoria' sem custos): a máscara independente — campo com palavra de dinheiro nunca sai com valor; mesma contagem do admin", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const adm = await anda(c, ADM, { mostrar_sistema: true }, 500);
        const ver = await anda(c, VER, { mostrar_sistema: true }, 500);
        expect(ver.grupos.map((g) => g.chave)).toEqual(adm.grupos.map((g) => g.chave)); // a máscara não muda quem aparece nem a ordem
        let ocultas = 0;
        const vazamentos: string[] = [];
        for (const g of ver.grupos) {
          for (const l of g.linhas) {
            const d = l.dados;
            if (d && typeof d === "object" && !Array.isArray(d)) {
              for (const [k, v] of Object.entries<any>(d)) {
                const sensivelPelaPalavra = PALAVRAS.test(norm(k)) && !(EXCECOES_DINHEIRO as readonly string[]).includes(k);
                const oculto = v && typeof v === "object" && v.oculto === true;
                if (oculto) ocultas++;
                if (sensivelPelaPalavra && !oculto && !TABELAS_DINHEIRO.includes(l.tabela as any) && !l.tabela.startsWith("ocs_")) vazamentos.push(`${l.tabela}.${k}`);
                if (l.tabela === "parcelas" && k === "valor" && !oculto) vazamentos.push("parcelas.valor");
              }
            }
            expect(JSON.stringify(l.descricao ?? ""), l.tabela).not.toMatch(/R\$ ?\d/);
          }
        }
        expect(vazamentos).toEqual([]);
        expect(ocultas).toBeGreaterThan(20); // a cópia tem muita edição de preço/custo: a máscara trabalhou de verdade
        expect(JSON.stringify(adm.grupos)).toContain("preco"); // e o admin vê as chaves cruas (a comparação não é vazia)
      });
    }, 180000);
    it("a MAIOR loja da cópia (26 mil linhas), vista pelo super admin: cursor de 500 em 500 fecha a conta (sem repetir, sem sumir) e a página cheia cabe no orçamento de linhas", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const g = await um<{ id: string; n: string }>(c, `SELECT tenant_id AS id, count(*) AS n FROM public.audit_log WHERE tenant_id IS NOT NULL AND tenant_id <> $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 1`, [T]);
        const { grupos, paginas } = await anda(c, "super", { tenant_id: g.id, mostrar_sistema: true }, 500);
        const total = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE tenant_id = $1`, [g.id])).n);
        expect(total).toBeGreaterThan(20000);
        expect(new Set(grupos.map((x) => x.chave)).size).toBe(grupos.length);
        expect(grupos.reduce((a, x) => a + x.qtd, 0)).toBe(total);
        expect(paginas).toBeGreaterThan(4);
        // cada página respeita o orçamento de 5.000 linhas
        let cur: unknown = null;
        for (let i = 0; i < 3; i++) {
          const p = await listar(c, "super", { tenant_id: g.id, mostrar_sistema: true }, cur, 500);
          expect(linhas(p).length).toBeLessThanOrEqual(5000);
          cur = p.proximo_cursor;
        }
      });
    }, 300000);
    it("super admin sem filtro de loja: as lojas e as linhas sem loja entram, cada uma no seu grupo; ninguém mistura lojas no mesmo grupo", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await listar(c, "super", { mostrar_sistema: true, de: "2026-06-01T00:00:00Z", ate: "2026-07-05T00:00:00Z" }, null, 500);
        expect(p.grupos.length).toBeGreaterThan(0);
        for (const g of p.grupos) {
          const lojas = new Set(g.linhas.map((l: any) => l.tenant_id));
          expect(lojas.size, g.chave).toBe(1);
          expect(g.tenant_id ?? null).toBe([...lojas][0] ?? null);
        }
      });
    }, 120000);
  });

  // ── índices (660000): EXPLAIN do MESMO texto que a função executa
  describe("índices da 660000 e EXPLAIN dos 4 filtros principais (os mesmos índices do arquivo, sem CONCURRENTLY, dentro da txn)", () => {
    const criaIndicesDoArquivo = async (c: Client): Promise<string[]> => {
      const sql = lerArquivo(MIG660);
      const cmds = sql.match(/^CREATE INDEX CONCURRENTLY IF NOT EXISTS [^;]+;/gm) ?? [];
      expect(cmds.length).toBe(3);
      const nomes: string[] = [];
      for (const cmd of cmds) {
        nomes.push(/IF NOT EXISTS (\S+)/.exec(cmd)![1]);
        await c.query(cmd.replace("CONCURRENTLY IF NOT EXISTS ", ""));
      }
      await c.query(`ANALYZE public.audit_log`);
      return nomes;
    };
    const nos = (plano: any): any[] => {
      const out: any[] = [];
      const anda = (n: any) => {
        out.push(n);
        for (const f of n.Plans ?? []) anda(f);
      };
      anda(plano[0].Plan);
      return out;
    };
    const explica = async (c: Client, filtros: Record<string, unknown>, o: { super?: boolean; tenant?: string | null; mask?: boolean; lo?: string | null; hi?: string | null } = {}) => {
      const w = (await um<{ w: string }>(c, `SELECT public._auditoria_where($1::jsonb, $2, $3::uuid, $4) AS w`, [JSON.stringify(filtros), o.super ?? false, o.tenant === undefined ? T : o.tenant, o.mask ?? false])).w;
      const s = (await um<{ s: string }>(c, `SELECT public._auditoria_sql_chaves($1, $2::timestamptz, $3::timestamptz, NULL, NULL, 51) AS s`, [w, o.lo ?? null, o.hi ?? null])).s;
      const plano = (await c.query(`EXPLAIN (FORMAT JSON) ${s}`)).rows[0]["QUERY PLAN"];
      // AUDG_EXPLAIN=<arquivo> grava o plano (texto) de cada filtro nesse arquivo: é de onde saem os EXPLAIN do task-4-report.md
      if (process.env.AUDG_EXPLAIN) appendFileSync(process.env.AUDG_EXPLAIN, `EXPLAIN ${JSON.stringify(filtros)} ${JSON.stringify(o)}\n` + (await c.query(`EXPLAIN (COSTS OFF) ${s}`)).rows.map((r: any) => r["QUERY PLAN"]).join("\n") + "\n\n");
      return { sql: s, nos: nos(plano) };
    };
    const semSeq = (ns: any[]) => ns.filter((n) => n["Node Type"] === "Seq Scan" && n["Relation Name"] === "audit_log");
    const usados = (ns: any[]) => ns.map((n) => n["Index Name"]).filter(Boolean) as string[];

    it("os 3 índices do arquivo criam e têm a definição esperada (btree, btree parcial, gin trigram em extensions)", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const nomes = await criaIndicesDoArquivo(c);
        expect(nomes.sort()).toEqual(["idx_audit_log_busca_trgm", "idx_audit_log_tenant_modelo_created", "idx_audit_log_tenant_user_created"]);
        const d = Object.fromEntries((await c.query(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'audit_log'`)).rows.map((r: any) => [r.indexname, r.indexdef]));
        expect(d["idx_audit_log_tenant_user_created"]).toContain("USING btree (tenant_id, user_id, created_at DESC)");
        expect(d["idx_audit_log_tenant_modelo_created"]).toContain("USING btree (tenant_id, modelo_id, created_at DESC) WHERE (modelo_id IS NOT NULL)");
        expect(d["idx_audit_log_busca_trgm"]).toContain("USING gin");
        expect(d["idx_audit_log_busca_trgm"]).toContain("gin_trgm_ops");
        // o índice antigo do plano segue lá
        expect(d["idx_audit_user"]).toBeDefined();
        // o arquivo pina a MESMA definição que o banco devolve (a guarda e a pós-condição dele a comparam; `extensions.` sai da comparação porque o search_path decide se o banco o imprime)
        const sql = lerArquivo(MIG660);
        for (const nome of nomes) expect(sql, nome).toContain(`'${d[nome].replace(/extensions\./g, "").replace(/'/g, "''")}'`);
      });
    });
    it("loja+período, loja+pessoa, loja+produto e busca: nenhum varre audit_log inteira, e usam o índice certo", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await produto(c);
        // dados em volume para o planejador ter o que estimar
        await c.query(
          `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, created_at, origem, modelo_id)
           SELECT $1, CASE WHEN g % 7 = 0 THEN $2::uuid ELSE $3::uuid END, 'x', 'editar', 'Modelo', 'modelos', gen_random_uuid(), 'Editou Modelo "Vestido ' || g || '"',
                  '2031-03-01T10:00:00Z'::timestamptz + make_interval(secs => g), 'pessoa', CASE WHEN g % 5 = 0 THEN $4::uuid END
             FROM generate_series(1, 6000) g`, [T, ADM, VER, p.m]);
        await ins(c, { ts: ts(50), desc: 'Editou Modelo "Termoraro zzqxv"' });
        await criaIndicesDoArquivo(c);
        const lo = "2031-03-01T00:00:00Z";
        const hi = "2031-03-02T00:00:00Z";
        // 1. loja + período
        const a = await explica(c, { de: lo, ate: hi }, { lo, hi });
        expect(semSeq(a.nos).length, a.sql).toBe(0);
        expect(usados(a.nos).some((n) => ["idx_audit_tenant_created", "idx_audit_created"].includes(n)), usados(a.nos).join()).toBe(true);
        // 2. loja + pessoa
        const b = await explica(c, { user_id: ADM, ...F31 }, { lo, hi });
        expect(semSeq(b.nos).length, b.sql).toBe(0);
        expect(usados(b.nos)).toContain("idx_audit_log_tenant_user_created");
        // 3. loja + produto (REF)
        const d = await explica(c, { busca: p.ref, ...F31 }, { lo, hi });
        expect(semSeq(d.nos).length, d.sql).toBe(0);
        expect(usados(d.nos).some((n) => ["idx_audit_log_tenant_modelo_created", "idx_audit_log_registro"].includes(n)), usados(d.nos).join()).toBe(true);
        // 4. busca por texto (sem produto): o trigram
        const e = await explica(c, { busca: "Termoraro zzqxv", ...F31 }, { lo, hi });
        expect(semSeq(e.nos).length, e.sql).toBe(0);
        expect(usados(e.nos)).toContain("idx_audit_log_busca_trgm");
        // o mesmo SQL que a função executa (o texto, não uma cópia): a função devolve o mesmo resultado que rodar o texto
        const direto = await c.query(a.sql);
        expect(direto.rows.length).toBeGreaterThan(0);
        // a mesma busca para o perfil mascarado também não varre
        const m = await explica(c, { busca: "Termoraro zzqxv", ...F31 }, { lo, hi, mask: true });
        expect(semSeq(m.nos).length, m.sql).toBe(0);
        expect(usados(m.nos)).toContain("idx_audit_log_busca_trgm");
      });
    });
    it("a página inteira roda com os índices (fase 1 + fase 2) e dá o mesmo resultado de sem índices", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const p = await produto(c);
        for (let i = 0; i < 12; i++) await ins(c, { ts: ts(i), u: i % 2 ? ADM : VER, nome: i % 2 ? "Ana Admin" : "Vera Leitora", reg: p.m, modelo: i % 3 ? p.m : null, desc: `Editou Modelo "Item ${i}"` });
        const sem = await listar(c, ADM, { ...F31, busca: "Item" }, null, 100);
        await criaIndicesDoArquivo(c);
        const com = await listar(c, ADM, { ...F31, busca: "Item" }, null, 100);
        expect(chaves(com)).toEqual(chaves(sem));
        expect(ids(com)).toEqual(ids(sem));
        expect(com.grupos.length).toBe(12);
      });
    });
  });
});


void tentaSql;
void sufixo;
