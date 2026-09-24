/**
 * Aviso Global — migration supabase/migrations/20261001100000_aviso_global.sql e inverso
 * supabase/rollback/20261001100000_aviso_global_down.sql (spec docs/superpowers/specs/2026-09-24-aviso-global-design.md).
 *  • Bloco ESTÁTICO (sem banco): forma dos arquivos — 1 BEGIN/1 COMMIT, aditiva, sem função, sem publicação, só a
 *    tabela nova; inverso = só o DROP da tabela nova.
 *  • Bloco DB: aplica DENTRO de BEGIN…ROLLBACK (withTx) — NADA é gravado. ⚠️ DDL SÓ NA CÓPIA LOCAL: o bloco PULA se
 *    DATABASE_URL não for 127.0.0.1:54422 e `aplicarArquivo` recusa (exigeBancoLocal). NUNCA `\i`/`psql -f`.
 *    RLS de verdade: `SET ROLE authenticated|anon` + `request.jwt.claims` (o `postgres` da conexão ignora RLS).
 * Harness: cópia mínima das travas do da F1 (tests/integration/kanban-auto.test.ts:56-128), LOCAL a este arquivo
 * (não cria tests/integration/mig-txn.ts — esse nome é da F3.1, noutra branch).
 * Rodar: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run --no-file-parallelism tests/integration/aviso-global.test.ts
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, comoUsuario, um, TENANT_TESTE, USER_TESTE, ehBancoLocal } from "./db";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261001100000_aviso_global.sql";
const INV = "supabase/rollback/20261001100000_aviso_global_down.sql";
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // outra loja real — só como DESTINO de um aviso de teste
const NIL = "00000000-0000-0000-0000-000000000000";
const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");

// ───────────── Harness mínimo (travas do harness da F1) ─────────────
const RE_BEGIN = /^[ \t]*BEGIN[ \t]*;[ \t]*$/im;
const RE_COMMIT = /^[ \t]*COMMIT[ \t]*;[ \t]*$/im;
const todas = (re: RegExp) => new RegExp(re.source, "gim");
const RE_COMENTARIO_LINHA = /--[^\n]*/g;
const RE_COMENTARIO_BLOCO = /\/\*[\s\S]*?\*\//g;
const RE_TXN_CTRL_SOLTA =
  /(^|;)[ \t]*(BEGIN|COMMIT|ROLLBACK|ABORT|START[ \t]+TRANSACTION|SAVEPOINT|RELEASE|END(?!\s*(IF|LOOP|CASE|WHILE)\b))\b[^\n]*;/im;
const semComentarios = (sql: string) => sql.replace(RE_COMENTARIO_BLOCO, "").replace(RE_COMENTARIO_LINHA, "");
const semCorpos = (sql: string) => sql.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "");

function exigeBancoLocal(): void {
  if (!ehBancoLocal()) {
    throw new Error(
      "DDL/migration só na cópia local (DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres). " +
        "DDL em transação contra produção trava o app de todas as lojas mesmo com ROLLBACK (incidente 23/set).",
    );
  }
}

/** O arquivo SEM o próprio BEGIN;/COMMIT; (exatamente 1 de cada, em linha própria) e sem nenhum outro controle de
 *  transação ou meta-comando psql fora de corpo $…$ — p/ rodar dentro da txn do withTx sem VAZAR. */
function semTransacao(sql: string, nome: string): string {
  const nb = (sql.match(todas(RE_BEGIN)) ?? []).length;
  const nc = (sql.match(todas(RE_COMMIT)) ?? []).length;
  if (nb !== 1 || nc !== 1) {
    throw new Error(`${nome}: esperado 1 "BEGIN;" e 1 "COMMIT;" em linha própria (achei ${nb}/${nc})`);
  }
  const out = sql
    .replace(todas(RE_BEGIN), "-- [harness] BEGIN removido")
    .replace(todas(RE_COMMIT), "-- [harness] COMMIT removido");
  const foraDeCorpos = semComentarios(semCorpos(out));
  if (RE_TXN_CTRL_SOLTA.test(foraDeCorpos)) throw new Error(`${nome}: controle de transação fora de corpo de função — recusado`);
  if (/^[ \t]*\\/m.test(foraDeCorpos)) throw new Error(`${nome}: meta-comando psql (\\i, \\set…) — recusado`);
  return out;
}

