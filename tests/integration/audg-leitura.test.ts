/**
 * Auditoria global — Task 4 (Deploy B): a LEITURA da Auditoria por RPC, com máscara de custo e índices.
 * Migrations `20261231650000_auditoria_leitura` (21 funções: 4 públicas + 17 auxiliares) e `20261231660000_auditoria_indices` (3 índices, CREATE INDEX CONCURRENTLY, FORA de txn);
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
import { aplicaMural } from "./mural-helpers";
import { AUDG_ARQUIVOS, ROOT, dropAudgSePreciso, desfazMuralAreaSePreciso, zeraTravas, criaUsuario, comoLogin, erroDe, tentaSql, lerArquivo, UID } from "./audg-helpers";
import { MD5_650, MD5_650_ALTERADAS } from "./audg-leitura-md5";
import { HISTQ_DOWN, HISTQ_MIG, HISTQ_MD5 } from "./histq-helpers";
import { AREAS, AREAS_POR_TABELA, CASOS_CAMPO, COLUNAS_DINHEIRO, EXCECOES_DINHEIRO, JSON_CHAVEADAS_PELA_LOJA, JSON_CHAVE_DE_DADO, JSON_CHAVES_INTERNAS, NUMJSON_DINHEIRO, NUMJSON_SEGURAS, TABELAS_AUDITORIA_PENDENTE, OCS_SEGURAS, OCS_SENSIVEIS, PALAVRAS_DINHEIRO, ROTULOS_NUMERICOS_SEGUROS, TABELAS_DINHEIRO } from "../fixtures/audit-campos-sensiveis";
import { VERBOS } from "../fixtures/audit-verbo-casos";

const MIG650 = AUDG_ARQUIVOS["650000"].mig;
const DOWN650 = AUDG_ARQUIVOS["650000"].down;
const MIG660 = AUDG_ARQUIVOS["660000"].mig;
const DOWN660 = AUDG_ARQUIVOS["660000"].down;
const DROP660 = AUDG_ARQUIVOS["660000"].drop!;

const HELPERS = [
  "_auditoria_area(text)", "_auditoria_campo_sensivel(text,text)", "_auditoria_sem_valor(text)", "_auditoria_numjson_ok(text,text)", "_auditoria_dados_mascarados(text,jsonb,integer)", "_auditoria_rotulo_ef(text,text)",
  "_auditoria_descricao_segura(text,text,text,text)", "_auditoria_origem_ef(text,uuid)", "_auditoria_pessoa_nome(uuid,text,text,text,text)",
  "_auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)", "_auditoria_verbo_ef(text,text,text,jsonb)", "_auditoria_verbo_grupo(text[])", "_auditoria_busca_modelos(text,boolean,uuid,uuid)",
  "_auditoria_pode_loja()", "_auditoria_where(jsonb,boolean,uuid,boolean)",
  "_auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)",
  "_auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)",
];
const PUBLICAS = ["auditoria_listar(jsonb,jsonb,integer)", "auditoria_pessoas(uuid)", "auditoria_falhas_listar(integer,uuid)", "auditoria_registrar_exportacao(jsonb,integer)"];
/** A única função que a 650000 redefine (já existia, da 20261231120000): historico_modelo(uuid). */
const HIST_SIG = "public.historico_modelo(uuid)";
const HIST = MD5_650_ALTERADAS[HIST_SIG];
/** O texto de ANTES, lido do `_down` (o `_down` o devolve entre `$texto$`): serve de referência "como era" nos testes. */
const textoHistAntes = (down: string): string => {
  const m = /EXECUTE \$texto\$([\s\S]*?)\$texto\$;/.exec(down);
  if (!m) throw new Error("_down sem o texto de antes do historico_modelo");
  return m[1] + "\n";
};