async function aplicarArquivo(c: Client, rel: string): Promise<void> {
  exigeBancoLocal(); // 1ª linha: nenhum chamador aplica DDL fora da cópia local
  const sql = semTransacao(ler(rel), rel);
  await c.query("SAVEPOINT aviso_mig");
  try {
    await c.query(sql);
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT aviso_mig");
    throw e;
  }
  await c.query("RELEASE SAVEPOINT aviso_mig"); // se algo tivesse comitado, o RELEASE falharia alto
}

// ───────────── Estático (sem banco) ─────────────
/** Comandos do arquivo, sem comentários e sem corpos $…$ (o DO de conferência vira só "DO"). */
const comandos = (sql: string) => semCorpos(semComentarios(sql)).split(";").map((s) => s.trim()).filter(Boolean);

// As travas (item 1 do fix round 1) ficam DENTRO do arquivo, logo após o BEGIN — o caminho padrão do CLAUDE.md é
// `psql -f` direto, sem o wrapper aplica_v2 que as injetaria por fora.
const SET_LOCK = "SET LOCAL lock_timeout = '500ms'";
const SET_TXN = "SET LOCAL transaction_timeout = '3s'";

describe("Aviso Global — arquivos da migration (estático, sem banco)", () => {
  it("migration: 1 BEGIN/1 COMMIT, travas logo após o BEGIN, aditiva, sem função/gatilho/publicação e todo comando na tabela nova", () => {
    const m = ler(MIG);
    expect(() => semTransacao(m, MIG)).not.toThrow();
    const cmds = comandos(m);
    expect(cmds[0]).toBe("BEGIN");
    expect(cmds[1]).toBe(SET_LOCK);
    expect(cmds[2]).toBe(SET_TXN);
    expect(cmds.at(-1)).toBe("COMMIT");
    expect(cmds.some((s) => s.startsWith("CREATE TABLE IF NOT EXISTS public.avisos_globais"))).toBe(true);
    for (const s of cmds) {
      if (s === "BEGIN" || s === "COMMIT" || s === "DO" || s === SET_LOCK || s === SET_TXN) continue;
      expect(s, s).toMatch(/public\.avisos_globais\b/);
      expect(s, s).not.toMatch(/\b(FUNCTION|TRIGGER|PUBLICATION|DROP\s+TABLE|DROP\s+COLUMN)\b/i);
    }
  });

  it("inverso: 1 BEGIN/1 COMMIT, travas logo após o BEGIN, e só o DROP da tabela nova (+ a conferência)", () => {
    const inv = ler(INV);
    expect(() => semTransacao(inv, INV)).not.toThrow();
    expect(comandos(inv)).toEqual(["BEGIN", SET_LOCK, SET_TXN, "DROP TABLE IF EXISTS public.avisos_globais", "DO", "COMMIT"]);
  });

  it("harness: tira 1 BEGIN;/1 COMMIT; e recusa controle de transação solto e meta-comando psql", () => {
    expect(semTransacao("BEGIN;\nSELECT 1;\nCOMMIT;\n", "ok")).not.toMatch(/^\s*(BEGIN|COMMIT)\s*;/m);
    expect(() => semTransacao("BEGIN;\nSELECT 1; COMMIT;\nCOMMIT;\n", "x")).toThrow(/controle de transação/);
    expect(() => semTransacao("BEGIN;\n/* x */ ROLLBACK;\nCOMMIT;\n", "x")).toThrow(/controle de transação/);
    expect(() => semTransacao("BEGIN;\n\\i outro.sql\nCOMMIT;\n", "x")).toThrow(/meta-comando/);
    expect(() => semTransacao("SELECT 1;\n", "x")).toThrow(/1 "BEGIN;"/);
    expect(semTransacao("BEGIN;\nDO $$ BEGIN PERFORM 1; END $$;\nCOMMIT;\n", "corpo")).toContain("PERFORM 1");
  });
});

// ───────────── Banco (cópia local, BEGIN…ROLLBACK) ─────────────
type Aviso = { mensagem?: string; nivel?: string; todas?: boolean; lojas?: string[]; inicio?: string; expira?: string };