// ───────────────────────── infraestrutura ─────────────────────────
/** 600000 → 610000 → 620000 → 650000, uma a uma (nunca `aplicaAudg(c, "650000")`: ele aplicaria também os arquivos das outras Tasks que já estiverem no disco). */
async function prepara(c: Client): Promise<void> {
  await desfazMuralAreaSePreciso(c); // o Mural (950000) redefine a `_auditoria_area`: a 650000 so reaplica sobre o texto dela (LIFO)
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
/** Aplica um arquivo na txn e devolve o erro (ou null): `aplicarArquivo` já protege a txn com savepoint, então dá para consultar depois. */
async function tentaArquivo(c: Client, arq: string): Promise<{ code?: string; message: string } | null> {
  let e: any = null;
  try {
    await aplicarArquivo(c, arq);
  } catch (x) {
    e = x;
  }
  await zeraTravas(c);
  return e ? { code: e.code, message: String(e.message) } : null;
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
    for (const s of [sql660, lerArquivo(DOWN660), lerArquivo(DROP660)]) expect(/[^\x00-\x7F]/.test(s)).toBe(false);
    // 650000 e o _down: ASCII puro, menos UMA ocorrencia - o texto VIVO do historico_modelo tem o literal 'Não autenticado' (copiado byte a byte para o md5 bater; o arquivo declara UTF8)
    for (const s of [sql650, down650]) expect(s.replace(/'N\u00e3o autenticado'/g, "'N?o autenticado'")).not.toMatch(/[^\x00-\x7F]/);
    expect((sql650.match(/N\u00e3o autenticado/g) ?? []).length).toBe(1);
    expect((down650.match(/N\u00e3o autenticado/g) ?? []).length).toBe(1);
    expect((sql650.match(/^BEGIN;$/gm) ?? []).length).toBe(1);
    expect((sql650.match(/^COMMIT;$/gm) ?? []).length).toBe(1);
    expect(sql650).toContain("DO $guarda$");
    expect(sql650).toContain("DO $pos$");
    expect(sql650).toContain("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;");
    expect(sql650).toContain("audg650_trgm");
    expect(sql650).toContain("NOTIFY pgrst, 'reload schema';");
    expect(sql650).toContain("SET client_encoding = 'UTF8';");
    expect(sql650).toContain("SET LOCAL lock_timeout");
    // a guarda não cita md5 de função de OUTRA migration (o md5 delas muda na revisão da Task 2) - a ÚNICA exceção é o historico_modelo (ANTES e DEPOIS dele)
    for (const velho of ["63e5855f24d17914aef609e35ffc499b", "b102e335029fcd1e14bdb6369ffef74a", "238c83e980f22e06ec1ba6364d90c6b0", "08c3b4e28a7540713f136e37d18efca5"]) expect(sql650).not.toContain(velho);
  });
  it("650000: o cabeçalho ACCEPTED-MD5 e o registro gerado têm as 21 funções NOVAS e o historico_modelo (ANTES dc0828e8, DEPOIS) com o mesmo md5", () => {
    expect(Object.keys(MD5_650).length).toBe(21);
    for (const [sig, md] of Object.entries(MD5_650)) expect(sql650).toContain(`--   ${sig}  ANTES (ausente: funcao NOVA)  DEPOIS ${md}`);
    expect(Object.keys(MD5_650_ALTERADAS)).toEqual([HIST_SIG]);
    expect(HIST.antes).toBe("dc0828e89f5c166a0802b6d36ca60523"); // = o md5 de HISTQ_MD5.depois (a 20261231120000, no ar desde o 61º)
    expect(HIST.depois).not.toBe(HIST.antes);
    expect(sql650).toContain(`--   ${HIST_SIG}  ANTES ${HIST.antes}  DEPOIS ${HIST.depois}`);
    // a guarda e a pos-condicao da ida citam os dois; o _down cita os dois (aceita ANTES ou DEPOIS) e confere o ANTES na pos-condicao
    expect(sql650).toContain(`v NOT IN ('${HIST.antes}', '${HIST.depois}')`);
    expect(sql650).toContain(`v <> '${HIST.depois}'`);
    expect(down650).toContain(`v NOT IN ('${HIST.antes}', '${HIST.depois}')`);
    expect(down650).toContain(`<> '${HIST.antes}'`);
  });
  it("650000: o texto do historico_modelo na ida bate com o DEPOIS e o que o _down devolve bate com o ANTES; as 3 trocas são as únicas diferenças", () => {
    const marca = "-- historico_modelo: JA EXISTIA";
    const ini = sql650.indexOf(marca);
    expect(ini).toBeGreaterThan(-1);
    const corpo = sql650.slice(ini).replace(/^-- [^\n]*\n/, "");
    // o texto vivo do historico_modelo fecha `END $function$` na MESMA linha (as 21 do gerador fecham em linha propria): o `;` do arquivo vem logo depois do `$function$`
    const fim = corpo.indexOf("$function$;");
    expect(fim).toBeGreaterThan(0);
    const depois = corpo.slice(0, fim) + "$function$\n";
    expect(md5Texto(depois)).toBe(HIST.depois);
    const antes = textoHistAntes(down650);
    expect(md5Texto(antes)).toBe(HIST.antes);
    // diferença mínima: tirando as linhas acrescentadas/trocadas, o resto é igual byte a byte
    const la = antes.split("\n");
    const ld = depois.split("\n");
    const so_antes = la.filter((l) => !ld.includes(l));
    const so_depois = ld.filter((l) => !la.includes(l));
    expect(so_antes.length).toBe(1); // a linha de `dados` de hoje
    expect(so_antes[0]).toContain("'dados', CASE WHEN gm.gemeo IS TRUE THEN a.dados - 'status_desenvolvimento' ELSE a.dados END) AS ev");
    const codigo = so_depois.filter((l) => l.trim() !== "" && !l.trim().startsWith("--"));
    expect(codigo.length).toBe(4);
    expect(codigo).toContain("  v_mask boolean;");
    expect(codigo).toContain("  v_mask := NOT (coalesce(public.is_super_admin(), false) OR coalesce(public.is_tenant_admin(), false) OR coalesce(public._pode_ver_custos(), false));");
    expect(codigo.some((l) => l.includes("'dados', CASE WHEN v_mask THEN public._auditoria_dados_mascarados(a.tabela, CASE WHEN gm.gemeo IS TRUE THEN a.dados - 'status_desenvolvimento' ELSE a.dados END)"))).toBe(true);
    expect(codigo.join("\n")).not.toContain("a.acao"); // a máscara vale para TODA ação (criar, editar, excluir...), não só a exclusão
    expect(codigo.some((l) => l.trim() === "ELSE CASE WHEN gm.gemeo IS TRUE THEN a.dados - 'status_desenvolvimento' ELSE a.dados END END) AS ev")).toBe(true);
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
    it("registro: as 21 funções no md5 do arquivo, 1 assinatura por nome, ACL (4 públicas só authenticated+service_role; 17 auxiliares só service_role), pg_trgm no schema extensions", async () => {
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
        // o historico_modelo (a ÚNICA já existente que a 650000 redefine): md5 DEPOIS, 1 assinatura, a ACL de antes (authenticated + service_role; sem anon nem PUBLIC), DEFINER, STABLE, search_path fixo
        expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [HIST_SIG])).m).toBe(HIST.depois);
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'historico_modelo'`)).n).toBe("1");
        const ph = await um<any>(c,
          `SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', $1::regprocedure, 'EXECUTE') AS srv, p.prosecdef, p.provolatile, p.proconfig, p.proacl::text AS acl,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = $1::regprocedure`, [HIST_SIG]);
        expect([ph.anon, ph.pub, ph.auth, ph.srv, ph.prosecdef, ph.provolatile]).toEqual([false, false, true, true, true, "s"]);
        expect((ph.proconfig ?? []).join(",")).toContain("search_path=public");
        expect(ph.acl).toBe("{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}");
        // as 4 públicas são DEFINER com search_path fixo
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
        const antes = await um<{ m: string }>(c, `SELECT md5(string_agg(pg_get_functiondef(p.oid), '' ORDER BY p.proname)) AS m FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND (proname LIKE '%auditoria%' OR proname = 'historico_modelo')`);
        expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [HIST_SIG])).m).toBe(HIST.depois);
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
      // reaplicar 2x: o conjunto (as 21 + o historico_modelo) fica byte a byte igual
      await withTx(async (c) => {
        await prepara(c);
        const soma = () => um<{ m: string }>(c, `SELECT md5(string_agg(pg_get_functiondef(p.oid), '' ORDER BY p.proname)) AS m FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND (proname LIKE '%auditoria%' OR proname = 'historico_modelo')`);
        const a = await soma();
        await aplicarArquivo(c, MIG650);
        await zeraTravas(c);
        expect((await soma()).m).toBe(a.m);
      });
      // historico_modelo com texto de OUTRA frente: a ida recusa (audg650_texto) e NADA muda; sem ele (a 20261231120000 nunca aplicada) = audg650_dep
      await withTx(async (c) => {
        await prepara(c);
        await aplicarArquivo(c, DOWN650);
        await zeraTravas(c);
        await c.query(`CREATE OR REPLACE FUNCTION public.historico_modelo(_modelo_id uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '[]'::jsonb $$`);
        const e: any = await tentaArquivo(c, MIG650);
        expect(e?.code).toBe("P0001");
        expect(String(e?.message)).toContain("audg650_texto");
        expect(String(e?.message)).toContain("historico_modelo");
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'auditoria_listar'`)).n).toBe("0");
      });
      await withTx(async (c) => {
        await prepara(c);
        await aplicarArquivo(c, DOWN650);
        await zeraTravas(c);
        await c.query(`DROP FUNCTION public.historico_modelo(uuid)`);
        const e: any = await tentaArquivo(c, MIG650);
        expect(e?.code).toBe("P0001");
        expect(String(e?.message)).toContain("audg650_dep");
        expect(String(e?.message)).toContain("historico_modelo");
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
    it("o _down devolve o historico_modelo ao texto de ANTES, apaga as 21 funções (a extensão fica) e a ida de novo volta ao mesmo md5; _down com texto desconhecido recusa", async () => {
      await withTx(async (c) => {
        await prepara(c);
        await aplicarArquivo(c, DOWN650);
        await zeraTravas(c);
        const hm = () => um<{ m: string; acl: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m, proacl::text AS acl FROM pg_proc WHERE oid = $1::regprocedure`, [HIST_SIG]);
        expect((await hm()).m).toBe(HIST.antes); // o texto da 20261231120000, de volta
        expect((await hm()).acl).toBe("{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}");
        await aplicarArquivo(c, DOWN650); // o _down 2x: sem efeito, sem erro
        await zeraTravas(c);
        expect((await hm()).m).toBe(HIST.antes);
        const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%auditoria%' AND proname <> '_auditoria_pode'`);
        expect(n.n).toBe("0");
        const ext = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_extension WHERE extname = 'pg_trgm'`);
        expect(ext.n).toBe("1");
        await aplicarArquivo(c, MIG650);
        await zeraTravas(c);
        for (const [sig, md] of Object.entries(MD5_650)) expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m, sig).toBe(md);
        expect((await hm()).m).toBe(HIST.depois);
        // historico_modelo com texto de OUTRA frente: o _down recusa (audg650_down_texto) e NADA muda (as 21 seguem la)
        await c.query(`CREATE OR REPLACE FUNCTION public.historico_modelo(_modelo_id uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '[]'::jsonb $$`);
        const eh: any = await tentaArquivo(c, DOWN650);
        expect(eh?.code).toBe("P0001");
        expect(String(eh?.message)).toContain("audg650_down_texto");
        expect(String(eh?.message)).toContain("historico_modelo");
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'auditoria_listar'`)).n).toBe("1");
      });
      await withTx(async (c) => {
        await prepara(c);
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
        // nada mudou: o historico_modelo segue no DEPOIS
        expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [HIST_SIG])).m).toBe(HIST.depois);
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
        // aninhado (dentro de uma coluna JSON da lista permitida: modelos.proporcoes): objeto dentro de de/para e lista de objetos passam pelo crivo do NOME; chave JSON fora da lista some inteira
        expect(await M("modelos", { proporcoes: { de: { preco: 1, nome: "n" }, para: { preco: 2, nome: "m" } } })).toEqual({ proporcoes: { de: { preco: OC, nome: "n" }, para: { preco: OC, nome: "m" } } });
        expect(await M("modelos", { proporcoes: [{ valor: 5, nome: "a" }, 3, "x"] })).toEqual({ proporcoes: [{ valor: OC, nome: "a" }, 3, "x"] });
        expect(await M("modelos", { x: { de: { preco: 1, nome: "n" }, para: { preco: 2, nome: "m" } } })).toEqual({ x: OC });
        expect(await M("modelos", { lista: [{ valor: 5, nome: "a" }, 3, "x"] })).toEqual({ lista: OC });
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
    it("_auditoria_descricao_segura: com algarismo a descrição é REMONTADA (ação + entidade + rótulo sem valor); sem algarismo passa inteira (I7); o texto do sistema 'regerar_skus_loja' passa limpo", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const D = async (a: string | null, e: string | null, r: string | null, d: string | null) => (await um<{ v: string }>(c, `SELECT public._auditoria_descricao_segura($1, $2, $3, $4) AS v`, [a, e, r, d])).v;
        expect(await D("editar", "Parcela", "Parcela 1 R$ 55,00", "Editou Parcela \"Parcela 1 R$ 55,00\"")).toBe('Editou Parcela "Parcela 1 [valor oculto]"');
        expect(await D("criar", "Modelo", "Vestido X", "Criou Modelo \"Vestido X\"")).toBe('Criou Modelo "Vestido X"');
        expect(await D("excluir", "Modelo", null, "Excluiu Modelo")).toBe("Excluiu Modelo");
        expect(await D("editar", "Modelo", "Outro", "texto livre sem numero nenhum")).toBe("texto livre sem numero nenhum"); // sem algarismo não há valor a esconder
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
    it("_auditoria_chave: salvar_id + pessoa + loja + faixa fixa de 30 min; sem ele hora(µs, UTC)+pessoa+loja; sem pessoa/loja não vira NULL; é estável e ordenável", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const K = async (s: string | null, t: string, u: string | null, m: string | null, ten: string | null) =>
          (await um<{ k: string }>(c, `SELECT public._auditoria_chave($1::uuid, $2::timestamptz, $3::uuid, $4, $5::uuid) AS k`, [s, t, u, m, ten])).k;
        const faixa = (t: string) => Math.floor(Date.parse(t) / 1800000);
        expect(await K(ID(1), ts(0), ADM, null, T)).toBe(`s:${ID(1)}|${ADM}|${T}|${faixa(ts(0))}`);
        expect(await K(ID(1), ts(0), null, "servidor", null)).toBe(`s:${ID(1)}|sistema:servidor|-|${faixa(ts(0))}`);
        expect(await K(ID(1), ts(0), ADM, null, T)).toBe(await K(ID(1), ts(29, 59), ADM, null, T)); // mesma faixa de 30 min (10:00 a 10:30)
        expect(await K(ID(1), ts(0), ADM, null, T)).not.toBe(await K(ID(1), ts(30), ADM, null, T)); // faixa seguinte
        expect(await K(ID(1), ts(0), ADM, null, T)).not.toBe(await K(ID(1), ts(0), VER, null, T)); // outra pessoa
        expect(await K(ID(1), ts(0), ADM, null, T)).not.toBe(await K(ID(1), ts(0), ADM, null, ID(9))); // outra loja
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
    it("_auditoria_area: a fixture (inclui tabelas novas: OCs e itens, papéis, variantes, coleções, Mural) e tabela desconhecida = 'outros'; toda tabela AUDITADA cai numa área própria", async () => {
      await withTx(async (c) => {
        await prepara(c);
        await aplicaMural(c, "950000"); // as tabelas `mural_*` (fixture e fn_audit da 940000) so caem em planejamento com o prefixo que a 950000 ensina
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
        // vazio (admin sem loja) OU recusa 42501 (quem so tem a permissao e nao tem loja ativa: a permissao so vale na loja atual)
        await como(c, quem);
        const x = await tentaSql(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 50) AS j`, [JSON.stringify(f)]);
        if (x !== null) {
          expect((x as any).code, `${rotulo} listar ${JSON.stringify(f)}`).toBe("42501");
          continue;
        }
        const r = await listar(c, quem, f);
        expect(r.grupos, `${rotulo} listar ${JSON.stringify(f)}`).toEqual([]);
        expect(r.proximo_cursor, rotulo).toBeNull();
      }
      await como(c, quem);
      for (const t of [null, TB, T]) {
        const x = await tentaSql(c, `SELECT public.auditoria_pessoas($1::uuid) AS j`, [t]);
        if (x !== null) {
          expect((x as any).code, `${rotulo} pessoas(${t})`).toBe("42501");
          continue;
        }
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
    it("ACL de verdade: authenticated chama as 4 públicas e NÃO as auxiliares; anon não chama nenhuma; service_role sem JWT cai em 42501", async () => {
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
          for (const s of [`SELECT public.auditoria_listar('{}'::jsonb, NULL, 5)`, `SELECT public.auditoria_pessoas(NULL)`, `SELECT public.auditoria_falhas_listar(5, NULL)`, `SELECT public.auditoria_registrar_exportacao('{}'::jsonb, 1)`]) {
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
        // filtro desconhecido é RECUSADO (M1) e nunca vira SQL
        const e2 = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, x: "'; DROP TABLE audit_log; --" })]);
        expect(e2.code).toBe("P0001");
        expect(e2.message).toContain("auditoria_filtro_invalido: x");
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
        expect(porId(g1a).chave).toBe(`s:${sv}|${ADM}|${T}|${Math.floor(Date.parse(ts(0)) / 1800000)}`);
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
        expect(Object.keys(r).sort()).toEqual(["busca_truncada", "grupos", "mascarado", "proximo_cursor", "sistema_ocultas"]);
        const g = r.grupos[0];
        expect(Object.keys(g).sort()).toEqual(["area", "chave", "linhas", "linhas_truncadas", "loja_nome", "modelo_id", "motivo", "origem", "pessoa", "qtd", "quando", "rotulo", "tenant_id", "verbo"].sort());
        expect(Object.keys(g.pessoa).sort()).toEqual(["nome", "removida", "user_id"]);
        expect(Object.keys(g.linhas[0]).sort()).toEqual(
          ["acao", "area", "dados", "descricao", "descricao_resumida", "entidade", "id", "modelo_id", "motivo", "oculto", "origem", "quando", "registro_id", "rotulo", "tabela", "tenant_id", "user_id", "user_nome", "verbo"].sort());
        expect(g).toMatchObject({ verbo: "fechou_custo", area: "planejamento", origem: "pessoa", rotulo: p.nome, modelo_id: p.m, qtd: 1, linhas_truncadas: false, tenant_id: T });
        expect(g.linhas[0]).toMatchObject({ id: a, acao: "editar", tabela: "modelos", registro_id: p.m, modelo_id: p.m, verbo: "fechou_custo", origem: "pessoa", user_id: ADM, user_nome: "Ana Admin", oculto: false, descricao_resumida: false });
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
                if (sensivelPelaPalavra && !oculto && !TABELAS_DINHEIRO.includes(l.tabela as any) && !l.tabela.startsWith("ocs_") && !["user_permissions", "papeis", "papel_permissoes"].includes(l.tabela)) vazamentos.push(`${l.tabela}.${k}`);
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

  // ───────────────────────── RODADA 1 DE CORREÇÕES (revisão Opus): cada achado nasceu com um teste que FALHA com a entrada descrita na revisão ─────────────────────────
  describe("rodada 1 de correções (C1, I1–I8, M1, M3–M6)", () => {
    const OC = { de: null, para: null, oculto: true };
    const lin = (r: any, id: string) => linhas(r).find((l: any) => l.id === id);
    const at = (h: number, m: number, ano = 2031) => `${ano}-03-01T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000000Z`;
    /** Anda pela lista de `tam` em `tam` e devolve os ids das linhas, na ordem em que vieram. */
    async function andar(c: Client, quem: "super" | string, tam: number, filtros: Record<string, unknown> = F31): Promise<string[]> {
      const vistos: string[] = [];
      let cur: unknown = null;
      for (let guarda = 0; guarda < 60; guarda++) {
        const p = await listar(c, quem, filtros, cur, tam);
        vistos.push(...ids(p));
        cur = p.proximo_cursor;
        if (cur === null) break;
      }
      return vistos;
    }
    /** As colunas numéricas/JSON das tabelas AUDITADAS (com o gatilho fn_audit) que não estão em nenhuma das duas listas da fixture, ou que a função julga diferente da fixture. */
    async function classificaNumJson(c: Client) {
      // número, JSON e QUALQUER lista (text[], uuid[]…): a máscara esconde todos, então todos têm de estar numa das duas listas. Entram também as tabelas que a 630000 ainda vai ligar ao fn_audit
      // (TABELAS_AUDITORIA_PENDENTE): o dia em que o gatilho chegar, o teste não acusa coluna "nova" que já era conhecida.
      const r = await c.query(
        `SELECT DISTINCT k.relname AS t, a.attname AS c FROM pg_class k JOIN pg_namespace n ON n.oid = k.relnamespace
           JOIN pg_attribute a ON a.attrelid = k.oid AND a.attnum > 0 AND NOT a.attisdropped
          WHERE n.nspname = 'public' AND k.relkind = 'r'
            AND (k.relname = ANY($1::text[])
                 OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = k.oid AND NOT g.tgisinternal AND g.tgfoid = 'public.fn_audit()'::regprocedure))
            AND (format_type(a.atttypid, a.atttypmod) ~ '^(numeric|integer|bigint|smallint|real|double precision|money|jsonb?)'
                 OR format_type(a.atttypid, a.atttypmod) ~ '\\[\\]$')
          ORDER BY 1, 2`, [TABELAS_AUDITORIA_PENDENTE]);
      const sem: string[] = [];
      const erros: string[] = [];
      const existentes = new Set<string>();
      for (const { t, c: col } of r.rows as Array<{ t: string; c: string }>) {
        const k = `${t}.${col}`;
        existentes.add(k);
        const seg = NUMJSON_SEGURAS.includes(k);
        const din = NUMJSON_DINHEIRO.includes(k);
        if (seg === din) {
          sem.push(seg ? `${k} (nas duas listas)` : k);
          continue;
        }
        const f = await um<{ ok: boolean; s: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok, public._auditoria_campo_sensivel($1, $2) AS s`, [t, col]);
        const aparece = f.ok && !f.s;
        if (seg && !aparece) erros.push(`${k}: a fixture diz SEGURA, a função esconde`);
        if (din && aparece) erros.push(`${k}: a fixture diz DINHEIRO, a função mostra`);
      }
      const sobras = [...NUMJSON_SEGURAS, ...NUMJSON_DINHEIRO].filter((k) => !existentes.has(k));
      return { sem, erros, sobras, total: r.rows.length };
    }

    describe("C1: número e JSON só aparecem para quem não vê custo se a chave estiver na lista permitida", () => {
      it("produtos_acabados.insumos_total (R$) some na edição e na ficha do excluído; coluna numérica ou JSON desconhecida some; as da lista seguem", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const ed = await ins(c, { ts: ts(0), tab: "produtos_acabados", ent: "Produto Acabado", dados: { insumos_total: { de: 10, para: 12.5 }, nome_produto: { de: "a", para: "b" }, qtd_total: { de: 3, para: 4 } } });
          const ex = await ins(c, { ts: ts(1), acao: "excluir", tab: "produtos_acabados", ent: "Produto Acabado", dados: { insumos_total: { de: 12.5, para: null }, qtd_total: { de: 4, para: null } } });
          const rv = await listar(c, VER);
          expect(lin(rv, ed).dados).toEqual({ insumos_total: OC, nome_produto: { de: "a", para: "b" }, qtd_total: { de: 3, para: 4 } });
          expect(lin(rv, ex).dados).toEqual({ insumos_total: OC, qtd_total: { de: 4, para: null } });
          expect(JSON.stringify(rv)).not.toContain("12.5");
          for (const quem of ["super", ADM, VERC]) {
            const ra = await listar(c, quem, { ...F31, tenant_id: T });
            expect(lin(ra, ed).dados.insumos_total, String(quem)).toEqual({ de: 10, para: 12.5 });
            expect(lin(ra, ex).dados.insumos_total, String(quem)).toEqual({ de: 12.5, para: null });
          }
          // coluna numérica e coluna JSON que nenhuma lista conhece: somem; as classificadas (peso_kg, proporcoes) e as de texto/booleano seguem
          const u = await ins(c, { ts: ts(2), tab: "modelos", dados: {
            coluna_numerica_nova: { de: 1, para: 2 }, coluna_json_nova: { de: { a: 1 }, para: { a: 2 } }, coluna_lista_nova: { de: [1, 2], para: [3] },
            peso_kg: { de: 1.5, para: 2 }, proporcoes: { de: { P: 1 }, para: { P: 2 } }, nome: { de: "a", para: "b" }, coluna_texto_nova: { de: "a", para: "b" }, coluna_bool_nova: { de: true, para: false } } });
          const lu = lin(await listar(c, VER), u);
          expect(lu.dados).toEqual({ coluna_numerica_nova: OC, coluna_json_nova: OC, coluna_lista_nova: OC, peso_kg: { de: 1.5, para: 2 }, proporcoes: { de: { P: 1 }, para: { P: 2 } },
            nome: { de: "a", para: "b" }, coluna_texto_nova: { de: "a", para: "b" }, coluna_bool_nova: { de: true, para: false } });
          expect(lu.oculto).toBe(true);
        });
      });
      it("rótulos de seção/ação: só os finais conhecidos (consumo, perda, a enviar, contagens…) deixam o número passar; rótulo novo com número some", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const sec = await ins(c, { ts: ts(0), tab: "modelo_tecidos", ent: "Tecido do modelo", dados: {
            "Tecido 1 · consumo": { de: 1.5, para: 2 }, "Tecido 1 · perda (%)": { de: 5, para: 6 }, "Grade v1 PP": { de: 3, para: 4 }, "Botão — a separar": { de: null, para: 12 },
            "Crinol · Preto — enviada (m)": { de: 1, para: 2 }, "Tecido 1 · artigo": { de: "a", para: "b" }, "Tecido 1 · algo novo": { de: 1, para: 2 }, "Total geral": { de: 10, para: 20 }, "Preço fantasia": { de: 1, para: 2 } } });
          const cont = await ins(c, { ts: ts(1), tab: "cad", ent: "Faltas do corte", dados: { Variantes: { para: 3 }, "Cads com falta": { para: 2 }, Metros: { para: 14.5 }, "Contagem inventada": { para: 9 } } });
          const sku = await ins(c, { ts: ts(2), tab: "modelo_skus", ent: "SKU", dados: { "BRINCO ANNY (ACBR0339) #30fbd580": { de: { "x|UN": "ACBR0339MT" }, para: { "x|UN": "ACBR0339082" } }, "Produto sem sufixo de sku": { de: { a: 1 }, para: { a: 2 } } } });
          const r = await listar(c, VER);
          expect(lin(r, sec).dados).toEqual({
            "Tecido 1 · consumo": { de: 1.5, para: 2 }, "Tecido 1 · perda (%)": { de: 5, para: 6 }, "Grade v1 PP": { de: 3, para: 4 }, "Botão — a separar": { de: null, para: 12 },
            "Crinol · Preto — enviada (m)": { de: 1, para: 2 }, "Tecido 1 · artigo": { de: "a", para: "b" }, "Tecido 1 · algo novo": OC, "Total geral": OC, "Preço fantasia": OC });
          expect(lin(r, cont).dados).toEqual({ Variantes: { para: 3 }, "Cads com falta": { para: 2 }, Metros: { para: 14.5 }, "Contagem inventada": OC });
          expect(lin(r, sku).dados).toEqual({ "BRINCO ANNY (ACBR0339) #30fbd580": { de: { "x|UN": "ACBR0339MT" }, para: { "x|UN": "ACBR0339082" } }, "Produto sem sufixo de sku": OC });
          // quem vê custo recebe tudo
          expect(lin(await listar(c, ADM), sec).dados["Total geral"]).toEqual({ de: 10, para: 20 });
        });
      });
      it("anti-drift no catálogo: toda coluna numérica/JSON de tabela AUDITADA está classificada (segura ou dinheiro) e a função concorda; coluna nova SEM classificação reprova", async () => {
        await withTx(async (c) => {
          await prepara(c);
          await aplicarArquivo(c, AUDG_ARQUIVOS["630000"].mig); // as 27 tabelas novas da Task 3
          await zeraTravas(c);
          await aplicaMural(c, "991000"); // as 4 tabelas do Mural (adesivos, fotos de referencia, aparencia), o tamanho do adesivo (990000) e a lista que mostra posicao e tamanho a quem nao ve custo (991000): as colunas delas estao na fixture (4 seguras, 5 escondidas) e `sobras` as exige no catalogo
          const base = await classificaNumJson(c);
          expect(base.total).toBeGreaterThan(150);
          expect(base.sem, "coluna numérica/JSON de tabela auditada sem classificação: ponha em NUMJSON_SEGURAS ou NUMJSON_DINHEIRO (fixture) e na função").toEqual([]);
          expect(base.erros).toEqual([]);
          expect(base.sobras, "coluna das listas que já não existe no catálogo").toEqual([]);
          // o detector funciona: coluna NOVA numérica, JSON e LISTA (de texto também) em tabelas auditadas aparecem como não classificadas
          await c.query(`ALTER TABLE public.parcelas ADD COLUMN zz_valor_novo numeric`);
          await c.query(`ALTER TABLE public.modelos ADD COLUMN zz_json_novo jsonb`);
          await c.query(`ALTER TABLE public.modelos ADD COLUMN zz_fotos_novas text[]`);
          await c.query(`ALTER TABLE public.artigos ADD COLUMN zz_ids_novos uuid[]`);
          const novo = await classificaNumJson(c);
          expect(novo.sem.sort()).toEqual(["artigos.zz_ids_novos", "modelos.zz_fotos_novas", "modelos.zz_json_novo", "parcelas.zz_valor_novo"]);
          // e a função esconde todas para quem não vê custo (fail closed), mesmo sem palavra de dinheiro no nome
          for (const [t, col] of [["parcelas", "zz_valor_novo"], ["modelos", "zz_json_novo"], ["modelos", "zz_fotos_novas"], ["artigos", "zz_ids_novos"]]) {
            expect((await um<{ ok: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok`, [t, col])).ok, `${t}.${col}`).toBe(false);
          }
        });
      });
      it("_auditoria_numjson_ok: coluna = tabela.coluna da lista; rótulo = o final da lista; maiúscula/acento/espaço não enganam", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const N = async (t: string, k: string) => (await um<{ ok: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok`, [t, k])).ok;
          expect(await N("modelos", "peso_kg")).toBe(true);
          expect(await N("produtos_acabados", "insumos_total")).toBe(false);
          expect(await N("produtos_acabados", "qtd_total")).toBe(true);
          expect(await N("tabela_inventada", "peso_kg")).toBe(false); // a coluna é da OUTRA tabela
          expect(await N("modelos", "")).toBe(false);
          for (const f of ROTULOS_NUMERICOS_SEGUROS) {
            expect(await N("cad", `Algum item · ${f}`), f).toBe(true);
            expect(await N("cad", `Algum item — ${f.toUpperCase()}`), f).toBe(true);
          }
          expect(await N("cad", "Item · total geral")).toBe(false);
          expect(await N("cad", "Item · consumo extra")).toBe(false);
        });
      });
    });

    describe("I1: a chave do grupo do clique = salvar_id + pessoa + loja + faixa fixa de 30 min", () => {
      it("8 linhas (09:00, 10:00 S, 10:20, 10:40, 10:45 S, 10:46, 10:47, 10:48): páginas de 1, 2, 4 e 5 mostram as 8, sem repetir e sem sumir", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const S = ID(20);
          const todos: string[] = [];
          for (const [h, m, s] of [[9, 0, null], [10, 0, S], [10, 20, null], [10, 40, null], [10, 45, S], [10, 46, null], [10, 47, null], [10, 48, null]] as const) todos.push(await ins(c, { ts: at(h, m), salvar: s }));
          for (const tam of [1, 2, 4, 5]) {
            const vistos = await andar(c, ADM, tam);
            expect(new Set(vistos).size, `tam ${tam}: sem repetir`).toBe(vistos.length);
            expect([...vistos].sort(), `tam ${tam}`).toEqual([...todos].sort());
          }
          // a página cheia também traz as 8
          expect(ids(await listar(c, ADM, F31, null, 100)).sort()).toEqual([...todos].sort());
        });
      });
      it("duas pessoas (ou duas lojas) com o MESMO salvar_id são grupos separados; a mesma pessoa na mesma faixa de 30 min é um grupo só; na faixa seguinte, outro", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const S = ID(21);
          const a1 = await ins(c, { ts: at(10, 1), salvar: S, u: ADM });
          const a2 = await ins(c, { ts: at(10, 29), salvar: S, u: ADM });
          const b1 = await ins(c, { ts: at(10, 2), salvar: S, u: VER, nome: "Vera Leitora" });
          const l1 = await ins(c, { ts: at(10, 3), salvar: S, u: ADMB, nome: "Beto Admin B", t: TB });
          const a3 = await ins(c, { ts: at(10, 31), salvar: S, u: ADM }); // faixa seguinte (10:30 a 11:00)
          const r = await listar(c, "super", F31, null, 100);
          const grupo = (id: string) => r.grupos.find((g: any) => g.linhas.some((l: any) => l.id === id));
          expect(grupo(a1)).toBe(grupo(a2));
          expect(new Set([grupo(a1), grupo(b1), grupo(l1), grupo(a3)]).size).toBe(4);
          expect(grupo(a1).qtd).toBe(2);
          expect(grupo(a1).chave).toBe(`s:${S}|${ADM}|${T}|${Math.floor(Date.parse(at(10, 1)) / 1800000)}`);
          expect(grupo(a3).chave).toBe(`s:${S}|${ADM}|${T}|${Math.floor(Date.parse(at(10, 31)) / 1800000)}`);
        });
      });
    });

    describe("I2: o cursor leva o topo da 1ª página; linha nova no meio do caminho não faz o grupo sumir", () => {
      it("L0..L5 (1 por minuto), só L2 com salvar_id: páginas de 2; entre as páginas entra uma linha do clique de L2 (10:20) — L2 continua aparecendo, 1 vez", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const S = ID(22);
          const L: string[] = [];
          for (let i = 0; i < 6; i++) L.push(await ins(c, { ts: at(10, i), salvar: i === 2 ? S : null }));
          const p1 = await listar(c, ADM, F31, null, 2);
          expect(ids(p1)).toEqual([L[5], L[4]]);
          expect(p1.proximo_cursor.t).toBe("2031-03-01T10:05:00.000000Z");
          const nova = await ins(c, { ts: at(10, 20), salvar: S }); // chegou DEPOIS da 1ª página (o relógio real só anda para a frente)
          const resto: string[] = [];
          let cur: unknown = p1.proximo_cursor;
          for (let g = 0; g < 10 && cur !== null; g++) {
            const p = await listar(c, ADM, F31, cur, 2);
            resto.push(...ids(p));
            cur = p.proximo_cursor;
          }
          expect(resto).toEqual([L[3], L[2], L[1], L[0]]);
          expect(resto).not.toContain(nova);
          // sem o cursor (uma consulta nova) a linha nova entra no grupo de L2
          expect(ids(await listar(c, ADM, F31, null, 100))).toContain(nova);
        });
      });
    });

    describe("I3: o verbo do grupo é calculado UMA vez por grupo (não por linha)", () => {
      it("grupo de 5.000 e de 10.000 linhas: a conta é a real, a lista corta em 500 e o tempo cresce quase em linha reta (a curva, não um tempo exato)", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const insere = async (ano: number, n: number) =>
            c.query(
              `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, created_at, origem)
               SELECT $1, $2, 'Ana Admin', 'excluir', 'Modelo', 'modelos', gen_random_uuid(), $3::timestamptz, 'pessoa' FROM generate_series(1, $4::int)`, [T, ADM, at(10, 0, ano), n]);
          const mede = async (ano: number, n: number): Promise<number> => {
            await insere(ano, n);
            const f = { de: `${ano}-01-01T00:00:00Z`, ate: `${ano + 1}-01-01T00:00:00Z` };
            let melhor = Infinity;
            for (let i = 0; i < 2; i++) {
              const t0 = performance.now();
              const r = await listar(c, ADM, f, null, 5);
              melhor = Math.min(melhor, performance.now() - t0);
              expect(r.grupos.length).toBe(1);
              expect(r.grupos[0].qtd).toBe(n);
              expect(r.grupos[0].linhas.length).toBe(500);
              expect(r.grupos[0].verbo).toBe("excluiu");
            }
            return melhor;
          };
          const t5 = await mede(2032, 5000);
          const t10 = await mede(2033, 10000);
          // quadrático daria ~4; linear ~2. Margem larga para a oscilação da máquina.
          expect(t10 / Math.max(t5, 20), `5.000 linhas: ${t5.toFixed(0)} ms; 10.000 linhas: ${t10.toFixed(0)} ms`).toBeLessThan(3);
          expect(t10, "10.000 linhas numa página").toBeLessThan(20000);
        });
      }, 900000);
    });

    describe("I4: sistema_ocultas — avisa que há linhas automáticas escondidas com o mesmo filtro", () => {
      it("só linhas do sistema no período: grupos vazios e sistema_ocultas=true; com mostrar_sistema ou user_id=sistema = false; sem nenhuma do sistema = false; vale para todos os perfis", async () => {
        await withTx(async (c) => {
          await cenario(c);
          await ins(c, { ts: ts(0), u: null, nome: null, origem: "sistema", motivo: "manutenção" });
          for (const quem of ["super", ADM, VER] as const) {
            const r = await listar(c, quem, { ...F31, tenant_id: T });
            expect(r.grupos, String(quem)).toEqual([]);
            expect(r.sistema_ocultas, String(quem)).toBe(true);
            expect((await listar(c, quem, { ...F31, tenant_id: T, mostrar_sistema: true })).sistema_ocultas, String(quem)).toBe(false);
            expect((await listar(c, quem, { ...F31, tenant_id: T, user_id: "sistema" })).sistema_ocultas, String(quem)).toBe(false);
            expect((await listar(c, quem, { ...F32, tenant_id: T })).sistema_ocultas, `${quem} outro período`).toBe(false);
          }
          // com uma linha de pessoa junto: a lista traz a da pessoa e avisa das escondidas
          const p = await ins(c, { ts: ts(1) });
          const r2 = await listar(c, ADM);
          expect(ids(r2)).toEqual([p]);
          expect(r2.sistema_ocultas).toBe(true);
          // o mesmo filtro: a automática de OUTRO produto/pessoa não conta quando o filtro a exclui
          const so = await listar(c, ADM, { ...F31, user_id: ADM });
          expect(so.sistema_ocultas).toBe(false);
          // o admin de OUTRA loja nunca descobre as automáticas da loja T (nem pedindo tenant_id: o filtro de loja é ignorado para quem não é super)
          for (const f of [F31, { ...F31, tenant_id: T }]) {
            const x = await listar(c, ADMB, f);
            expect(x.grupos).toEqual([]);
            expect(x.sistema_ocultas).toBe(false);
          }
        });
      });
    });

    describe("I5: busca_truncada — a busca por produto olha no máximo 200 produtos", () => {
      it("201 produtos com o mesmo termo = busca_truncada true; 200 = false; sem busca = false", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const cria = async (prefixo: string, n: number) => {
            const m = await c.query(`INSERT INTO public.modelos (tenant_id, nome) SELECT $1, $2::text || ' ' || g FROM generate_series(1, $3::int) g RETURNING id`, [T, prefixo, n]);
            const idsM = m.rows.map((x: any) => x.id as string);
            await c.query(
              `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, created_at, origem, modelo_id)
               SELECT $1, $2, 'Ana Admin', 'editar', 'Modelo', 'modelos', x.id, '2031-03-01T10:00:00Z'::timestamptz + make_interval(secs => x.o), 'pessoa', x.id
                 FROM unnest($3::uuid[]) WITH ORDINALITY AS x(id, o)`, [T, ADM, idsM]);
          };
          await cria("ZQXE", 201);
          await cria("ZQXD", 200);
          const e = await listar(c, ADM, { ...F31, busca: "ZQXE" }, null, 500);
          expect(e.busca_truncada).toBe(true);
          expect(e.grupos.length).toBe(200);
          const d = await listar(c, ADM, { ...F31, busca: "ZQXD" }, null, 500);
          expect(d.busca_truncada).toBe(false);
          expect(d.grupos.length).toBe(200);
          expect((await listar(c, ADM, F31, null, 5)).busca_truncada).toBe(false);
          expect((await listar(c, VER, { ...F31, busca: "ZQXE" }, null, 500)).busca_truncada).toBe(true);
        });
      }, 300000);
    });

    describe("I6: alterou_baixa e refez_baixa (700000) entram no filtro, na prioridade do grupo e na fixture", () => {
      it("filtro por verbo aceita os 2; o grupo escolhe o verbo específico; a fixture tem os 35 verbos (34 + exportou)", async () => {
        await withTx(async (c) => {
          await cenario(c);
          expect(VERBOS.length).toBe(35);
          expect(VERBOS).toEqual(expect.arrayContaining(["alterou_baixa", "refez_baixa"]));
          const a = await ins(c, { ts: ts(0), verbo: "editou", salvar: ID(30) });
          const b = await ins(c, { ts: ts(1), verbo: "alterou_baixa", tab: "cad", ent: "CAD", salvar: ID(30) });
          const d = await ins(c, { ts: ts(5), verbo: "salvou", tab: "modelo_tecidos", salvar: ID(31) });
          const e = await ins(c, { ts: ts(6), verbo: "refez_baixa", tab: "cad", ent: "CAD", salvar: ID(31) });
          expect(ids(await listar(c, ADM, { ...F31, verbos: ["alterou_baixa"] }))).toEqual([b]);
          expect(ids(await listar(c, ADM, { ...F31, verbos: ["refez_baixa"] }))).toEqual([e]);
          const r = await listar(c, ADM);
          expect(r.grupos.find((g: any) => g.linhas.some((l: any) => l.id === a))).toMatchObject({ verbo: "alterou_baixa", qtd: 2 });
          expect(r.grupos.find((g: any) => g.linhas.some((l: any) => l.id === d))).toMatchObject({ verbo: "refez_baixa", qtd: 2 });
          await como(c, ADM);
          expect((await um<{ v: string }>(c, `SELECT public._auditoria_verbo_grupo(ARRAY['editou','refez_baixa']) AS v`)).v).toBe("refez_baixa");
          // todo verbo da fixture é aceito no filtro; o que não é do vocabulário é recusado
          for (const v of VERBOS) await listar(c, ADM, { ...F31, verbos: [v] });
          const x = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, verbos: ["nao_existe"] })]);
          expect(x.code).toBe("P0001");
        });
      });
    });

    describe("I7: descrição sem algarismo passa inteira; oculto só quando um valor de dados foi escondido; descricao_resumida avisa a frase", () => {
      it("8 edições de descrição de produtos com REF ≠ nome não acendem oculto; frase com algarismo é remontada e avisa por descricao_resumida; dados com valor acende oculto", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const p = await produto(c);
          const sem: string[] = [];
          for (let i = 0; i < 8; i++) sem.push(await ins(c, { ts: ts(i), reg: p.m, rotulo: p.ref, desc: `Editou Modelo "Vestido Longo Floral"`, dados: { nome: { de: "a", para: "b" } } }));
          const com = await ins(c, { ts: ts(10), reg: p.m, rotulo: p.ref, desc: `Editou Modelo "Vestido 2026"`, dados: { nome: { de: "a", para: "b" } } });
          const din = await ins(c, { ts: ts(11), tab: "parcelas", ent: "Parcela", desc: 'Editou Parcela "Parcela de entrada"', dados: { valor: { de: 1, para: 2 } } });
          const r = await listar(c, VER);
          for (const id of sem) {
            const l = lin(r, id);
            expect(l.descricao).toBe('Editou Modelo "Vestido Longo Floral"');
            expect(l.oculto).toBe(false);
            expect(l.descricao_resumida).toBe(false);
          }
          expect(lin(r, com).descricao).toBe(`Editou Modelo "${p.ref}"`);
          expect(lin(r, com).descricao_resumida).toBe(true);
          expect(lin(r, com).oculto).toBe(false); // nenhum valor de dados foi escondido
          expect(lin(r, din).descricao).toBe('Editou Parcela "Parcela de entrada"');
          expect(lin(r, din).oculto).toBe(true);
          expect(lin(r, din).descricao_resumida).toBe(false);
          // quem vê custo: nada resumido
          const ra = await listar(c, ADM);
          for (const id of [...sem, com, din]) {
            expect(lin(ra, id).oculto).toBe(false);
            expect(lin(ra, id).descricao_resumida).toBe(false);
          }
        });
      });
      it("_auditoria_descricao_segura: sem algarismo o texto gravado passa inteiro; com algarismo é remontado como antes", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const D = async (a: string | null, e: string | null, r: string | null, d: string | null) => (await um<{ v: string }>(c, `SELECT public._auditoria_descricao_segura($1, $2, $3, $4) AS v`, [a, e, r, d])).v;
          expect(await D("editar", "Modelo", "OPVL1497", 'Editou Modelo "Vestido Longo Floral"')).toBe('Editou Modelo "Vestido Longo Floral"');
          expect(await D("acao_livre", "Preço", "Vestido Z", "Mudou a regra de preço do produto")).toBe("Mudou a regra de preço do produto");
          expect(await D("editar", "Modelo", "OPVL1497", 'Editou Modelo "Vestido 2026"')).toBe('Editou Modelo "OPVL1497"');
          expect(await D("aprovar_mo", "Preço", "Vestido Z", "Mudou o preco para 55")).toBe('Preço "Vestido Z"');
        });
      });
    });

    describe("I8: a permissão só vale na loja ATUAL do cadastro", () => {
      it("permissão dada na loja T, cadastro movido para a loja B sem permissão nova: listar e pessoas = 42501; volta para T = volta a ver; admin e super seguem como estão", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const rT = await ins(c, { ts: ts(0) });
          const rB = await ins(c, { ts: ts(1), t: TB, u: ADMB, nome: "Beto Admin B", reg: ID(1) });
          expect(ids(await listar(c, VER))).toEqual([rT]);
          await semUsuario(c); // o gatilho de users proíbe quem está logado de mudar o PRÓPRIO tenant: aqui é o cadastro sendo movido por fora
          await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [TB, VER]);
          const nega = async (uid: string, quem: string) => {
            await como(c, uid);
            for (const sql of [`SELECT public.auditoria_listar($1::jsonb, NULL, 10)`, `SELECT public.auditoria_pessoas(NULL)`]) {
              const x = await erroDe(c, sql, sql.includes("listar") ? [JSON.stringify(F31)] : []);
              expect(x.code, `${quem} ${sql}`).toBe("42501");
              expect(x.message).toContain("sem_permissao_ver: auditoria");
            }
          };
          await nega(VER, "leitor movido de loja");
          // o admin da loja B e o super admin não dependem da permissão por loja
          expect(ids(await listar(c, ADMB))).toEqual([rB]);
          expect(ids(await listar(c, "super", { ...F31, tenant_id: TB }))).toEqual([rB]);
          // a permissão dada de novo, agora na loja B, vale lá (e só lá)
          await comoUsuario(c, SUPER);
          await c.query(`UPDATE public.user_permissions SET tenant_id = $1 WHERE user_id = $2 AND pagina = 'auditoria'`, [TB, VER]);
          const conf = await um<{ t: string }>(c, `SELECT tenant_id AS t FROM public.user_permissions WHERE user_id = $1 AND pagina = 'auditoria'`, [VER]);
          expect(conf.t).toBe(TB);
          expect(ids(await listar(c, VER))).toEqual([rB]);
          // volta o cadastro para T com a permissão guardada da loja B: nega de novo
          await semUsuario(c);
          await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, VER]);
          await nega(VER, "leitor devolvido à loja T com a permissão da loja B");
        });
      });
    });

    describe("M1: filtro desconhecido é recusado; areas e verbos vazios = todos", () => {
      it("chave desconhecida = P0001 auditoria_filtro_invalido: <chave>; areas: [] e verbos: [] não filtram; as 8 chaves conhecidas passam", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0) });
          await como(c, ADM);
          for (const chave of ["x", "entidade", "tabela", "modelo_id", "Busca", "limite"]) {
            const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, [chave]: "valor" })]);
            expect(e.code, chave).toBe("P0001");
            expect(e.message, chave).toContain(`auditoria_filtro_invalido: ${chave}`);
          }
          expect(ids(await listar(c, ADM, { ...F31, areas: [], verbos: [] }))).toEqual([a]);
          expect(ids(await listar(c, ADM, { ...F31, user_id: ADM, verbos: ["editou"], areas: ["planejamento"], mostrar_sistema: false, tenant_id: T }))).toEqual([a]); // as 8 chaves conhecidas
          const eo = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ [`${"y".repeat(200)}`]: 1 })]);
          expect(eo.code).toBe("P0001");
          expect(eo.message.length).toBeLessThan(120); // a chave é cortada na mensagem
        });
      });
    });

    describe("M3: valores em dinheiro dentro de TEXTO no dados também somem", () => {
      it("_auditoria_sem_valor: palavras entre a de dinheiro e o número ('custo unitário 12,50', 'valor total 1200', 'preço final: 99')", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const casos: Array<[string, string]> = [
            ["custo unitário 12,50", "[valor oculto]"], ["valor total 1200", "[valor oculto]"], ["preço final: 99", "[valor oculto]"], ["Preço de venda = 59,90", "[valor oculto]"],
            ["fechado com custo unitário 12,50 por peça", "fechado com [valor oculto] por peça"], ["Crinol 1,40m", "Crinol 1,40m"], ["Tecido de valor agregado", "Tecido de valor agregado"], ["custo fechado", "custo fechado"],
          ];
          for (const [e, s] of casos) expect((await um<{ v: string }>(c, `SELECT public._auditoria_sem_valor($1) AS v`, [e])).v, e).toBe(s);
        });
      });
      it("observacoes_entrega: \"fechado a R$ 12,50 o metro\" sai com o valor escondido e oculto=true; texto sem dinheiro passa; quem vê custo recebe cru", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "ocs_tecido", ent: "OC de Tecido", dados: { observacoes_entrega: { de: "sem nota", para: "fechado a R$ 12,50 o metro" }, status: { de: "a", para: "b" } } });
          const b = await ins(c, { ts: ts(1), tab: "modelos", dados: { observacoes: { de: null, para: "custo unitário 12,50 para o lote" }, nome: { de: "x", para: "y" } } });
          const r = await listar(c, VER);
          expect(lin(r, a).dados).toEqual({ observacoes_entrega: { de: "sem nota", para: "fechado a [valor oculto] o metro" }, status: { de: "a", para: "b" } });
          expect(lin(r, a).oculto).toBe(true);
          expect(lin(r, b).dados).toEqual({ observacoes: { de: null, para: "[valor oculto] para o lote" }, nome: { de: "x", para: "y" } });
          expect(JSON.stringify(r)).not.toContain("12,50");
          const ra = await listar(c, ADM);
          expect(lin(ra, a).dados.observacoes_entrega.para).toBe("fechado a R$ 12,50 o metro");
          expect(lin(ra, a).oculto).toBe(false);
        });
      });
    });

    describe("M4: valor aninhado com nome genérico", () => {
      it("{campo:'preco_venda', de:10, para:12} dentro de uma chave desconhecida some (a lista de chaves permitidas fecha o furo)", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), dados: { "Alteração de campo": { campo: "preco_venda", de: 10, para: 12 }, lista_nova: [{ campo: "preco_venda", valor: 3 }] } });
          const l = lin(await listar(c, VER), a);
          expect(l.dados).toEqual({ "Alteração de campo": OC, lista_nova: OC });
          expect(JSON.stringify(l)).not.toContain("preco_venda");
        });
      });
    });

    describe("M5: a permissão 'Planejamento: custos' (sem acesso → ver) NÃO é valor de custo", () => {
      it("user_permissions, papeis e papel_permissoes: o de→para de permissão passa sem máscara e sem oculto", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const d = { "criacao_planejamento:custos": { de: "sem acesso", para: "ver" }, dashboard_custos: { de: "ver", para: "sem acesso" }, producao_terceirizados_precos: { de: "sem acesso", para: "editar" } };
          const feitos: string[] = [];
          for (const [i, tab] of (["user_permissions", "papeis", "papel_permissoes"] as const).entries()) feitos.push(await ins(c, { ts: ts(i), tab, ent: "Permissões", dados: d }));
          const r = await listar(c, VER);
          for (const id of feitos) {
            expect(lin(r, id).dados, id).toEqual(d);
            expect(lin(r, id).oculto, id).toBe(false);
          }
        });
      });
    });

    describe("M6: cursor no limite do calendário", () => {
      it("q ou t no fim do calendário = P0001 auditoria_cursor_invalido (não um 22008 cru)", async () => {
        await withTx(async (c) => {
          await cenario(c);
          await ins(c, { ts: ts(0) });
          await como(c, ADM);
          for (const cur of [{ q: "294276-12-31T23:59:59.999999Z", c: "x" }, { q: "infinity", c: "x" }, { q: "-infinity", c: "x" }, { q: "0001-01-01T00:00:00Z", c: "x" }, { q: ts(0), c: "x", t: "294276-12-31T00:00:00Z" }, { q: ts(0), c: "x", t: "lixo" }]) {
            const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, $2::jsonb, 5)`, [JSON.stringify(F31), JSON.stringify(cur)]);
            expect(e.code, JSON.stringify(cur)).toBe("P0001");
            expect(e.message, JSON.stringify(cur)).toContain("auditoria_cursor_invalido");
          }
        });
      });
    });
  });

  // ───────────────────────── rodada 2 (coordenador) + ajustes da revisão da rodada 1 ─────────────────────────
  describe("rodada 2: I8 pelo PAPEL; dinheiro em texto com '/unidade'", () => {
    const PAP = UID(60); // sem exceção própria; a permissão dele vem só do PAPEL
    const lin = (r: any, id: string) => linhas(r).find((l: any) => l.id === id);
    const OC = { de: null, para: null, oculto: true };

    describe("I8 (metade do papel): a permissão que vem do papel só vale na loja do papel", () => {
      it("pessoa movida para a loja B com papel da loja T = 42501; com papel da loja B = vê só a loja B; papel e permissão de papel SEMPRE têm loja (tenant_id NOT NULL)", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const rT = await ins(c, { ts: ts(0) });
          const rB = await ins(c, { ts: ts(1), t: TB, u: ADMB, nome: "Beto Admin B", reg: ID(1) });
          // não existe "papel sem loja": as duas colunas são NOT NULL (a frase "se o papel tiver loja" vale sempre)
          const nn = await c.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('papeis', 'papel_permissoes') AND column_name = 'tenant_id' AND is_nullable = 'NO'`);
          expect(nn.rows.map((r: any) => r.table_name).sort()).toEqual(["papeis", "papel_permissoes"]);
          await semUsuario(c);
          const papT = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, 'Papel T AUDG') RETURNING id`, [T])).id;
          const papB = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, 'Papel B AUDG') RETURNING id`, [TB])).id;
          // com a proteção da 600000 viva, o papel NUNCA carrega 'auditoria': a gravação é ignorada em silêncio
          await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [papT, T]);
          expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.papel_permissoes WHERE papel_id = $1`, [papT])).n).toBe("0");
          // defesa em profundidade: uma linha que já estivesse lá (de antes da proteção) — desligo o gatilho SÓ nesta transação para criá-la
          await c.query(`ALTER TABLE public.papel_permissoes DISABLE TRIGGER trg_integracao_perm_papel`);
          await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false), ($3, $4, 'auditoria', true, false)`, [papT, T, papB, TB]);
          await criaUsuario(c, PAP, T, "Paula Papel");
          await c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [papT, PAP]);
          // na loja do papel a permissão do papel vale
          expect(ids(await listar(c, PAP))).toEqual([rT]);
          const nega = async (quem: string) => {
            await como(c, PAP);
            for (const sql of [`SELECT public.auditoria_listar($1::jsonb, NULL, 10)`, `SELECT public.auditoria_pessoas(NULL)`]) {
              const x = await erroDe(c, sql, sql.includes("listar") ? [JSON.stringify(F31)] : []);
              expect(x.code, `${quem} ${sql}`).toBe("42501");
              expect(x.message).toContain("sem_permissao_ver: auditoria");
            }
          };
          // a pessoa é movida para a loja B e o papel (da loja T) fica: a permissão do papel NÃO vale na loja nova
          await semUsuario(c);
          await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [TB, PAP]);
          await nega("movida para B com o papel da loja T");
          // com o papel da loja B (e a permissão dele na loja B) passa a ver a loja B, e só ela
          await semUsuario(c);
          await c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [papB, PAP]);
          expect(ids(await listar(c, PAP))).toEqual([rB]);
          expect(ids(await listar(c, PAP, { ...F31, tenant_id: T }))).toEqual([rB]); // o filtro de loja é ignorado
          // de volta à loja T com o papel da loja B: nega de novo
          await semUsuario(c);
          await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, PAP]);
          await nega("na loja T com o papel da loja B");
          // exceção NEGATIVA da pessoa na loja atual vence o papel
          await semUsuario(c);
          await c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [papT, PAP]);
          expect(ids(await listar(c, PAP))).toEqual([rT]);
          await comoUsuario(c, SUPER);
          await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', false, false)`, [PAP, T]);
          await nega("exceção negativa na loja T");
        });
      });
      it("o teste PEGA o furo: com a trava por loja trocada pela permissão pura (SELECT _auditoria_pode()), a pessoa movida para a loja B com o papel da loja T passa a VER a loja B", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const rB = await ins(c, { ts: ts(1), t: TB, u: ADMB, nome: "Beto Admin B", reg: ID(1) });
          await semUsuario(c);
          const papT = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, 'Papel T AUDG') RETURNING id`, [T])).id;
          await c.query(`ALTER TABLE public.papel_permissoes DISABLE TRIGGER trg_integracao_perm_papel`);
          await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [papT, T]);
          await criaUsuario(c, PAP, T, "Paula Papel");
          await c.query(`UPDATE public.users SET papel_id = $1, tenant_id = $2 WHERE id = $3`, [papT, TB, PAP]);
          // com a função de verdade: recusado
          await como(c, PAP);
          expect((await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 10)`, [JSON.stringify(F31)])).code).toBe("42501");
          // sem a trava por loja (a função só repassa a permissão pura): o papel da loja T vale na loja B e a linha da loja B aparece = é o furo que a trava fecha
          await semUsuario(c);
          await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_pode_loja() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT public._auditoria_pode() $$`);
          expect(ids(await listar(c, PAP))).toEqual([rB]);
        });
      });
    });

    describe("itens das 3 OCs: quantidade pedida e quantidade recebida passam para quem não vê custo; preço continua escondido", () => {
      it("_auditoria_numjson_ok: coluna dos 3 itens e rótulo da 640000 ('<Material - Cor> · Quantidade pedida'); só o preço fica fora (rendimento e rolos planejados não são dinheiro)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const N = async (t: string, k: string) => (await um<{ ok: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok`, [t, k])).ok;
          for (const t of ["ocs_tecido_itens", "ocs_aviamento_itens", "ocs_etiqueta_itens"]) {
            expect(await N(t, "quantidade_pedida"), `${t}.quantidade_pedida`).toBe(true);
            expect(await N(t, "quantidade_recebida"), `${t}.quantidade_recebida`).toBe(true);
            expect(await N(t, "preco"), `${t}.preco`).toBe(false);
          }
          expect(await N("ocs_tecido_itens", "rendimento")).toBe(true);
          expect(await N("ocs_tecido_itens", "rolos_planejados")).toBe(true);
          for (const t of ["ocs_tecido", "ocs_aviamento", "ocs_etiqueta"]) {
            expect(await N(t, "Cetim Rosa - Rosa · Quantidade pedida"), t).toBe(true);
            expect(await N(t, "Cetim Rosa - Rosa · Quantidade recebida #2"), t).toBe(false); // o ` #n` de rótulo repetido muda o final: some (fail closed)
            expect(await N(t, "Botão 12 mm - Preto · Quantidade recebida"), t).toBe(true);
            expect(await N(t, "Cetim Rosa - Rosa · Preço"), t).toBe(false);
            expect(await N(t, "Cetim Rosa - Rosa · Rendimento"), t).toBe(true);
            expect(await N(t, "Cetim Rosa - Rosa · Rolos planejados"), t).toBe(true);
          }
        });
      });
      it("na lista: a linha de seção da 640000 e a linha de gatilho dos itens mostram a quantidade e escondem o preço; quem vê custo recebe tudo", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const sec = await ins(c, {
            ts: ts(0), tab: "ocs_tecido", ent: "Itens da OC de Tecido", acao: "editar",
            dados: {
              "Cetim Rosa - Rosa · Quantidade pedida": { de: 10, para: 12 }, "Cetim Rosa - Rosa · Quantidade recebida": { de: 0, para: 5 },
              "Cetim Rosa - Rosa · Preço": { de: 8.5, para: 9 }, "Cetim Rosa - Rosa · Cancelado": { de: false, para: true }, "Cetim Rosa - Rosa · Status": { de: null, para: "acrescentado" },
            },
          });
          const gat = await ins(c, {
            ts: ts(1), tab: "ocs_aviamento_itens", ent: "Item da OC de Aviamento", acao: "editar",
            dados: { quantidade_pedida: { de: 100, para: 120 }, quantidade_recebida: { de: 0, para: 100 }, preco: { de: 1.25, para: 1.4 } },
          });
          const r = await listar(c, VER);
          expect(lin(r, sec).dados).toEqual({
            "Cetim Rosa - Rosa · Quantidade pedida": { de: 10, para: 12 }, "Cetim Rosa - Rosa · Quantidade recebida": { de: 0, para: 5 },
            "Cetim Rosa - Rosa · Preço": OC, "Cetim Rosa - Rosa · Cancelado": { de: false, para: true }, "Cetim Rosa - Rosa · Status": { de: null, para: "acrescentado" },
          });
          expect(lin(r, gat).dados).toEqual({ quantidade_pedida: { de: 100, para: 120 }, quantidade_recebida: { de: 0, para: 100 }, preco: OC });
          expect(lin(r, sec).oculto).toBe(true);
          expect(JSON.stringify(r)).not.toContain("8.5");
          expect(JSON.stringify(r)).not.toContain("1.25");
          const ra = await listar(c, ADM);
          expect(lin(ra, sec).dados["Cetim Rosa - Rosa · Preço"]).toEqual({ de: 8.5, para: 9 });
          expect(lin(ra, gat).dados.preco).toEqual({ de: 1.25, para: 1.4 });
        });
      });
    });

    describe("dinheiro em texto com '/unidade' e número com separador: some INTEIRO; só o que tem forma de data é poupado", () => {
      const oculto = "[valor oculto]";
      const casos: Array<[string, string]> = [
        // o vazamento confirmado pelo coordenador
        ["preço 12/m", oculto], ["custo 12/kg", oculto], ["preço 12,50/m", oculto], ["custo 1.250,00/kg", oculto],
        // número limpo, com e sem unidade, negativo, milhar e expoente de unidade
        ["preço 12,50", oculto], ["preço 12,5/m²", oculto], ["preço 12.5/m²", oculto], ["desconto -12,50", oculto], ["preço -1.250,00/kg", oculto],
        ["valor 1.250.000,00", oculto], ["valor 1250", oculto], ["custo 1.250/kg", oculto], ["markup 2,5x", `${oculto}x`], ["desconto 10%", `${oculto}%`],
        // fração que NÃO tem forma de data: na dúvida esconde
        ["custo: 10/100", oculto], ["preço 50/10", oculto], ["preço 45/99", oculto], ["preço 12/05/20266", oculto], ["preço 12/05/2026,50", oculto],
        // palavras no meio, dois-pontos, parêntese
        ["custo unitário 12,50/m", oculto], ["preço final: 99/un", oculto], ["preço (12,50)", `${oculto})`], ["Preço de venda = 1.299,90/peça", oculto],
        // vários valores na mesma frase (a vírgula colada ao valor vai junto com ele)
        ["fechou preço 12,50/m, frete 3", `fechou ${oculto} ${oculto}`], ["custo 12/kg e frete 5/m", `${oculto} e ${oculto}`],
        ["fechado com preço 12,50/m para o lote", `fechado com ${oculto} para o lote`],
        // símbolo de moeda: o valor vai inteiro; a unidade que sobra não é valor
        ["R$ 12,50/m", `${oculto}/m`], ["R$1.250,00", oculto], ["12,50 reais/m", `${oculto}/m`],
        // DATA (d/m, dd/mm, dd/mm/aa, dd/mm/aaaa) depois da palavra de dinheiro: poupada
        ["valor de 12/05/2026", "valor de 12/05/2026"], ["preço de 12/05 a 13/05", "preço de 12/05 a 13/05"], ["custo fechado em 15/12/2026", "custo fechado em 15/12/2026"],
        ["preço 15/12/26", "preço 15/12/26"], ["valor total 1/2", "valor total 1/2"], ["custo 31/12", "custo 31/12"], ["desconto 05/06/2026 e 07/08/2026", "desconto 05/06/2026 e 07/08/2026"],
        // nome com número e sem palavra de dinheiro: intocado
        ["Crinol 1,40m", "Crinol 1,40m"], ["00001654/18.08", "00001654/18.08"], ["Tecido 12/m largura", "Tecido 12/m largura"],
        // MEDIDA (número + cm ou mm) depois da palavra de dinheiro não é dinheiro: fica inteira (e o regex não volta atrás para esconder só o "1" de "12 cm")
        ["margem 1 cm", "margem 1 cm"], ["margem de costura 1,5cm", "margem de costura 1,5cm"], ["valor 12 mm", "valor 12 mm"], ["margem de costura: 1 cm", "margem de costura: 1 cm"],
        ["margem -1,5cm", "margem -1,5cm"], ["margem de costura 0.5 mm", "margem de costura 0.5 mm"], ["valor 12 cm", "valor 12 cm"], ["preço 12cm", "preço 12cm"], ["MARGEM DE COSTURA 1,5 CM", "MARGEM DE COSTURA 1,5 CM"],
        ["margem de costura 1,5cm e barra 2 cm", "margem de costura 1,5cm e barra 2 cm"],
        // o que continua escondido: percentual, valor solto, preço por metro, "m" sozinho (não é cm nem mm), unidade colada que não é cm/mm, símbolo de moeda
        ["margem 40", oculto], ["margem 40%", `${oculto}%`], ["preço 12/m", oculto], ["custo 12 m", `${oculto} m`], ["custo R$ 12", `custo ${oculto}`], ["custo 12 cmx", `${oculto} cmx`], ["margem de costura 12 mt", `${oculto} mt`],
        ["valor 12 m e 3 cm", `${oculto} m e 3 cm`],
        // frase com os dois grupos: só o dinheiro sai
        ["margem de costura 1,5cm, preço 12/m", `margem de costura 1,5cm, ${oculto}`], ["valor 12 mm e custo 12 m", `valor 12 mm e ${oculto} m`], ["preço 12,50 e margem 1 cm", `${oculto} e margem 1 cm`],
      ];
      it("_auditoria_sem_valor: os casos (valor inteiro some com ou sem /unidade; data fica; na dúvida esconde)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const erros: string[] = [];
          for (const [e, s] of casos) {
            const r = (await um<{ v: string }>(c, `SELECT public._auditoria_sem_valor($1) AS v`, [e])).v;
            if (r !== s) erros.push(`${JSON.stringify(e)} → ${JSON.stringify(r)} (esperado ${JSON.stringify(s)})`);
          }
          expect(erros).toEqual([]);
        });
      });
      it("medida em texto livre do dados: 'margem de costura 1,5cm' fica à vista para quem não vê custo; 'margem 40' e 'preço 12/m' somem", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "modelos", ent: "Modelo", dados: { observacoes: { de: "margem de costura 1 cm", para: "margem de costura 1,5cm e valor 12 mm" }, nome: { de: "margem 40", para: "preço 12/m" } } });
          const d = lin(await listar(c, VER), a).dados;
          expect(d.observacoes).toEqual({ de: "margem de costura 1 cm", para: "margem de costura 1,5cm e valor 12 mm" });
          expect(d.nome).toEqual({ de: oculto, para: oculto });
          // quem vê custo recebe cru
          expect(lin(await listar(c, ADM), a).dados.nome).toEqual({ de: "margem 40", para: "preço 12/m" });
        });
      });
      // ── N2 (rodada 3): "de X para Y" e "custo - X": o SEGUNDO valor ligado à mesma palavra de dinheiro some junto; traço/dois-pontos/= entre a palavra e o número também
      const casosN2: Array<[string, string]> = [
        // some INTEIRO: dois valores ligados por para, a, por, e, /, ->, => ou →
        ["preço de 10,00 para 12,50", oculto], ["preço de 10,00 a 12,50", oculto], ["custo 10,00 por 12,50", oculto], ["custo 10,00 e 12,50", oculto],
        ["custo 12,50 / 13,50", oculto], ["preço 10,00 -> 12,50", oculto], ["preço 10,00 => 12,50", oculto], ["preço 10 → 12", oculto],
        ["preço de 10,00 para 12,50 e 13,00", oculto], ["reajuste de preço 10 para 12,5/m", `reajuste de ${oculto}`], ["custo: 10/kg para 12/kg", oculto],
        // traço, dois-pontos ou = entre a palavra e o número (hífen, travessão curto e longo; com e sem espaço)
        ["custo - 12,50", oculto], ["custo: - 12,50", oculto], ["custo – 12,50", oculto], ["custo — 12,50", oculto], ["valor - 1.250,00/kg", oculto], ["preço = - 12,50", oculto], ["custo-12,50", oculto],
        ["preço - 10,00 para 12,50", oculto],
        // o que vem DEPOIS do valor continua com o texto
        ["preço de 10,00 para 12,50 a partir de 12/05", `${oculto} a partir de 12/05`], ["preço 10,00 para o lote", `${oculto} para o lote`], ["custo 12,50 e frete 3", `${oculto} e ${oculto}`],
        ["fechado com preço 12,50 para o lote", `fechado com ${oculto} para o lote`], ["REF AB12345678 preço 12,50 por peça", `REF AB12345678 ${oculto} por peça`],
        // o que JÁ ficava à vista continua: medida (cm/mm) e data, também como segundo valor e depois do traço
        ["preço 12,50 e margem 1 cm", `${oculto} e margem 1 cm`], ["custo 12,50 e 3 cm de margem", `${oculto} e 3 cm de margem`], ["custo 12,50 para 2,5 mm", `${oculto} para 2,5 mm`],
        ["margem de costura - 1 cm", "margem de costura - 1 cm"], ["margem - 1,5 cm", "margem - 1,5 cm"], ["valor – 12 mm", "valor – 12 mm"], ["margem: - 1 cm", "margem: - 1 cm"],
        ["valor - 12/05/2026", "valor - 12/05/2026"], ["preço de 12/05 a 13/05", "preço de 12/05 a 13/05"], ["custo - 31/12", "custo - 31/12"], ["preço 10,00 para 12/05", `${oculto} para 12/05`],
        ["desconto 05/06/2026 e 07/08/2026", "desconto 05/06/2026 e 07/08/2026"],
        // quantidade de peças/rolos depois do valor continua à vista; texto sem palavra de dinheiro não é tocado
        ["preço 10 por 12 peças", `${oculto} por 12 peças`], ["custo 12,50 e 40 pcs", `${oculto} e 40 pcs`], ["preço 12,50 para 3 rolos", `${oculto} para 3 rolos`], ["valor 10 e 5 caixas", `${oculto} e 5 caixas`],
        ["pedido de 40 peças e 12 rolos", "pedido de 40 peças e 12 rolos"], ["grade 34 PP 3 e 36 P 4", "grade 34 PP 3 e 36 P 4"], ["cores 12 e 14 por tamanho", "cores 12 e 14 por tamanho"],
        ["Crinol 1,40m para 1,60m", "Crinol 1,40m para 1,60m"], ["REF AB12345678 - 40 peças", "REF AB12345678 - 40 peças"],
        // as decisões antigas seguem: nada mudou nos casos de um valor só
        ["preço 12/m", oculto], ["custo 1.250,00/kg", oculto], ["custo 12 m", `${oculto} m`], ["margem 40%", `${oculto}%`], ["custo R$ 12", `custo ${oculto}`],
      ];
      it("N2: _auditoria_sem_valor — 'de X para Y' some inteiro; 'custo - X' some; cm/mm, data, peças e rolos continuam à vista", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const erros: string[] = [];
          for (const [e, s] of casosN2) {
            const r = (await um<{ v: string }>(c, `SELECT public._auditoria_sem_valor($1) AS v`, [e])).v;
            if (r !== s) erros.push(`${JSON.stringify(e)} → ${JSON.stringify(r)} (esperado ${JSON.stringify(s)})`);
          }
          expect(erros).toEqual([]);
        });
      });
      it("N2: ponta a ponta no dados de quem não vê custos — nenhum dos dois valores sobra; quem vê custos recebe cru", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "modelos", ent: "Modelo", dados: { observacoes: { de: "preço de 10,00 para 12,50", para: "custo - 13,75 e margem de costura 1,5 cm" } } });
          const d = lin(await listar(c, VER), a);
          expect(d.dados.observacoes).toEqual({ de: oculto, para: `${oculto} e margem de costura 1,5 cm` });
          expect(d.oculto).toBe(true);
          const j = JSON.stringify(await listar(c, VER));
          for (const resto of ["10,00", "12,50", "13,75"]) expect(j, resto).not.toContain(resto);
          for (const quem of ["super", ADM, VERC]) {
            expect(lin(await listar(c, quem, { ...F31, tenant_id: T }), a).dados.observacoes, String(quem)).toEqual({ de: "preço de 10,00 para 12,50", para: "custo - 13,75 e margem de costura 1,5 cm" });
          }
        });
      });
      it("nenhum pedaço do valor sobra: 'preço 12,50/m' e 'custo 1.250,00/kg' dentro de dados e da descrição de quem não vê custo", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "ocs_tecido", ent: "OC de Tecido", dados: { observacoes_entrega: { de: "preço 12/m", para: "custo 1.250,00/kg e preço 12,50/m" } } });
          const r = await listar(c, VER);
          expect(lin(r, a).dados).toEqual({ observacoes_entrega: { de: oculto, para: `${oculto} e ${oculto}` } });
          expect(lin(r, a).oculto).toBe(true);
          const j = JSON.stringify(r);
          for (const resto of ["12,50", ",50", ",00", "1.250", "12/m"]) expect(j, resto).not.toContain(resto);
          // quem vê custo recebe cru
          expect(lin(await listar(c, ADM), a).dados.observacoes_entrega.para).toBe("custo 1.250,00/kg e preço 12,50/m");
        });
      });
    });
  });


  // ── rodada 2: o que NÃO é dinheiro continua à vista para quem não vê custos (as listas permitidas) e o JSON permitido não perde as chaves de dentro
  describe("rodada 2: campo que não é dinheiro fica à vista; JSON permitido de tabela de dinheiro mantém as chaves de dentro", () => {
    const OC = { de: null, para: null, oculto: true };
    const lin = (r: any, id: string) => linhas(r).find((l: any) => l.id === id);
    const VID = "7b1c1c6e-0000-4000-8000-000000000001";

    it("grade_detalhe do PCP (JSON permitido de tabela de dinheiro): variante, tamanho, enviada/recebida/defeito seguem à vista; chave de dinheiro lá dentro some; coluna fora da lista some inteira", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const g1 = { [VID]: { "34|PPP": { enviada: 3, recebida: 2, defeito: 0 }, "36|PP": { enviada: 4, recebida: 4, defeito: 1 } } };
        const g2 = { [VID]: { "34|PPP": { enviada: 5, recebida: 2, defeito: 1 }, "36|PP": { enviada: 4, recebida: 4, defeito: 1 } } };
        const a = await ins(c, { ts: ts(0), tab: "producao_terceirizados", ent: "Serviço", dados: { grade_detalhe: { de: g1, para: g2 }, coluna_json_nova: { de: { a: 1 }, para: { a: 2 } } } });
        const b = await ins(c, { ts: ts(1), tab: "producao_terceirizados", ent: "Serviço", dados: { grade_detalhe: { de: { [VID]: { "34|PPP": { enviada: 3, valor: 12.5, preco: 9 } } }, para: null } } });
        const r = await listar(c, VER);
        expect(lin(r, a).dados).toEqual({ grade_detalhe: { de: g1, para: g2 }, coluna_json_nova: OC });
        // a palavra de dinheiro lá dentro continua escondida (o crivo por nome vale em qualquer nível)
        expect(lin(r, b).dados).toEqual({ grade_detalhe: { de: { [VID]: { "34|PPP": { enviada: 3, valor: OC, preco: OC } } }, para: null } });
        expect(JSON.stringify(r)).not.toContain("12.5");
        // quem vê custo recebe tudo
        expect(lin(await listar(c, ADM), b).dados.grade_detalhe.de[VID]["34|PPP"].valor).toBe(12.5);
      });
    });

    describe("listas permitidas: o que não é dinheiro sai à vista (fotos, tecidos planejados, NFs, parcelas de ENTREGA, etiquetas de lavagem, plano de rolos, CQ do item)", () => {
      const NFS = { de: [{ url: "t/oc/a.pdf", data: "2026-12-01" }], para: [{ url: "t/oc/a.pdf", data: "2026-12-01" }, { url: "t/oc/b.pdf", data: "2026-12-02" }] };
      const ENTREGA = { de: [{ data: "2026-12-01", recebido: false }], para: [{ data: "2026-12-01", recebido: true }] };
      const LAV = { de: [], para: ["t/lavagem/1.png"] };
      const CASOS: Array<[string, string, unknown]> = [
        ["modelos", "fotos_modelo", { de: ["t/m/1.jpg"], para: ["t/m/1.jpg", "t/m/2.jpg"] }],
        ["modelos", "fotos_referencia", { de: [], para: ["t/m/ref.jpg"] }],
        ["modelos", "tecidos_planejados", { de: ["7b1c1c6e-0000-4000-8000-0000000000aa"], para: [] }],
        ["artigos", "etiqueta_lavagem_urls", LAV],
        ["ocs_tecido", "etiqueta_lavagem_urls", LAV],
        ["ocs_tecido", "nfs", NFS], ["ocs_tecido", "nf_historico", NFS], ["ocs_tecido", "parcelas_recebimento", ENTREGA],
        ["ocs_aviamento", "nfs", NFS], ["ocs_aviamento", "parcelas_recebimento", ENTREGA],
        ["ocs_etiqueta", "nfs", NFS], ["ocs_etiqueta", "parcelas_recebimento", ENTREGA],
        ["producao_terceirizados", "nf_entrada", NFS], ["producao_terceirizados", "nf_saida", NFS],
        ["ocs_tecido_itens", "artigo_numero", { de: 1, para: 2 }], ["ocs_tecido_itens", "rendimento", { de: 3.2, para: 3.5 }],
        ["ocs_tecido_itens", "rolos_planejados", { de: null, para: [{ qtd: 40, obs: "rolo 1", cq_ok: true, cq_alerta: false }] }],
      ];
      it("_auditoria_numjson_ok = true e _auditoria_campo_sensivel = false para cada coluna", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const erros: string[] = [];
          for (const [t, col] of CASOS) {
            const f = await um<{ ok: boolean; s: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok, public._auditoria_campo_sensivel($1, $2) AS s`, [t, col]);
            if (!f.ok || f.s) erros.push(`${t}.${col}: ok=${f.ok} sensivel=${f.s}`);
          }
          expect(erros).toEqual([]);
        });
      });
      it("na lista de quem não vê custo: cada uma sai igualzinha ao que foi gravado, e a linha NÃO vira 'oculto'", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const feitos: Array<[string, string, unknown, string]> = [];
          let i = 0;
          for (const [t, col, v] of CASOS) feitos.push([t, col, v, await ins(c, { ts: ts(i++), tab: t, ent: "Registro", dados: { [col]: v } })]);
          const r = await listar(c, VER);
          for (const [t, col, v, id] of feitos) {
            expect(lin(r, id).dados, `${t}.${col}`).toEqual({ [col]: v });
            expect(lin(r, id).oculto, `${t}.${col} oculto`).toBe(false);
          }
        });
      });
      it("o que É dinheiro dentro delas segue escondido: preço no plano de rolos, valor numa NF, coluna de preço dos itens", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "ocs_tecido", ent: "OC de Tecido", dados: { nfs: { de: null, para: [{ url: "t/a.pdf", data: "2026-12-01", valor: 1250.5 }] } } });
          const b = await ins(c, { ts: ts(1), tab: "ocs_tecido_itens", ent: "Item da OC de Tecido", dados: { preco: { de: 8.5, para: 9 }, rolos_planejados: { de: null, para: [{ qtd: 40, preco: 7.77 }] } } });
          const r = await listar(c, VER);
          expect(lin(r, a).dados).toEqual({ nfs: { de: null, para: [{ url: "t/a.pdf", data: "2026-12-01", valor: OC }] } });
          expect(lin(r, b).dados).toEqual({ preco: OC, rolos_planejados: { de: null, para: [{ qtd: 40, preco: OC }] } });
          for (const resto of ["1250.5", "8.5", "7.77"]) expect(JSON.stringify(r), resto).not.toContain(resto);
        });
      });
      it("rótulos dos itens da OC (640000): rendimento, rolos planejados e o CQ do item passam; preço segue escondido", async () => {
        await withTx(async (c) => {
          await cenario(c);
          const a = await ins(c, { ts: ts(0), tab: "ocs_tecido", ent: "Itens da OC de Tecido", acao: "editar", dados: {
            "Cetim Rosa - Rosa · Rendimento": { de: 3.2, para: 3.5 },
            "Cetim Rosa - Rosa · Rolos planejados": { de: null, para: [{ qtd: 40, obs: "rolo 1", cq_ok: true, cq_alerta: false }] },
            "Cetim Rosa - Rosa · CQ aprovado": { de: false, para: true }, "Cetim Rosa - Rosa · CQ alerta": { de: false, para: true }, "Cetim Rosa - Rosa · CQ observação": { de: null, para: "mancha na borda" },
            "Cetim Rosa - Rosa · Preço": { de: 8.5, para: 9 } } });
          const d = lin(await listar(c, VER), a).dados;
          expect(d["Cetim Rosa - Rosa · Rendimento"]).toEqual({ de: 3.2, para: 3.5 });
          expect(d["Cetim Rosa - Rosa · Rolos planejados"]).toEqual({ de: null, para: [{ qtd: 40, obs: "rolo 1", cq_ok: true, cq_alerta: false }] });
          expect(d["Cetim Rosa - Rosa · CQ aprovado"]).toEqual({ de: false, para: true });
          expect(d["Cetim Rosa - Rosa · CQ alerta"]).toEqual({ de: false, para: true });
          expect(d["Cetim Rosa - Rosa · CQ observação"]).toEqual({ de: null, para: "mancha na borda" });
          expect(d["Cetim Rosa - Rosa · Preço"]).toEqual(OC);
        });
      });
    });
  });


  // ── rodada 3 (N3): o teste de deriva olha também as CHAVES de dentro dos JSON permitidos das colunas abertas
  describe("rodada 3 (N3): chave nova dentro de um JSON permitido aparece pelo nome no teste de deriva", () => {
    const OC = { de: null, para: null, oculto: true };
    const lin = (r: any, id: string) => linhas(r).find((l: any) => l.id === id);
    const DADO = JSON_CHAVE_DE_DADO.map((s) => new RegExp(s));
    const ehDado = (k: string) => DADO.some((r) => r.test(k));
    // palavras de dinheiro de FORA da regex da máscara: se alguém puser uma destas na lista de "seguras", o teste reprova
    const SUSPEITAS = /^(total|saldo|liquido|bruto|vl|vlr|amount|price|cost|pago|pagamento|receita)$|^(total|saldo|vl|vlr|pago)_|_(total|saldo|vl|vlr|pago|valor|preco|custo)(_|$)/i;
    const MASCARA = new RegExp(`(${PALAVRAS_DINHEIRO.join("|").replace(/ /g, "[ _]")})`, "i");

    /** As colunas JSON permitidas (as de NUMJSON_SEGURAS que no catálogo são json/jsonb), menos as que a LOJA escolhe as chaves (status, seção). */
    async function colunasJson(c: Client): Promise<string[]> {
      const r = await c.query(
        `SELECT k.relname || '.' || a.attname AS col FROM pg_class k JOIN pg_namespace n ON n.oid = k.relnamespace
           JOIN pg_attribute a ON a.attrelid = k.oid AND a.attnum > 0 AND NOT a.attisdropped
          WHERE n.nspname = 'public' AND k.relkind = 'r' AND format_type(a.atttypid, a.atttypmod) ~ '^jsonb?$'
            AND (k.relname || '.' || a.attname) = ANY($1::text[]) AND NOT ((k.relname || '.' || a.attname) = ANY($2::text[]))
          ORDER BY 1`, [NUMJSON_SEGURAS, JSON_CHAVEADAS_PELA_LOJA]);
      return (r.rows as Array<{ col: string }>).map((x) => x.col);
    }
    /** Chaves de dentro (qualquer profundidade) que não são DADO (uuid, tamanho, ordinal) e não estão na lista da coluna: o que um dado novo trouxe e ninguém classificou. */
    async function chavesNovas(c: Client): Promise<string[]> {
      const out: string[] = [];
      for (const col of await colunasJson(c)) {
        const [t, a] = col.split(".");
        const r = await c.query(
          `WITH v AS (
             SELECT jsonb_path_query(${a}, 'strict $.**') AS j FROM public.${t} WHERE ${a} IS NOT NULL
             UNION ALL
             SELECT jsonb_path_query(x, 'strict $.**') FROM (
               SELECT dados -> '${a}' -> 'de' AS x FROM public.audit_log WHERE tabela = '${t}' AND dados ? '${a}'
               UNION ALL SELECT dados -> '${a}' -> 'para' FROM public.audit_log WHERE tabela = '${t}' AND dados ? '${a}') s WHERE x IS NOT NULL)
           SELECT DISTINCT k FROM (SELECT jsonb_object_keys(j) AS k FROM v WHERE jsonb_typeof(j) = 'object') z`);
        const conhecidas = new Set(JSON_CHAVES_INTERNAS[col] ?? []);
        for (const { k } of r.rows as Array<{ k: string }>) if (!ehDado(k) && !conhecidas.has(k)) out.push(`${col}: ${k}`);
      }
      return out.sort();
    }

    it("com os dados da cópia, nenhuma chave de dentro dos JSON permitidos fica sem classificação (a lista JSON_CHAVES_INTERNAS da fixture)", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const cols = await colunasJson(c);
        expect(cols.length, "colunas JSON permitidas vigiadas").toBeGreaterThan(40);
        expect(await chavesNovas(c), "chave nova dentro de JSON permitido: confira se é dinheiro; se não for, ponha em JSON_CHAVES_INTERNAS (fixture); se for, tire a coluna de NUMJSON_SEGURAS ou ponha a palavra na regra do nome").toEqual([]);
        // toda coluna da lista de chaves existe na lista de permitidas (sem sobra)
        const sobra = Object.keys(JSON_CHAVES_INTERNAS).filter((k) => !cols.includes(k));
        expect(sobra, "coluna de JSON_CHAVES_INTERNAS que não é JSON permitido vigiado").toEqual([]);
        // toda coluna que a fixture manda ignorar é mesmo permitida e JSON
        for (const k of JSON_CHAVEADAS_PELA_LOJA) expect(NUMJSON_SEGURAS, k).toContain(k);
      });
    });

    it("o detector PEGA: chave de dinheiro nova ('total', 'vl_nf', 'liquido') dentro de nfs, rolos e grade_detalhe aparece pelo nome; chave de dado (uuid, tamanho, ordinal) não faz barulho", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const VID = "7b1c1c6e-0000-4000-8000-000000000009";
        await ins(c, { ts: ts(0), tab: "ocs_tecido", ent: "OC de Tecido", dados: { nfs: { de: null, para: [{ url: "t/a.pdf", data: "2026-12-01", total: 1250.5 }] } } });
        await ins(c, { ts: ts(1), tab: "ocs_tecido_itens", ent: "Item da OC de Tecido", dados: { rolos_planejados: { de: null, para: [{ qtd: 40, obs: "x", vl_nf: 7.77 }] } } });
        await ins(c, { ts: ts(2), tab: "producao_terceirizados", ent: "Serviço", dados: { grade_detalhe: { de: null, para: { [VID]: { "34|PPP": { enviada: 3, recebida: 2, liquido: 99 }, "36|PP": { enviada: 1 }, "1": { enviada: 2 }, P: { enviada: 4 } } } } } });
        const novas = await chavesNovas(c);
        expect(novas).toEqual(["ocs_tecido.nfs: total", "ocs_tecido_itens.rolos_planejados: vl_nf", "producao_terceirizados.grade_detalhe: liquido"]);
      });
    });

    it("a lista é coerente com a máscara: chave segura sem palavra de dinheiro sai à vista; a que tem (margem, markup) já é escondida pelo nome; nenhuma 'suspeita' está na lista", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const erros: string[] = [];
        for (const [col, chaves] of Object.entries(JSON_CHAVES_INTERNAS)) {
          const [t, a] = col.split(".");
          for (const k of chaves) {
            if (SUSPEITAS.test(k)) erros.push(`${col}.${k}: nome de dinheiro na lista de seguras`);
            const m = (await um<{ d: any }>(c, `SELECT public._auditoria_dados_mascarados($1, jsonb_build_object($2::text, jsonb_build_object('de', null, 'para', jsonb_build_object($3::text, 1)))) AS d`, [t, a, k])).d;
            const aparece = JSON.stringify(m?.[a]?.para?.[k]) === "1";
            if (MASCARA.test(k) === aparece) erros.push(`${col}.${k}: a máscara ${aparece ? "mostra" : "esconde"} mas o nome ${MASCARA.test(k) ? "tem" : "não tem"} palavra de dinheiro`);
          }
        }
        expect(erros).toEqual([]);
        // dentro de um JSON permitido a máscara só olha o NOME da chave (palavra de dinheiro): 'valor' some. Chave de dinheiro SEM palavra de dinheiro é o que o detector acima acusa pelo nome.
        const m = (await um<{ d: any }>(c, `SELECT public._auditoria_dados_mascarados('ocs_tecido', '{"nfs":{"de":null,"para":[{"url":"x","valor":6}]}}'::jsonb) AS d`)).d;
        expect(m.nfs.para[0].valor).toEqual(OC);
        expect(m.nfs.para[0].url).toBe("x");
      });
    });
  });


  // ── rodada 2: o Histórico do produto (historico_modelo) passa a esconder o custo na ficha do EXCLUÍDO
  describe("rodada 4: auditoria_registrar_exportacao — o Excel da Auditoria deixa 1 registro na própria Auditoria (autor, hora, loja, filtros, nº de linhas)", () => {
    const SEMLOJA_VER_X = UID(81); // permissão "Ver Auditoria", users.tenant_id NULL
    const SEMLOJA_ADM_X = UID(82); // admin da loja, users.tenant_id NULL
    const LIN = "Linhas exportadas";
    const FIL = "Filtros usados";
    /** Chama a RPC como `quem` (com login) e devolve o resultado; erro = lança. */
    async function exporta(c: Client, quem: "super" | string | null, filtros: unknown, linhas: number | null): Promise<void> {
      await como(c, quem);
      await c.query(`SELECT public.auditoria_registrar_exportacao($1::jsonb, $2::int)`, [filtros === undefined ? null : JSON.stringify(filtros), linhas]);
    }
    async function exportaErro(c: Client, quem: "super" | string | null, filtros: unknown, linhas: number | null): Promise<{ code: string; message: string }> {
      await como(c, quem);
      return erroDe(c, `SELECT public.auditoria_registrar_exportacao($1::jsonb, $2::int)`, [filtros === undefined ? null : JSON.stringify(filtros), linhas]);
    }
    /** Os registros de exportação que existem agora (lidos como dono do banco; sem RLS). */
    async function regs(c: Client): Promise<any[]> {
      return (await c.query(`SELECT * FROM public.audit_log WHERE tabela = 'audit_log' AND verbo = 'exportou' ORDER BY created_at, id`)).rows;
    }
    /** Janela de 2 h em volta de agora (o registro nasce com o `now()` da txn, não em 2031). */
    async function janela(c: Client): Promise<{ de: string; ate: string }> {
      return um<{ de: string; ate: string }>(c, `SELECT (now() - interval '1 hour')::text AS de, (now() + interval '1 hour')::text AS ate`);
    }
    async function novo(c: Client, antes: any[]): Promise<any> {
      const depois = (await regs(c)).filter((r) => !antes.some((a) => a.id === r.id));
      expect(depois.length).toBe(1);
      return depois[0];
    }

    it("permitido: admin da loja, 'Ver Auditoria' (sem e com custos) e super admin gravam 1 registro com autor, hora, loja, entidade, verbo e área; o nº de linhas e os filtros vão em `dados`", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const agora = await um<{ n: Date }>(c, `SELECT now() AS n`);
        const filtros = { ...F31, verbos: ["salvou"] };
        for (const [quem, nome] of [[ADM, "Ana Admin"], [VER, "Vera Leitora"], [VERC, "Caio Custos"]] as const) {
          const antes = await regs(c);
          await exporta(c, quem, filtros, 120);
          const r = await novo(c, antes);
          expect(r, nome).toMatchObject({ tenant_id: T, user_id: quem, user_nome: nome, acao: "editar", entidade: "Auditoria", tabela: "audit_log", verbo: "exportou", origem: "pessoa", registro_id: null });
          expect(r.descricao, nome).toBe("Exportou a Auditoria para Excel");
          expect(new Date(r.created_at).getTime(), nome).toBe(new Date(agora.n).getTime());
          // SÓ os 2 campos: nada do conteúdo exportado, nenhum valor de custo
          expect(r.dados, nome).toEqual({ [LIN]: { de: null, para: 120 }, [FIL]: { de: null, para: filtros } });
        }
        // 0 e 5.000 (os limites) passam
        for (const n of [0, 5000]) {
          const antes = await regs(c);
          await exporta(c, ADM, {}, n);
          expect((await novo(c, antes)).dados[LIN].para, `${n}`).toBe(n);
        }
        // sem filtro nenhum (nulo do SQL e {}): grava, com filtros vazios
        for (const f of [undefined, {}]) {
          const antes = await regs(c);
          await exporta(c, ADM, f, 7);
          expect((await novo(c, antes)).dados[FIL], `${JSON.stringify(f)}`).toEqual({ de: null, para: {} });
        }
      });
    });

    it("loja certa: quem não é super admin grava na PRÓPRIA loja (o tenant_id do filtro de outra loja é ignorado e nem guardado); super admin com filtro de loja grava na do filtro; sem filtro, sem loja", async () => {
      await withTx(async (c) => {
        await cenario(c);
        let antes = await regs(c);
        await exporta(c, ADM, { ...F31, tenant_id: TB }, 3);
        const rA = await novo(c, antes);
        expect(rA.tenant_id).toBe(T); // a loja dele, NUNCA a do filtro
        expect(rA.dados[FIL].para).toEqual({ ...F31 }); // o filtro de loja de quem não é super não foi guardado
        antes = await regs(c);
        await exporta(c, ADMB, F31, 4);
        expect((await novo(c, antes)).tenant_id).toBe(TB);
        antes = await regs(c);
        await exporta(c, "super", { ...F31, tenant_id: TB }, 5);
        const rS = await novo(c, antes);
        expect(rS).toMatchObject({ tenant_id: TB, user_id: SUPER });
        expect(rS.dados[FIL].para).toEqual({ ...F31, tenant_id: TB }); // o super admin filtrou por loja: o filtro fica
        antes = await regs(c);
        await exporta(c, "super", F31, 6); // "todas as lojas": o audit_log aceita linha sem loja
        const rT = await novo(c, antes);
        expect(rT.tenant_id).toBeNull();
        expect(rT.user_id).toBe(SUPER);
        // loja do filtro que não é uuid: a mesma recusa do listar
        const e = await exportaErro(c, "super", { ...F31, tenant_id: "isto-nao-e-uuid" }, 1);
        expect(e.code).toBe("P0001");
        expect(e.message).toContain("auditoria_filtro_invalido: tenant_id");
      });
    });

    it("recusado: sem permissão, sem login, sem loja ativa, anon e service_role sem JWT = 42501 `sem_permissao_ver: auditoria` (a mesma recusa das outras RPCs) e NADA é gravado", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await criaUsuario(c, SEMLOJA_VER_X, null as unknown as string, "Sem Loja Leitor");
        await criaUsuario(c, SEMLOJA_ADM_X, null as unknown as string, "Sem Loja Admin");
        await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [SEMLOJA_ADM_X]);
        await concede(c, SEMLOJA_VER_X, "auditoria");
        const antes = (await regs(c)).length;
        for (const quem of [NADA, null, SEMLOJA_VER_X, SEMLOJA_ADM_X]) {
          const e = await exportaErro(c, quem, F31, 10);
          expect(e.code, String(quem)).toBe("42501");
          expect(e.message, String(quem)).toContain("sem_permissao_ver: auditoria");
        }
        // a mesma recusa do auditoria_listar para quem não pode (confere que é a MESMA regra)
        await como(c, NADA);
        const l = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 10)`, [JSON.stringify(F31)]);
        expect([l.code, l.message]).toEqual(["42501", "sem_permissao_ver: auditoria"]);
        // anon: nem EXECUTE tem; service_role sem JWT: cai na mesma recusa de quem pode ler
        await como(c, ADM);
        await comoRole(c, "anon", async () => {
          const e = await erroDe(c, `SELECT public.auditoria_registrar_exportacao('{}'::jsonb, 1)`);
          expect(e.code).toBe("42501");
          expect(e.message).toContain("permission denied");
        });
        await como(c, null);
        await comoRole(c, "service_role", async () => {
          const e = await erroDe(c, `SELECT public.auditoria_registrar_exportacao('{}'::jsonb, 1)`);
          expect(e.code).toBe("42501");
          expect(e.message).toContain("sem_permissao_ver: auditoria");
        });
        expect((await regs(c)).length).toBe(antes);
      });
    });

    it("`_linhas` de 0 a 5.000: -1, 5.001 e nulo são recusados (P0001 auditoria_exportacao_invalida); nada é gravado", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const antes = (await regs(c)).length;
        for (const n of [-1, 5001, 100000, null]) {
          const e = await exportaErro(c, ADM, F31, n);
          expect([e.code, e.message], String(n)).toEqual(["P0001", "auditoria_exportacao_invalida: linhas"]);
        }
        // `_linhas` fora do número inteiro: a conversão do próprio banco recusa antes
        await como(c, ADM);
        const x = await erroDe(c, `SELECT public.auditoria_registrar_exportacao('{}'::jsonb, 'muitas'::text::int)`);
        expect(x.code).toBe("22P02");
        expect((await regs(c)).length).toBe(antes);
      });
    });

    it("filtro inválido = a MESMA recusa do auditoria_listar (chave desconhecida, busca curta, verbo/área fora do vocabulário, data, pessoa, lista); `exportou` é verbo válido do filtro", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const antes = (await regs(c)).length;
        const casos: Array<[unknown, string]> = [
          [{ inventado: 1 }, "auditoria_filtro_invalido: inventado"], [{ busca: "ab" }, "auditoria_busca_curta"], [{ verbos: ["voou"] }, "auditoria_filtro_invalido: verbos"],
          [{ areas: ["lua"] }, "auditoria_filtro_invalido: areas"], [{ de: "ontem" }, "auditoria_filtro_invalido: de"], [{ user_id: "xx" }, "auditoria_filtro_invalido: user_id"],
          [{ mostrar_sistema: "talvez" }, "auditoria_filtro_invalido: mostrar_sistema"], [[], "auditoria_filtro_invalido: filtros"], [null, "auditoria_filtro_invalido: filtros"], [{ verbos: "salvou" }, "auditoria_filtro_invalido: verbos"],
        ];
        for (const [f, msg] of casos) {
          const e = await exportaErro(c, ADM, f, 5);
          expect(e.code, JSON.stringify(f)).toBe("P0001");
          expect(e.message, JSON.stringify(f)).toContain(msg);
          // o listar recusa o MESMO filtro com a MESMA mensagem
          await como(c, ADM);
          const l = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify(f)]);
          expect(l.message, JSON.stringify(f)).toBe(e.message);
        }
        expect((await regs(c)).length).toBe(antes);
        await exporta(c, ADM, { verbos: ["exportou"], areas: ["sistema"] }, 2); // o verbo novo é aceito no filtro, na exportação e na listagem
        expect((await regs(c)).length).toBe(antes + 1);
        await como(c, ADM);
        await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ verbos: ["exportou"] })]);
      });
    });

    it("os filtros guardados são só os 9 conhecidos, sem vazio nem o padrão; a busca é cortada em 100 caracteres; `mostrar_sistema` só entra quando ligado", async () => {
      await withTx(async (c) => {
        await cenario(c);
        let antes = await regs(c);
        await exporta(c, ADM, { ...F31, busca: "x".repeat(150), verbos: ["salvou", "criou"], areas: ["planejamento"], user_id: ADM, mostrar_sistema: false, tenant_id: T }, 9);
        expect((await novo(c, antes)).dados[FIL].para).toEqual({ ...F31, busca: "x".repeat(100), verbos: ["salvou", "criou"], areas: ["planejamento"], user_id: ADM });
        antes = await regs(c);
        await exporta(c, ADM, { de: "", ate: null, busca: "   ", verbos: [], areas: [], user_id: "", mostrar_sistema: "true" }, 9);
        expect((await novo(c, antes)).dados[FIL].para).toEqual({ mostrar_sistema: true });
        antes = await regs(c);
        await exporta(c, ADM, { user_id: "sistema" }, 9);
        expect((await novo(c, antes)).dados[FIL].para).toEqual({ user_id: "sistema" });
      });
    });

    it("aparece na própria Auditoria (auditoria_listar): verbo `exportou`, área `sistema`, a pessoa, a loja certa e `dados` à vista até para quem não vê custos; outra loja não vê", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const jan = await janela(c);
        const filtros = { ...F31, verbos: ["salvou"] };
        await exporta(c, ADM, filtros, 120);
        await exporta(c, ADMB, F31, 8);
        await exporta(c, "super", F31, 6); // todas as lojas: sem loja
        const F = { ...jan, verbos: ["exportou"], areas: ["sistema"] };
        // admin da loja e quem só tem Ver Auditoria (com e sem custos) veem o DA LOJA, nunca o da outra loja nem o sem loja
        for (const quem of [ADM, VER, VERC]) {
          const l = linhas(await listar(c, quem, F));
          expect(l.length, quem).toBe(1);
          expect(l[0], quem).toMatchObject({ verbo: "exportou", area: "sistema", entidade: "Auditoria", tabela: "audit_log", acao: "editar", origem: "pessoa", tenant_id: T,
                                              user_id: ADM, user_nome: "Ana Admin", descricao: "Exportou a Auditoria para Excel", oculto: false, descricao_resumida: false });
          expect(l[0].dados, quem).toEqual({ [LIN]: { de: null, para: 120 }, [FIL]: { de: null, para: filtros } });
        }
        const g = (await listar(c, VER, F)).grupos[0];
        expect(g).toMatchObject({ verbo: "exportou", area: "sistema", pessoa: { nome: "Ana Admin", removida: false } });
        // o filtro por verbo e por área acha o registro; o filtro de outra área não
        expect(linhas(await listar(c, ADM, { ...jan, areas: ["planejamento"] })).filter((x: any) => x.verbo === "exportou")).toEqual([]);
        expect(linhas(await listar(c, ADM, { ...jan, verbos: ["editou"] })).filter((x: any) => x.verbo === "exportou")).toEqual([]);
        // a outra loja só vê o dela
        const lb = linhas(await listar(c, ADMB, F));
        expect(lb.length).toBe(1);
        expect(lb[0]).toMatchObject({ tenant_id: TB, user_id: ADMB });
        // o super admin vê as 3 (o sem loja só sem filtro de loja)
        const ls = linhas(await listar(c, "super", F));
        expect(ls.map((x: any) => x.tenant_id).sort()).toEqual([T, TB, null].sort());
        expect(linhas(await listar(c, "super", { ...F, tenant_id: TB })).map((x: any) => x.user_id)).toEqual([ADMB]);
      });
    });

    it("não grava conteúdo nem custo: a busca com valor em dinheiro aparece escondida para quem não vê custos (como em qualquer linha) e à vista para quem vê", async () => {
      await withTx(async (c) => {
        await cenario(c);
        const jan = await janela(c);
        await exporta(c, ADM, { busca: "preço 12,50" }, 4);
        const F = { ...jan, verbos: ["exportou"] };
        for (const quem of [ADM, VERC]) {
          const l = linhas(await listar(c, quem, F));
          expect(l[0].dados[FIL].para.busca, quem).toBe("preço 12,50");
          expect(l[0].oculto, quem).toBe(false);
        }
        const l = linhas(await listar(c, VER, F));
        expect(l.length).toBe(1);
        expect(l[0].dados[FIL].para.busca).not.toContain("12,50");
        expect(l[0].dados[FIL].para.busca).toContain("[valor oculto]");
        expect(l[0].dados[LIN]).toEqual({ de: null, para: 4 }); // o nº de linhas continua à vista
        expect(l[0].oculto).toBe(true);
      });
    });

    it("não se apaga nem se altera: quem não é super admin não apaga nem edita o registro (RLS); a ação crítica: sem registro, sem exportação (auditoria_obrigatoria)", async () => {
      await withTx(async (c) => {
        await cenario(c);
        await exporta(c, ADM, F31, 11);
        const r = (await regs(c))[0];
        for (const quem of [ADM, VER, ADMB]) {
          await como(c, quem);
          await comoRole(c, "authenticated", async () => {
            await tentaSql(c, `DELETE FROM public.audit_log WHERE id = $1`, [r.id]);
            await tentaSql(c, `UPDATE public.audit_log SET descricao = 'apagado', dados = NULL WHERE id = $1`, [r.id]);
          });
          const v = await um<any>(c, `SELECT descricao, dados FROM public.audit_log WHERE id = $1`, [r.id]);
          expect(v, String(quem)).toMatchObject({ descricao: "Exportou a Auditoria para Excel" });
          expect(v.dados[LIN].para).toBe(11);
        }
        // sem conseguir gravar o registro, a RPC FALHA (a tela não baixa o arquivo): auditoria_obrigatoria
        await semUsuario(c);
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT zz_audg_bloqueia CHECK (tabela <> 'audit_log') NOT VALID`);
        const antes = (await regs(c)).length;
        const e = await exportaErro(c, ADM, F31, 1);
        expect([e.code, e.message]).toEqual(["P0001", "auditoria_obrigatoria: audit_log"]);
        expect((await regs(c)).length).toBe(antes);
      });
    });

    describe("rodada 4: filtro `modelo_id` (9ª chave de _auditoria_where): tudo que a leitura associa ao produto, só nas lojas que a pessoa já vê", () => {
      const M1 = ID(901); // produto da loja T (pode ter sido EXCLUÍDO: não existe em `modelos`; a linha de exclusão e as dos filhos seguem achando)
      const M2 = ID(902); // outro produto da loja T, com linhas de MESMO rótulo
      const M3 = ID(903); // produto da loja B
      interface Cen { card: string; cardNovo: string; parcela: string; ocItem: string; cad: string; excluiu: string; outroParcela: string; outroCard: string; colisao: string; lojaB: string; semProduto: string }
      async function monta(c: Client): Promise<Cen> {
        await cenario(c);
        const ctx = {} as Cen;
        // o card do produto: linha ANTIGA (sem modelo_id; o id do produto está em registro_id) e linha nova (com modelo_id)
        ctx.card = await ins(c, { ts: ts(0), tab: "modelos", reg: M1, modelo: null, desc: 'Editou Modelo "Vestido Alfa"' });
        ctx.cardNovo = await ins(c, { ts: ts(1), tab: "modelos", reg: M1, modelo: M1, rotulo: "AB123", desc: 'Editou Modelo "Vestido Alfa"', verbo: "editou" });
        ctx.parcela = await ins(c, { ts: ts(2), tab: "parcelas", ent: "Parcela", reg: ID(5), modelo: M1, rotulo: "Parcela 1", desc: 'Editou Parcela "Parcela 1"', verbo: "editou" });
        ctx.ocItem = await ins(c, { ts: ts(3), tab: "ocs_tecido_itens", ent: "Item da OC de tecido", reg: ID(6), modelo: M1, rotulo: "Pedido 7 - Linho", desc: 'Editou Item "Pedido 7 - Linho"', verbo: "editou" });
        ctx.cad = await ins(c, { ts: ts(4), tab: "cad", ent: "CAD", reg: ID(7), modelo: M1, rotulo: "AB123", desc: 'Editou CAD "AB123"', verbo: "salvou" });
        ctx.excluiu = await ins(c, { ts: ts(5), tab: "modelos", acao: "excluir", reg: M1, modelo: M1, rotulo: "AB123", desc: 'Excluiu Modelo "Vestido Alfa"', verbo: "excluiu", dados: { nome: { de: "Vestido Alfa", para: null } } });
        // OUTRO produto com o MESMO rótulo "Parcela 1" (e o card dele)
        ctx.outroParcela = await ins(c, { ts: ts(6), tab: "parcelas", ent: "Parcela", reg: ID(8), modelo: M2, rotulo: "Parcela 1", desc: 'Editou Parcela "Parcela 1"', verbo: "editou" });
        ctx.outroCard = await ins(c, { ts: ts(7), tab: "modelos", reg: M2, modelo: M2, rotulo: "CD456", desc: 'Editou Modelo "Vestido Beta"', verbo: "editou" });
        // linha de OUTRA tabela, sem modelo_id, cujo registro_id é o id do produto: a leitura NÃO a associa a ele (só a tabela `modelos` usa o id do registro)
        ctx.colisao = await ins(c, { ts: ts(8), tab: "cad", ent: "CAD", reg: M1, modelo: null, desc: 'Editou CAD "sem produto gravado"' });
        // linha sem produto nenhum
        ctx.semProduto = await ins(c, { ts: ts(9), tab: "parcelas", ent: "Parcela", reg: ID(9), modelo: null, rotulo: "Parcela 1", desc: 'Editou Parcela "Parcela 1"' });
        // loja B: o produto M3 (e, só para provar o isolamento, uma linha da loja B que traz o id M1)
        ctx.lojaB = await ins(c, { ts: ts(10), t: TB, u: ADMB, nome: "Beto Admin B", tab: "parcelas", ent: "Parcela", reg: ID(10), modelo: M3, rotulo: "Parcela 1", desc: 'Editou Parcela "Parcela 1"', verbo: "editou" });
        return ctx;
      }
      const doProduto = (x: Cen) => [x.card, x.cardNovo, x.parcela, x.ocItem, x.cad, x.excluiu].sort();

      it("traz o card (linha antiga e nova), a parcela, o item da OC, o CAD e a exclusão do MESMO produto; não traz o outro produto com o mesmo rótulo nem linha sem produto; produto excluído segue achável", async () => {
        await withTx(async (c) => {
          const x = await monta(c);
          for (const quem of [ADM, VER, VERC, "super"] as const) {
            const r = await listar(c, quem, { ...F31, modelo_id: M1 });
            expect(ids(r).sort(), String(quem)).toEqual(quem === "super" ? doProduto(x) : doProduto(x));
            // o produto M1 NÃO existe em `modelos` (foi excluído): a leitura acha mesmo assim
          }
          expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.modelos WHERE id = $1`, [M1])).n).toBe("0");
          // o outro produto: só as dele
          expect(ids(await listar(c, ADM, { ...F31, modelo_id: M2 })).sort()).toEqual([x.outroParcela, x.outroCard].sort());
          // o grupo com 1 só produto traz o modelo_id do grupo
          const g = (await listar(c, ADM, { ...F31, modelo_id: M2 })).grupos;
          for (const grupo of g) expect(grupo.modelo_id).toBe(M2);
          // chave vazia/nula = sem filtro de produto
          for (const v of ["", "   ", null]) {
            const r = await listar(c, ADM, { ...F31, modelo_id: v });
            expect(ids(r).sort(), JSON.stringify(v)).toEqual([...doProduto(x), x.outroParcela, x.outroCard, x.colisao, x.semProduto].sort());
          }
          // soma com os outros filtros (E)
          expect(ids(await listar(c, ADM, { ...F31, modelo_id: M1, areas: ["financeiro"] }))).toEqual([x.parcela]);
          expect(ids(await listar(c, ADM, { ...F31, modelo_id: M1, verbos: ["excluiu"] }))).toEqual([x.excluiu]);
          expect(ids(await listar(c, ADM, { ...F31, modelo_id: M1, busca: "Pedido 7" }))).toEqual([x.ocItem]);
        });
      });

      it("só dentro das lojas que a pessoa já vê: id de produto de outra loja = nada, sem erro; super admin vê as lojas todas ou a do filtro", async () => {
        await withTx(async (c) => {
          const x = await monta(c);
          // a loja T não enxerga o produto da loja B (e vice-versa): lista vazia, nenhum erro que revele que existe
          for (const quem of [ADM, VER, VERC]) {
            const r = await listar(c, quem, { ...F31, modelo_id: M3 });
            expect(r.grupos, String(quem)).toEqual([]);
            expect(r.proximo_cursor).toBeNull();
            // nem com tenant_id da outra loja (ignorado para quem não é super)
            expect((await listar(c, quem, { ...F31, modelo_id: M3, tenant_id: TB })).grupos, String(quem)).toEqual([]);
          }
          expect(ids(await listar(c, ADMB, { ...F31, modelo_id: M3 }))).toEqual([x.lojaB]);
          expect((await listar(c, ADMB, { ...F31, modelo_id: M1 })).grupos).toEqual([]); // o produto da loja T, visto pela loja B
          // super admin: sem filtro de loja, qualquer produto; com filtro de loja, só dessa loja
          expect(ids(await listar(c, "super", { ...F31, modelo_id: M3 }))).toEqual([x.lojaB]);
          expect(ids(await listar(c, "super", { ...F31, modelo_id: M3, tenant_id: T })).length).toBe(0);
          expect(ids(await listar(c, "super", { ...F31, modelo_id: M3, tenant_id: TB }))).toEqual([x.lojaB]);
          expect(ids(await listar(c, "super", { ...F31, modelo_id: M1, tenant_id: T })).sort()).toEqual(doProduto(x));
          // sem loja ativa (quem só tem a permissão numa loja a que não pertence mais): continua recusado como antes
          await como(c, NADA);
          const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, modelo_id: M1 })]);
          expect(e.code).toBe("42501");
        });
      });

      it("uuid inválido = a mesma recusa dos outros filtros inválidos (P0001 auditoria_filtro_invalido: modelo_id), no listar e na exportação", async () => {
        await withTx(async (c) => {
          await cenario(c);
          for (const v of ["isto-nao-e-uuid", "123", "a0d84000-0000-4000-8000-00000000090", 7, true, { a: 1 }, ["a"]]) {
            for (const quem of [ADM, "super"] as const) {
              await como(c, quem);
              const e = await erroDe(c, `SELECT public.auditoria_listar($1::jsonb, NULL, 5)`, [JSON.stringify({ ...F31, modelo_id: v })]);
              expect([e.code, e.message], `${JSON.stringify(v)} ${String(quem)}`).toEqual(["P0001", "auditoria_filtro_invalido: modelo_id"]);
              const x = await exportaErro(c, quem, { ...F31, modelo_id: v }, 3);
              expect([x.code, x.message], `exportar ${JSON.stringify(v)} ${String(quem)}`).toEqual(["P0001", "auditoria_filtro_invalido: modelo_id"]);
            }
          }
        });
      });

      it("a exportação aceita `modelo_id` e o guarda nos filtros usados (maiúscula do uuid vira a forma do banco); com o produto de outra loja grava na loja de quem exporta", async () => {
        await withTx(async (c) => {
          await cenario(c);
          let antes = await regs(c);
          await exporta(c, ADM, { ...F31, modelo_id: M1.toUpperCase() }, 6);
          let r = await novo(c, antes);
          expect(r.tenant_id).toBe(T);
          expect(r.dados[FIL].para).toEqual({ ...F31, modelo_id: M1 });
          antes = await regs(c);
          await exporta(c, ADM, { modelo_id: M3 }, 0); // produto de outra loja: não revela nada, grava (0 linhas) na loja de quem exporta
          r = await novo(c, antes);
          expect(r.tenant_id).toBe(T);
          expect(r.dados[FIL].para).toEqual({ modelo_id: M3 });
          antes = await regs(c);
          await exporta(c, "super", { modelo_id: M3, tenant_id: TB }, 2);
          r = await novo(c, antes);
          expect(r.tenant_id).toBe(TB);
          expect(r.dados[FIL].para).toEqual({ modelo_id: M3, tenant_id: TB });
        });
      });

      it("plano: loja + produto (modelo_id) e produto sem loja (super admin) não varrem audit_log inteira, com volume", async () => {
        await withTx(async (c) => {
          await cenario(c);
          // volume: 12 mil linhas em 3 lojas, 400 produtos, 5 tabelas (o mesmo desenho do teste dos 4 filtros, só que maior). Pouco de propósito: a txn é desfeita, mas as linhas desfeitas incham a tabela até o autovacuum passar e isso muda o plano de OUTROS testes de EXPLAIN. A medição com 440 mil linhas está no §12.2 do relatório.
          await c.query(
            `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, created_at, origem, verbo, modelo_id, rotulo)
             SELECT (ARRAY[$1, $2, $3]::uuid[])[1 + g % 3], $4::uuid, 'x', 'editar', 'Item', (ARRAY['parcelas', 'cad', 'ocs_tecido_itens', 'modelos', 'modelo_tecidos'])[1 + g % 5], gen_random_uuid(), 'Editou Item "n ' || g || '"',
                    '2031-03-01T10:00:00Z'::timestamptz + make_interval(secs => g), 'pessoa', 'editou',
                    ('a0d84000-0000-4000-8000-' || lpad((g % 400)::text, 12, '0'))::uuid, 'Parcela ' || (g % 4)
               FROM generate_series(1, 12000) g`, [T, TB, "00000000-0000-0000-0000-0000000000aa", ADM]);
          await c.query(`CREATE INDEX idx_audit_log_tenant_user_created ON public.audit_log USING btree (tenant_id, user_id, created_at DESC)`);
          await c.query(`CREATE INDEX idx_audit_log_tenant_modelo_created ON public.audit_log USING btree (tenant_id, modelo_id, created_at DESC) WHERE (modelo_id IS NOT NULL)`);
          await c.query(`ANALYZE public.audit_log`);
          const nos = (plano: any): any[] => {
            const out: any[] = [];
            const anda = (n: any) => {
              out.push(n);
              for (const f of n.Plans ?? []) anda(f);
            };
            anda(plano[0].Plan);
            return out;
          };
          for (const [rotulo, o] of [["loja + produto", { super: false, tenant: T }], ["super sem loja", { super: true, tenant: null }], ["super com loja", { super: true, tenant: T }]] as const) {
            const f = { modelo_id: ID(7), ...(rotulo === "super com loja" ? { tenant_id: T } : {}) };
            const w = (await um<{ w: string }>(c, `SELECT public._auditoria_where($1::jsonb, $2, $3::uuid, false) AS w`, [JSON.stringify(f), o.super, o.tenant])).w;
            const s = (await um<{ s: string }>(c, `SELECT public._auditoria_sql_chaves($1, NULL, NULL, NULL, NULL, 51) AS s`, [w])).s;
            const ns = nos((await c.query(`EXPLAIN (FORMAT JSON) ${s}`)).rows[0]["QUERY PLAN"]);
            const seq = ns.filter((n) => n["Node Type"] === "Seq Scan" && n["Relation Name"] === "audit_log");
            expect(seq.length, `${rotulo}: ${s}`).toBe(0);
          }
        });
      });
    });
  });

  describe("rodada 2: historico_modelo(uuid) — o `dados` de TODA linha do registro (criar, editar, excluir) sai mascarado para quem não vê custos; etapas e quem vê custos iguais a antes", () => {
    const OC = { de: null, para: null, oculto: true };
    const down650 = lerArquivo(DOWN650);
    /** O historico_modelo de ANTES (o do banco vivo, da 20261231120000) instalado sob outro nome DENTRO da txn: referência "como era hoje". */
    async function instalaAntes(c: Client): Promise<void> {
      const txt = textoHistAntes(down650).replace("FUNCTION public.historico_modelo(", "FUNCTION public.historico_modelo_antes_t(");
      expect(txt).toContain("public.historico_modelo_antes_t(");
      await c.query(txt);
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [HIST_SIG])).m).toBe(HIST.depois);
    }
    async function hist(c: Client, quem: "super" | string, modelo: string, fn = "historico_modelo"): Promise<any[]> {
      await como(c, quem);
      return (await c.query(`SELECT public.${fn}($1::uuid) AS j`, [modelo])).rows[0].j;
    }
    /** Duas fichas de excluído (uma com tudo o que a máscara cobre; uma sem dados), uma criação e uma edição com os mesmos valores crus, mais outra loja (nunca aparece). */
    async function dados(c: Client) {
      await cenario(c);
      await instalaAntes(c);
      const p = await produto(c);
      const ficha = {
        preco: { de: 12.5, para: null }, valor_pago: { de: 100, para: null }, coluna_numerica_nova: { de: 7, para: null }, coluna_json_nova: { de: { a: 1 }, para: null },
        observacoes: { de: "fechado a preço 12,50/m e custo 1.250,00/kg", para: null }, nome: { de: "Costura X", para: null }, status: { de: "pago", para: null },
      };
      const ex = await ins(c, { ts: ts(20), acao: "excluir", tab: "cad", ent: "CAD", reg: p.m, desc: 'Excluiu CAD "Costura X"', dados: ficha });
      const ex0 = await ins(c, { ts: ts(21), acao: "excluir", tab: "cad", ent: "CAD", reg: p.m, desc: 'Excluiu CAD "Y"' });
      const ed = await ins(c, { ts: ts(22), acao: "editar", tab: "cad", ent: "CAD", reg: p.m, dados: { preco: { de: 10, para: 12.5 }, coluna_numerica_nova: { de: 1, para: 7 }, nome: { de: "a", para: "b" } } });
      const cr = await ins(c, { ts: ts(23), acao: "criar", tab: "cad", ent: "CAD", reg: p.m, dados: { preco: { de: null, para: 5 }, observacoes: { de: null, para: "custo 99,90" } } });
      await ins(c, { ts: ts(24), acao: "excluir", tab: "cad", ent: "CAD", reg: p.m, t: TB, u: ADMB, nome: "Beto Admin B", dados: ficha }); // outra loja: nunca entra
      // a edição do CARD só com campos inofensivos que o Histórico mostra hoje (REF, datas, status, textos, medidas e proporções da lista permitida): TUDO continua visível para quem não vê custos
      const inofensivos = {
        ref: { de: "VE12345678", para: "VE12345679" }, nome: { de: "Vestido Preto", para: "Vestido Preto Longo" }, data_lancamento: { de: null, para: "2031-05-01" },
        status_planejamento: { de: "pendente", para: "aprovado" }, observacoes: { de: "Costurar com linha 120", para: "Costurar com linha 120, sem fio solto" }, versao: { de: 1, para: 2 },
        peso_kg: { de: 0.3, para: 0.35 }, altura_cm: { de: 100, para: 102 }, proporcoes: { de: { P: 1, M: 2 }, para: { P: 2, M: 3 } }, ordem_criacao_enviada: { de: false, para: true },
      };
      const ino = await ins(c, { ts: ts(25), acao: "editar", tab: "modelos", ent: "Modelo", reg: p.m, dados: inofensivos });
      return { p, ficha, ex, ex0, ed, cr, ino, inofensivos };
    }
    const porQuando = (r: any[], min: number) => r.filter((e) => new Date(e.quando).getUTCFullYear() === 2031 && new Date(e.quando).getUTCMinutes() === min);

    it("quem NÃO vê custos (só 'Ver Auditoria', usuário comum): valores escondidos em {de:null,para:null,oculto:true} na ficha, na edição e na criação; etapas, ordem, quem e quando iguais a antes", async () => {
      await withTx(async (c) => {
        const { p, inofensivos } = await dados(c);
        for (const quem of [VER, NADA]) {
          const novo = await hist(c, quem, p.m);
          const velho = await hist(c, quem, p.m, "historico_modelo_antes_t");
          expect(novo.length, String(quem)).toBe(velho.length);
          expect(novo.length).toBeGreaterThanOrEqual(6);
          let mascaradas = 0;
          novo.forEach((e, i) => {
            const v = velho[i];
            if (e.tipo === "audit" && v.dados !== null) {
              mascaradas++;
              expect({ ...e, dados: undefined }, `${quem} #${i}`).toEqual({ ...v, dados: undefined }); // tudo igual, menos o campo `dados`
            } else {
              expect(e, `${quem} #${i}`).toEqual(v); // etapas do kanban e linhas sem dados: byte a byte iguais
            }
          });
          expect(mascaradas).toBeGreaterThanOrEqual(4);
          expect(novo.some((e) => e.tipo === "etapa") || velho.every((e) => e.tipo !== "etapa")).toBe(true);
          // a ficha do excluído (formato exato que o site vai ler)
          const f = porQuando(novo, 20)[0];
          expect(f.tipo).toBe("audit");
          expect(f.acao).toBe("excluir");
          expect(f.dados).toEqual({
            preco: OC, valor_pago: OC, coluna_numerica_nova: OC, coluna_json_nova: OC,
            observacoes: { de: "fechado a [valor oculto] e [valor oculto]", para: null }, nome: { de: "Costura X", para: null }, status: { de: "pago", para: null },
          });
          // a EDIÇÃO e a CRIAÇÃO também (a 630000/640000 levam preço novo ao Histórico em linhas de editar e criar)
          expect(porQuando(novo, 22)[0].dados).toEqual({ preco: OC, coluna_numerica_nova: OC, nome: { de: "a", para: "b" } });
          expect(porQuando(novo, 23)[0].dados).toEqual({ preco: OC, observacoes: { de: null, para: "[valor oculto]" } });
          // nenhum pedaço do valor escapa de nenhuma das 3 linhas
          for (const min of [20, 22, 23]) {
            const j = JSON.stringify(porQuando(novo, min));
            for (const proibido of ["12.5", "12,50", "1.250", "99,90", "\"de\":100", "\"de\":7", "\"a\":1", "\"para\":5}", "\"para\":12"]) expect(j, `${min} ${proibido}`).not.toContain(proibido);
          }
          // campo INOFENSIVO (REF, datas, status, texto, medida e proporção da lista permitida, booleano) segue visível, igual ao de hoje
          expect(porQuando(novo, 25)[0].dados, String(quem)).toEqual(inofensivos);
          // sem dados continua sem dados
          expect(porQuando(novo, 21)[0].dados).toBeNull();
          // a ficha da OUTRA loja nunca entra
          expect(novo.some((e) => e.quem === "Beto Admin B")).toBe(false);
        }
      });
    });

    it("quem vê custos (dashboard_custos), admin da loja e super admin: o resultado é IDÊNTICO ao de antes — inclusive a ficha do excluído (RF-6)", async () => {
      await withTx(async (c) => {
        const { p, ficha } = await dados(c);
        for (const quem of [VERC, ADM, "super"] as const) {
          const novo = await hist(c, quem, p.m);
          const velho = await hist(c, quem, p.m, "historico_modelo_antes_t");
          expect(novo, String(quem)).toEqual(velho);
          expect(JSON.stringify(novo), String(quem)).toBe(JSON.stringify(velho)); // inclusive a ordem das chaves
          expect(porQuando(novo, 20)[0].dados, String(quem)).toEqual(ficha);
        }
      });
    });

    it("a decisão da máscara é tomada UMA vez, fora da consulta (1 chamada de _pode_ver_custos e 1 de _auditoria_dados_mascarados no corpo); _pode_ver_custos manda: dar a permissão de custo muda o resultado", async () => {
      await withTx(async (c) => {
        const { p, ficha } = await dados(c);
        const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = $1::regprocedure`, [HIST_SIG])).s;
        expect((src.match(/_pode_ver_custos\(\)/g) ?? []).length).toBe(1);
        expect((src.match(/public\._auditoria_dados_mascarados\(/g) ?? []).length).toBe(1);
        expect((src.match(/v_mask :=/g) ?? []).length).toBe(1);
        expect(src.indexOf("v_mask :=")).toBeLessThan(src.indexOf("SELECT COALESCE(jsonb_agg("));
        // NADA (sem custo) esconde; quando o super admin dá a ele a permissão de custo da Produção, a ficha vem crua
        expect(porQuando(await hist(c, NADA, p.m), 20)[0].dados.preco).toEqual(OC);
        await comoUsuario(c, SUPER);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_terceirizados:precos', true, false)`, [NADA, T]);
        expect(porQuando(await hist(c, NADA, p.m), 20)[0].dados).toEqual(ficha);
      });
    });

    it("a máscara é a MESMA da leitura da Auditoria: o `dados` do histórico = o de auditoria_listar para o mesmo usuário, na ficha, na edição, na criação e no card (mesmo formato, mesmos valores escondidos)", async () => {
      await withTx(async (c) => {
        const { p, ex, ed, cr, ino } = await dados(c);
        const h = await hist(c, VER, p.m);
        const l = linhas(await listar(c, VER, F31));
        for (const [min, id] of [[20, ex], [22, ed], [23, cr], [25, ino]] as const) expect(l.find((x: any) => x.id === id).dados, `min ${min}`).toEqual(porQuando(h, min)[0].dados);
      });
    });

    it("LIFO com a 20261231120000: com a 650000 viva, a ida e o _down do 'quem moveu' RECUSAM (hq_dep / hq_down, nada muda); depois do _down da 650000 passam e a 650000 volta por cima", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const md = async () => (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [HIST_SIG])).m;
        expect(await md()).toBe(HIST.depois);
        const e1: any = await tentaArquivo(c, HISTQ_DOWN);
        expect(e1?.code).toBe("P0001");
        expect(String(e1?.message)).toContain("hq_down");
        const e2: any = await tentaArquivo(c, HISTQ_MIG);
        expect(e2?.code).toBe("P0001");
        expect(String(e2?.message)).toContain("hq_dep");
        expect(await md()).toBe(HIST.depois);
        await aplicarArquivo(c, DOWN650); // 1º a 650000 sai (LIFO)…
        await zeraTravas(c);
        expect(await md()).toBe(HISTQ_MD5.depois);
        await aplicarArquivo(c, HISTQ_DOWN); // …depois o 'quem moveu'
        await zeraTravas(c);
        expect(await md()).toBe(HISTQ_MD5.antes);
        await aplicarArquivo(c, HISTQ_MIG);
        await zeraTravas(c);
        expect(await md()).toBe(HISTQ_MD5.depois);
        await aplicarArquivo(c, MIG650); // e a ida da 650000 de novo por cima
        await zeraTravas(c);
        expect(await md()).toBe(HIST.depois);
      });
    });
  });

});


void tentaSql;
void sufixo;