async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '60s'");
  await aplicarArquivo(c, MIG);
}
async function contagens(c: Client) {
  return um<{ funcoes: string; gatilhos: string }>(c,
    `SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace) AS funcoes,
            (SELECT count(*) FROM pg_trigger t JOIN pg_class k ON k.oid = t.tgrelid
              WHERE k.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS gatilhos`);
}
/** Usuário COMUM sintético (sem papel) da loja; auth.users ANTES (FK de public.users.id). Como postgres. */
async function usuarioComum(c: Client, tenant = TENANT_TESTE): Promise<string> {
  await c.query("RESET ROLE");
  const { id } = await um<{ id: string }>(c, "select gen_random_uuid()::text as id");
  await c.query("insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing", [id, `${id}@aviso.teste`]);
  await c.query(
    `insert into public.users (id, tenant_id, email, nome) values ($1, $2, $3, 'ITEST Aviso comum')
     on conflict (id) do update set tenant_id = excluded.tenant_id`,
    [id, tenant, `${id}@aviso.teste`],
  );
  return id;
}
/** Passa a agir como `uid` sob RLS (authenticated ou anon). */
async function como(c: Client, uid: string, papel: "authenticated" | "anon" = "authenticated"): Promise<void> {
  await c.query("RESET ROLE");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: papel })]);
  await c.query(`SET ROLE ${papel}`);
}
/** Super admin da Loja Teste (USER_TESTE) sob RLS. */
async function comoSuper(c: Client): Promise<void> {
  await c.query("RESET ROLE");
  await comoUsuario(c, USER_TESTE); // fixa users.tenant_id = Loja Teste (txn revertida)
  await c.query("SET ROLE authenticated");
}
/** INSERT como o papel ATUAL (sem forçar colunas fora do GRANT). inicio/expira = expressões SQL de teste. */
async function inserir(c: Client, v: Aviso = {}): Promise<{ id: string }> {
  return um<{ id: string }>(c,
    `insert into public.avisos_globais (mensagem, nivel, todas_lojas, lojas, inicio_em, expira_em)
     values ($1, $2, $3, $4::uuid[], ${v.inicio ?? "now()"}, ${v.expira ?? "now() + interval '30 minutes'"})
     returning id`,
    [v.mensagem ?? "ITEST aviso", v.nivel ?? "manutencao", v.todas ?? true, v.lojas ?? []]);
}
const idsVisiveis = async (c: Client) =>
  (await c.query<{ id: string }>("select id from public.avisos_globais where mensagem like 'ITEST %' order by id")).rows.map((r) => r.id);
/** Espera o erro `code` de `fn` SEM perder a txn: SAVEPOINT antes (a função é chamada só DEPOIS dele — o pg enfileira
 *  na ordem; uma Promise criada antes rodaria antes do SAVEPOINT) e ROLLBACK TO depois. */
async function rejeita(c: Client, fn: () => Promise<unknown>, code: string, rotulo: string): Promise<void> {
  await c.query("SAVEPOINT aviso_rej");
  try {
    await expect(fn(), rotulo).rejects.toMatchObject({ code });
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT aviso_rej"); // o erro aborta a txn: volta ao savepoint p/ seguir
  }
}

describe.skipIf(!hasDb || !LOCAL)("Aviso Global — banco (cópia local, BEGIN…ROLLBACK)", () => {
  it("ida 2× (idempotente): RLS ligada, 4 policies, permissões exatas (por coluna) e NENHUMA função/gatilho novo", async () => {
    await withTx(async (c) => {
      const antes = await contagens(c);
      await prepara(c);
      await aplicarArquivo(c, MIG); // 2ª vez
      expect(await contagens(c)).toEqual(antes);
      expect(await um(c,
        `select c.relrowsecurity as rls,
                (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'avisos_globais') as policies,
                (select count(*)::int from pg_publication_tables where tablename = 'avisos_globais') as publicacoes
           from pg_class c where c.oid = 'public.avisos_globais'::regclass`)).toEqual({ rls: true, policies: 4, publicacoes: 0 });
      expect(await um(c,
        `select has_table_privilege('anon', 'public.avisos_globais', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as anon_algo,
                has_table_privilege('authenticated', 'public.avisos_globais', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as auth_tabela,
                has_column_privilege('authenticated', 'public.avisos_globais', 'mensagem', 'SELECT') as sel_mensagem,
                has_column_privilege('authenticated', 'public.avisos_globais', 'lojas', 'SELECT') as sel_lojas,
                has_column_privilege('authenticated', 'public.avisos_globais', 'criado_por', 'SELECT') as sel_criado_por,
                has_column_privilege('authenticated', 'public.avisos_globais', 'mensagem', 'INSERT') as ins_mensagem,
                has_column_privilege('authenticated', 'public.avisos_globais', 'criado_por', 'INSERT') as ins_criado_por,
                has_column_privilege('authenticated', 'public.avisos_globais', 'encerrado_em', 'INSERT') as ins_encerrado,
                has_column_privilege('authenticated', 'public.avisos_globais', 'encerrado_em', 'UPDATE') as upd_encerrado,
                has_column_privilege('authenticated', 'public.avisos_globais', 'mensagem', 'UPDATE') as upd_mensagem`)).toEqual({
        anon_algo: false, auth_tabela: false, sel_mensagem: true, sel_lojas: true, sel_criado_por: false,
        ins_mensagem: true, ins_criado_por: false, ins_encerrado: false, upd_encerrado: true, upd_mensagem: false,
      });
    });
  });

  it("super admin lê tudo; usuário comum lê só os ATIVOS da loja dele; encerrar some na hora", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uid = await usuarioComum(c);
      // sementes como postgres (sem RLS): um vencido e um encerrado
      const vencido = await um<{ id: string }>(c,
        `insert into public.avisos_globais (mensagem, nivel, inicio_em, expira_em)
         values ('ITEST vencido', 'informativo', now() - interval '2 hours', now() - interval '1 hour') returning id`);
      const encerrado = await um<{ id: string }>(c,
        `insert into public.avisos_globais (mensagem, nivel, expira_em, encerrado_em)
         values ('ITEST encerrado', 'informativo', now() + interval '1 hour', now()) returning id`);
      await comoSuper(c);
      const todasLojas = await inserir(c, { mensagem: "ITEST todas" });
      const daLoja = await inserir(c, { mensagem: "ITEST loja teste", nivel: "informativo", todas: false, lojas: [TENANT_TESTE] });
      const outraLoja = await inserir(c, { mensagem: "ITEST outra loja", todas: false, lojas: [AVE_RARA] });
      expect(await idsVisiveis(c)).toEqual([todasLojas.id, daLoja.id, outraLoja.id, vencido.id, encerrado.id].sort());
      await como(c, uid);
      expect(await idsVisiveis(c)).toEqual([todasLojas.id, daLoja.id].sort());
      await comoSuper(c);
      const r = await c.query("update public.avisos_globais set encerrado_em = now() where id = $1 and encerrado_em is null", [todasLojas.id]);
      expect(r.rowCount).toBe(1);
      await como(c, uid);
      expect(await idsVisiveis(c)).toEqual([daLoja.id]);
    });
  });

  it("usuário comum NÃO cria, NÃO encerra, NÃO apaga; anon não lê nada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uid = await usuarioComum(c);
      await comoSuper(c);
      const alvo = await inserir(c, { mensagem: "ITEST alvo" });
      await como(c, uid);
      await rejeita(c, () => inserir(c, { mensagem: "ITEST do comum" }), "42501", "comum criando");
      const upd = await c.query("update public.avisos_globais set encerrado_em = now() where id = $1", [alvo.id]);
      expect(upd.rowCount).toBe(0); // a policy de UPDATE é só do super admin: nenhuma linha a atualizar
      await rejeita(c, () => c.query("delete from public.avisos_globais where id = $1", [alvo.id]), "42501", "comum apagando");
      await como(c, uid, "anon");
      await rejeita(c, () => c.query("select id from public.avisos_globais"), "42501", "anon lendo");
      await c.query("RESET ROLE");
      expect((await um<{ encerrado_em: string | null }>(c,
        "select encerrado_em from public.avisos_globais where id = $1", [alvo.id])).encerrado_em).toBeNull();
    });
  });

  it("loja inativa (sentinela nil): o usuário comum não lê nem o de 'todas as lojas'", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uid = await usuarioComum(c);
      await comoSuper(c);
      await inserir(c, { mensagem: "ITEST loja inativa" });
      await c.query("RESET ROLE");
      await c.query("update public.tenants set ativo = false where id = $1", [TENANT_TESTE]); // txn revertida
      await como(c, uid);
      expect((await um<{ t: string }>(c, "select public.get_user_tenant_id()::text as t")).t).toBe(NIL);
      expect(await idsVisiveis(c)).toEqual([]);
    });
  });

  it("CHECKs e travas de coluna: texto/nível/destino/validade; super admin não forja nem lê o autor, não edita texto, não reabre, não cria vencido", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoSuper(c);
      const casos: [string, Aviso][] = [
        ["mensagem em branco", { mensagem: "   " }],
        ["mensagem > 500", { mensagem: "x".repeat(501) }],
        ["nível inválido", { nivel: "urgente" }],
        ["lojas escolhidas sem loja", { todas: false, lojas: [] }],
        ["todas as lojas + lista", { todas: true, lojas: [TENANT_TESTE] }],
        ["loja nil", { todas: false, lojas: [NIL] }],
        ["validade antes do início", { inicio: "now() + interval '1 hour'", expira: "now() + interval '30 minutes'" }],
        ["validade > 7 dias", { inicio: "now()", expira: "now() + interval '8 days'" }],
      ];
      for (const [rotulo, v] of casos) await rejeita(c, () => inserir(c, v), "23514", rotulo);
      await rejeita(c, () => c.query(
        `insert into public.avisos_globais (mensagem, nivel, expira_em, criado_por)
         values ('ITEST forjado', 'informativo', now() + interval '1 hour', gen_random_uuid())`), "42501", "forjar criado_por");
      await rejeita(c, () => inserir(c, { inicio: "now() - interval '2 hours'", expira: "now() - interval '1 hour'" }), "42501", "criar vencido");
      const a = await inserir(c, { mensagem: "ITEST coluna" });
      await rejeita(c, () => c.query("select criado_por from public.avisos_globais where id = $1", [a.id]), "42501", "ler criado_por pela API");
      await c.query("RESET ROLE"); // o autor só se lê como dono da tabela
      expect((await um<{ criado_por: string }>(c, "select criado_por::text from public.avisos_globais where id = $1", [a.id])).criado_por)
        .toBe(USER_TESTE);
      await c.query("SET ROLE authenticated"); // as claims do super admin seguem na txn
      await rejeita(c, () => c.query("update public.avisos_globais set mensagem = 'mudou' where id = $1", [a.id]), "42501", "editar texto");
      await c.query("update public.avisos_globais set encerrado_em = now() where id = $1", [a.id]);
      await rejeita(c, () => c.query("update public.avisos_globais set encerrado_em = null where id = $1", [a.id]), "42501", "reabrir");
    });
  });

  it("aviso com início futuro (agendado) é visível para o comum da loja", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uid = await usuarioComum(c);
      await comoSuper(c);
      const futuro = await inserir(c, {
        mensagem: "ITEST agendado",
        inicio: "now() + interval '2 hours'",
        expira: "now() + interval '3 hours'",
      });
      await como(c, uid);
      expect(await idsVisiveis(c)).toEqual([futuro.id]); // policy só olha encerrado_em/expira_em/destino — inicio_em futuro NÃO esconde
    });
  });

  it("comum: UPDATE de mensagem nega por GRANT de coluna (42501), SELECT de criado_por idem; DELETE nega p/ super admin e p/ anon", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uid = await usuarioComum(c);
      await comoSuper(c);
      const alvo = await inserir(c, { mensagem: "ITEST grant coluna" });
      await como(c, uid);
      await rejeita(c, () => c.query("update public.avisos_globais set mensagem = 'mudou pelo comum' where id = $1", [alvo.id]), "42501", "comum: UPDATE de mensagem");
      await rejeita(c, () => c.query("select criado_por from public.avisos_globais where id = $1", [alvo.id]), "42501", "comum: SELECT de criado_por");
      await comoSuper(c);
      await rejeita(c, () => c.query("delete from public.avisos_globais where id = $1", [alvo.id]), "42501", "super admin: DELETE");
      await como(c, uid, "anon");
      await rejeita(c, () => c.query("delete from public.avisos_globais where id = $1", [alvo.id]), "42501", "anon: DELETE");
    });
  });

  it("lojas NULL: NOT NULL barra (23502) — a constraint de destino exige array, nunca NULL", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoSuper(c);
      await rejeita(c, () => c.query(
        `insert into public.avisos_globais (mensagem, nivel, todas_lojas, lojas, expira_em)
         values ('ITEST lojas null', 'informativo', false, null, now() + interval '1 hour')`), "23502", "lojas NULL");
    });
  });

  it("inverso: some a tabela (2× — idempotente) e as contagens voltam", async () => {
    await withTx(async (c) => {
      const antes = await contagens(c);
      await prepara(c);
      await aplicarArquivo(c, INV);
      await aplicarArquivo(c, INV);
      expect((await um<{ e: boolean }>(c, "select to_regclass('public.avisos_globais') is not null as e")).e).toBe(false);
      expect(await contagens(c)).toEqual(antes);
    });
  });
});
