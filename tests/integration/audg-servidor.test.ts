/**
 * Auditoria global — Task 6 (Deploy B, plano A; D1, D5, D7, RF-8): as funções do servidor que mexem em usuário, papel e
 * permissão (`admin.functions.ts`, `tenant-admin.functions.ts`) gravam com a chave de serviço E o cabeçalho do autor. Aqui o
 * corpo de cada handler roda DE VERDADE (createServerFn capturado) e cada chamada ao Supabase vira SQL na cópia local do jeito
 * que o PostgREST/GoTrue fariam:
 *   - PostgREST: papel `service_role`, `request.jwt.claims = {"role":"service_role"}` e `request.headers` = os cabeçalhos do
 *     cliente (os `x-sistrama-*` que `supabaseAdminComo` mandou) — cada chamada num SAVEPOINT, como uma requisição própria;
 *   - GoTrue (`auth.admin.*`): SEM claims e SEM cabeçalho (não passa pelo PostgREST), papel do dono do banco.
 *     ⚠️ O clone `deployb` NÃO tem o gatilho `on_auth_user_created` em `auth.users` (a migration o cria; produção precisa ser
 *     conferida no Passo 0): quando falta, o fake reproduz o efeito dele (`handle_new_user`: profiles + user_roles 'user') SEM claims.
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local; as migrations da Auditoria entram DENTRO da txn pelo harness (`aplicaAudg`),
 * fixadas em 620000 (+ a 690000 só nos casos "chave ligada"): nenhuma migration é aplicada de vez e a 630000+ (Tasks 3/4) não entra.
 * Ordem: Plano A (1 clique = 1 salvar_id, autor certo) → o que fica fora do cabeçalho → 690000 ligada → bancos mais antigos.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { AUDG_ARQUIVOS, aplicaAudg, voltaAudgSePreciso, dropAudgSePreciso, UID, criaUsuario, semClaims, zeraTravas } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();

const SUPER = UID(601); // super admin que está logado
const ADMIN = UID(602); // admin da loja que está logado
const ALVO = UID(603); // pessoa mexida
const FALSO = UID(699); // o "autor" que um navegador malicioso tentaria mandar
const SV = UID(690); // clique que o navegador manda
const OUTRA_LOJA = "0ae51f24-381b-428a-b7a0-2a3f285371ff"; // "Controle de Estoque" (existe na cópia)
const CHAVE = "chave-de-servico-SECRETA-123";
const EMAIL_ALVO = "alvo-audg@teste.com"; // o `emailSchema` do servidor exige um domínio com ponto

// ─────────────────────────── o PostgREST/GoTrue de mentira (executa o SQL de verdade) ───────────────────────────
const h = vi.hoisted(() => {
  const st = { c: null as any, falhaBan: false, gotrueEmulouGatilho: 0 };
  const ident = (s: string) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error("identificador de teste inválido: " + s);
    return `"${s}"`;
  };
  const erro = (e: any) => ({ data: null, error: { message: String(e.message), code: e.code } });

  /** Uma "requisição" do PostgREST: savepoint + claims de serviço + cabeçalhos + papel service_role. */
  async function pgrst(headers: Record<string, string>, fn: (c: any) => Promise<any>) {
    const c = st.c;
    await c.query("SAVEPOINT fake_req");
    try {
      await c.query("SELECT set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)", [
        JSON.stringify({ role: "service_role" }),
        JSON.stringify({ ...headers, apikey: "chave-de-teste", authorization: "Bearer chave-de-teste", "content-type": "application/json" }),
      ]);
      await c.query("SET LOCAL ROLE service_role");
      const data = await fn(c);
      await c.query("RESET ROLE");
      await c.query("SELECT set_config('request.jwt.claims', '', true), set_config('request.headers', '', true)");
      await c.query("RELEASE SAVEPOINT fake_req");
      return { data: data ?? null, error: null };
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT fake_req");
      await c.query("RELEASE SAVEPOINT fake_req");
      return erro(e);
    }
  }
  /** Uma chamada à API do GoTrue: NÃO passa pelo PostgREST — sem claims e sem cabeçalho. */
  async function gotrue(fn: (c: any) => Promise<any>) {
    const c = st.c;
    await c.query("SAVEPOINT fake_gotrue");
    try {
      await c.query("SELECT set_config('request.jwt.claims', '', true), set_config('request.headers', '', true)");
      const data = await fn(c);
      await c.query("RELEASE SAVEPOINT fake_gotrue");
      return { data, error: null };
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT fake_gotrue");
      await c.query("RELEASE SAVEPOINT fake_gotrue");
      return erro(e);
    }
  }

  function from(tab: string, headers: Record<string, string>) {
    const q: any = { op: "select", cols: "*", vals: null as any, filtros: [] as [string, unknown][], single: false };
    const exec = (c: any) => {
      const t = `public.${ident(tab)}`;
      const where = (desde: number) => (q.filtros.length ? " WHERE " + q.filtros.map(([k], i) => `${ident(k)} = $${desde + i + 1}`).join(" AND ") : "");
      const fv = q.filtros.map(([, v]: [string, unknown]) => v);
      if (q.op === "insert") {
        const cols = Object.keys(q.vals);
        return c.query(`INSERT INTO ${t} (${cols.map(ident).join(", ")}) VALUES (${cols.map((_: string, i: number) => `$${i + 1}`).join(", ")})`, cols.map((k) => q.vals[k])).then(() => null);
      }
      if (q.op === "update") {
        const cols = Object.keys(q.vals);
        return c.query(`UPDATE ${t} SET ${cols.map((k, i) => `${ident(k)} = $${i + 1}`).join(", ")}${where(cols.length)}`, [...cols.map((k) => q.vals[k]), ...fv]).then(() => null);
      }
      if (q.op === "delete") return c.query(`DELETE FROM ${t}${where(0)}`, fv).then(() => null);
      if (!/^[a-z_, *]+$/.test(q.cols)) throw new Error("colunas de teste inválidas");
      return c.query(`SELECT ${q.cols} FROM ${t}${where(0)}`, fv).then((r: any) => (q.single ? (r.rows[0] ?? null) : r.rows));
    };
    const b: any = {
      select: (cols = "*") => ((q.cols = cols), b),
      insert: (v: any) => ((q.op = "insert"), (q.vals = v), b),
      update: (v: any) => ((q.op = "update"), (q.vals = v), b),
      delete: () => ((q.op = "delete"), b),
      eq: (k: string, v: unknown) => (q.filtros.push([k, v]), b),
      maybeSingle: () => ((q.single = true), b),
      then: (res: any, rej: any) => pgrst(headers, exec).then(res, rej),
    };
    return b;
  }

  function criar(_chave: string, opts: any) {
    const headers: Record<string, string> = { ...(opts?.global?.headers ?? {}) };
    return {
      from: (tab: string) => from(tab, headers),
      rpc: (nome: string, args: Record<string, unknown> = {}) =>
        pgrst(headers, async (c) => {
          const ks = Object.keys(args);
          const r = await c.query(
            `SELECT * FROM public.${ident(nome)}(${ks.map((k, i) => `${ident(k)} => $${i + 1}`).join(", ")})`,
            ks.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])),
          );
          return r.rows[0] ?? null;
        }),
      auth: {
        admin: {
          createUser: (a: any) =>
            gotrue(async (c) => {
              const r = await c.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (gen_random_uuid(), $1, $2::jsonb) RETURNING id", [a.email, JSON.stringify(a.user_metadata ?? {})]);
              const id = r.rows[0].id;
              const trg = await c.query("SELECT 1 FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND tgname = 'on_auth_user_created' AND NOT tgisinternal");
              if (!trg.rowCount) {
                // o que `handle_new_user` faria no GoTrue (sem claims)
                await c.query("INSERT INTO public.profiles (id, email, full_name) VALUES ($1, $2, $3)", [id, a.email, a.user_metadata?.full_name ?? null]);
                await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'user')", [id]);
                st.gotrueEmulouGatilho++;
              }
              return { user: { id } };
            }),
          updateUserById: (id: string, a: any) =>
            gotrue(async (c) => {
              if (a.ban_duration && st.falhaBan) throw new Error("falha de teste ao bloquear no Auth");
              if (a.email) await c.query("UPDATE auth.users SET email = $2 WHERE id = $1", [id, a.email]);
              if (a.ban_duration) await c.query("UPDATE auth.users SET banned_until = CASE WHEN $2 = 'none' THEN NULL ELSE now() + interval '100 years' END WHERE id = $1", [id, a.ban_duration]);
              return { user: { id } };
            }),
          deleteUser: (id: string) =>
            gotrue(async (c) => {
              await c.query("DELETE FROM auth.users WHERE id = $1", [id]);
              return {};
            }),
        },
      },
    };
  }
  return { st, criar };
});

vi.mock("@supabase/supabase-js", () => ({ createClient: (url: string, chave: string, opts: any) => h.criar(chave, opts) }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const f: any = { __validator: null };
    f.middleware = () => f;
    f.validator = (v: any) => ((f.__validator = v), f);
    f.handler = (fn: any) => ({ __handler: fn, __validator: f.__validator });
    return f;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

/** O cliente "do usuário" (JWT dele) que o handler usa só para conferir permissão: aqui responde "sim, é super/admin da loja T". */
const ctxDe = (userId: string) => {
  const q: any = {
    select: () => q,
    eq: () => q,
    maybeSingle: () => Promise.resolve({ data: { role: "super_admin", tenant_id: T }, error: null }),
  };
  return { supabase: { from: () => q, rpc: async () => ({ error: null }) }, userId, claims: {} };
};
async function roda(arq: "admin" | "tenant", nome: string, data: any, userId: string) {
  const mod: any = arq === "admin" ? await import("@/lib/admin.functions") : await import("@/lib/tenant-admin.functions");
  const fn = mod[nome];
  return fn.__handler({ data: fn.__validator ? fn.__validator.parse(data) : data, context: ctxDe(userId) });
}

// ─────────────────────────── preparo ───────────────────────────
type Linha = { tabela: string; acao: string; verbo: string | null; user_id: string | null; user_nome: string; origem: string | null; motivo: string | null; salvar_id: string | null; tenant_id: string | null; descricao: string; dados: any };
const COLS = "tabela, acao, verbo, user_id, user_nome, origem, motivo, salvar_id, tenant_id, descricao, dados";

async function porClique(c: Client, salvar: string): Promise<Linha[]> {
  return (await c.query(`SELECT ${COLS} FROM public.audit_log WHERE salvar_id = $1 ORDER BY tabela, acao, descricao`, [salvar])).rows as Linha[];
}
const chaves = (ls: Linha[]) => ls.map((l) => `${l.tabela}:${l.acao}`).sort();
/** Faz a auditoria RECUSAR o que não satisfaz `cond` (mesmo truque do audg-criticas): numa tabela crítica, o fn_audit levanta `auditoria_obrigatoria` e a gravação inteira volta. */
const forca = (c: Client, cond: string) => c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg_forca_audit_log CHECK (${cond}) NOT VALID`);
const solta = (c: Client) => c.query("ALTER TABLE public.audit_log DROP CONSTRAINT audg_forca_audit_log");
const n = async (c: Client, sql: string, p: unknown[] = []) => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM (${sql}) x`, p)).n);

/** Pessoas do teste + (opcional) o alvo com papel e 2 permissões (uma comum, uma PROTEGIDA que só o `users` apagando leva). */
async function semeia(c: Client, o: { alvo?: boolean; nomeLoja?: string } = {}): Promise<void> {
  await semClaims(c);
  await criaUsuario(c, SUPER, T, "Super AUDG");
  await criaUsuario(c, ADMIN, T, "Admin da loja AUDG");
  if (o.alvo) {
    await criaUsuario(c, ALVO, T, "Alvo AUDG");
    await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'user')", [ALVO]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_colecao', true, false)", [ALVO, T]);
    // linha protegida (a Integração/Exportar só gravam pelo super admin): semeia calada, sem gatilhos
    await c.query("SET LOCAL session_replication_role = replica");
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'exportar_dados', true, false)", [ALVO, T]);
    await c.query("SET LOCAL session_replication_role = origin");
  }
}
const preparaComAuditoria = async (c: Client, o: { alvo?: boolean } = {}): Promise<void> => {
  h.st.c = c;
  await voltaAudgSePreciso(c); // gancho AUDG_TXN ligado ou não: parte sempre do 64º
  await aplicaAudg(c, "620000", { pular600: true });
  await semeia(c, o);
};

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", CHAVE);
  h.st.falhaBan = false;
  h.st.gotrueEmulouGatilho = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  h.st.c = null;
});

const d = RODA ? describe : describe.skip;

// ───────────────────────── 1. um clique = um salvar_id, autor certo (RF-8) ─────────────────────────
d("1. Plano A — o autor e o clique chegam ao banco (620000 viva)", () => {
  it("as migrations 610000/620000 existem no disco e os helpers do teste enxergam o `_audit_acao` (sem migration nova nesta tarefa)", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NOT NULL AS ok")).ok).toBe(true);
      expect((await um<{ ok: boolean }>(c, "SELECT has_function_privilege('service_role', to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)'), 'EXECUTE') AS ok")).ok).toBe(true);
      expect((await um<{ ok: boolean }>(c, "SELECT has_function_privilege('authenticated', to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)'), 'EXECUTE') AS ok")).ok).toBe(false);
    });
  });

  it("createTenantUser (papel 'user', o que o GoTrue já grava): só o `users` sai com o super admin e o clique — o papel NÃO é apagado e regravado à toa; o que o GoTrue grava fica de fora", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      const antes = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n);
      const r = await roda("admin", "createTenantUser", { email: "novo-audg@teste.com", password: "123456", nome: "Novo AUDG", tenant_id: T, role: "user", salvar_id: SV }, SUPER);
      expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:criar"]);
      for (const l of ls) {
        expect(l.user_id, `${l.tabela}:${l.acao}`).toBe(SUPER);
        expect(l.user_nome).toBe("Super AUDG");
        expect(l.origem).toBe("pessoa");
        expect(l.motivo).toBeNull();
      }
      expect(await n(c, "SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role = 'user'", [r.id])).toBe(1);
      // FORA do cabeçalho: o papel 'user' que o gatilho do GoTrue grava no `auth.users` (sem claims) → origem 'sistema', motivo 'manutenção', sem clique
      const gotrue = (await c.query(`SELECT user_id, origem, motivo, salvar_id FROM public.audit_log WHERE tabela = 'user_roles' AND acao = 'criar' AND salvar_id IS NULL AND origem = 'sistema' AND motivo = 'manutenção'`)).rows;
      expect(gotrue).toHaveLength(h.st.gotrueEmulouGatilho);
      if (gotrue.length) expect(gotrue[0]).toMatchObject({ user_id: null, salvar_id: null });
      // tudo o que entrou no log neste teste: a do clique + a do GoTrue
      const depois = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n);
      expect(depois - antes).toBe(1 + h.st.gotrueEmulouGatilho);
    });
  });

  it("createTenantUser (papel 'tenant_admin'): o papel novo entra e o do GoTrue sai — as 3 gravações com o super admin e o MESMO clique; no fim, UM papel só", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      const r = await roda("admin", "createTenantUser", { email: "adm-audg@teste.com", password: "123456", nome: "Adm AUDG", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_roles:criar", "user_roles:excluir", "users:criar"]);
      for (const l of ls) {
        expect(l.user_id, `${l.tabela}:${l.acao}`).toBe(SUPER);
        expect(l.origem).toBe("pessoa");
      }
      expect((await c.query("SELECT role FROM public.user_roles WHERE user_id = $1", [r.id])).rows).toEqual([{ role: "tenant_admin" }]);
    });
  });

  it("createTenantUser com salvar_id inválido: o servidor gera um (e as 3 gravações ainda ficam juntas)", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await roda("admin", "createTenantUser", { email: "novo2-audg@teste.com", password: "123456", nome: "Novo 2", tenant_id: T, role: "tenant_admin", salvar_id: "lixo\r\nx-evil: 1" }, SUPER);
      const grupos = (await c.query(`SELECT salvar_id, count(*) AS n FROM public.audit_log WHERE salvar_id IS NOT NULL AND tabela IN ('users','user_roles') GROUP BY 1`)).rows;
      expect(grupos).toHaveLength(1);
      expect(Number(grupos[0].n)).toBe(3);
      expect(grupos[0].salvar_id).not.toBe(SV);
    });
  });

  it("createStoreUser: o autor é o ADMIN DA LOJA (não o super), na loja dele; o papel 'user' do GoTrue é mantido (nada apagado à toa)", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      const r = await roda("tenant", "createStoreUser", { nome: "Da Loja AUDG", email: "loja-audg@teste.com", password: "123456", salvar_id: SV }, ADMIN);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:criar"]);
      for (const l of ls) expect(l.user_id).toBe(ADMIN);
      expect(ls.find((l) => l.tabela === "users")!.tenant_id).toBe(T);
      expect((await c.query("SELECT role FROM public.user_roles WHERE user_id = $1", [r.id])).rows).toEqual([{ role: "user" }]);
    });
  });

  it("updateUser (trocar papel de user para tenant_admin + nome): 1 clique, super admin como autor; o de → para do papel fica", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo Renomeado", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_roles:criar", "user_roles:excluir", "users:editar"]);
      for (const l of ls) {
        expect(l.user_id).toBe(SUPER);
        expect(l.origem).toBe("pessoa");
      }
      const u = ls.find((l) => l.tabela === "users")!;
      expect(u.dados.role).toEqual({ de: "user", para: "tenant_admin" });
      expect(u.dados.nome).toEqual({ de: "Alvo AUDG", para: "Alvo Renomeado" });
      expect(ls.find((l) => l.tabela === "user_roles" && l.acao === "criar")!.descricao).toMatch(/tenant_admin/);
    });
  });

  it("toggleUserAtivo (desativar): 1 gravação com autor e clique; (ativar de volta) é outro clique", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false, salvar_id: SV }, SUPER);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:editar"]);
      expect(ls[0].user_id).toBe(SUPER);
      expect(ls[0].dados.ativo).toEqual({ de: true, para: false });
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: true }, SUPER);
      const outros = (await c.query(`SELECT DISTINCT salvar_id FROM public.audit_log WHERE tabela = 'users' AND registro_id = $1 AND salvar_id IS NOT NULL`, [ALVO])).rows;
      expect(outros).toHaveLength(2);
    });
  });

  it("toggleUserAtivo com o bloqueio do Auth falhando: a gravação e o DESFAZER saem com o mesmo clique (2 linhas), o erro sobe", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      h.st.falhaBan = true;
      await expect(roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false, salvar_id: SV }, SUPER)).rejects.toThrow(/falha de teste/);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:editar", "users:editar"]);
      expect(ls.map((l) => l.user_id)).toEqual([SUPER, SUPER]);
      expect((await um<{ ativo: boolean }>(c, "SELECT ativo FROM public.users WHERE id = $1", [ALVO])).ativo).toBe(true);
    });
  });

  it("deleteUser (RF-8): permissões, papel e usuário apagados em 3 chamadas saem com o autor e UM clique — inclusive a permissão protegida que só a cascata do `users` leva", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      const r = await roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV }, SUPER);
      expect(r).toEqual({ ok: true });
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_permissions:excluir", "user_permissions:excluir", "user_roles:excluir", "users:excluir"]);
      for (const l of ls) {
        expect(l.user_id, `${l.tabela}`).toBe(SUPER);
        expect(l.origem).toBe("pessoa");
      }
      // as duas permissões (a comum, apagada de propósito, e a protegida, levada pela cascata) estão registradas
      expect(ls.filter((l) => l.tabela === "user_permissions").map((l) => l.dados?.pagina?.de).sort()).toEqual(["dashboard_colecao", "exportar_dados"]);
      // nada sobrou do alvo
      for (const t of ["users", "user_roles", "user_permissions"]) {
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${t} WHERE ${t === "users" ? "id" : "user_id"} = $1`, [ALVO])).n).toBe("0");
      }
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM auth.users WHERE id = $1", [ALVO])).n).toBe("0");
    });
  });

  it("deleteStoreUser: o autor é o admin da loja; alvo de OUTRA loja é recusado sem gravar nada", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await roda("tenant", "deleteStoreUser", { user_id: ALVO, salvar_id: SV }, ADMIN);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_permissions:excluir", "user_permissions:excluir", "user_roles:excluir", "users:excluir"]);
      for (const l of ls) expect(l.user_id).toBe(ADMIN);
    });
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await c.query("UPDATE public.users SET tenant_id = $2 WHERE id = $1", [ALVO, OUTRA_LOJA]);
      const antes = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n);
      await expect(roda("tenant", "deleteStoreUser", { user_id: ALVO, salvar_id: SV }, ADMIN)).rejects.toThrow(/não pertence à sua loja/);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n)).toBe(antes);
      expect((await porClique(c, SV))).toHaveLength(0);
    });
  });

  it("autor forjado: um 'ator' mandado pelo navegador é jogado fora; vale quem está logado", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false, salvar_id: SV, ator: FALSO, autor: FALSO, "x-sistrama-ator": FALSO }, SUPER);
      const ls = await porClique(c, SV);
      expect(ls).toHaveLength(1);
      expect(ls[0].user_id).toBe(SUPER);
      expect((await c.query("SELECT 1 FROM public.audit_log WHERE user_id = $1", [FALSO])).rowCount).toBe(0);
    });
  });

  it("setActiveTenant: a troca grava o de → para do `users` E a frase 'Entrou na loja X' (tenants, verbo editou), mesmo autor e mesmo clique", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      const r = await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA, salvar_id: SV }, SUPER);
      expect(r).toEqual({ ok: true });
      expect((await um<{ t: string }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBe(OUTRA_LOJA);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["tenants:editar", "users:editar"]);
      for (const l of ls) expect(l.user_id).toBe(SUPER);
      const entrou = ls.find((l) => l.tabela === "tenants")!;
      expect(entrou.descricao).toBe('Entrou na loja "Controle de Estoque"');
      expect(entrou.verbo).toBe("editou");
      expect(entrou.tenant_id).toBe(OUTRA_LOJA);
      expect(entrou.dados).toBeNull();
      expect(entrou.origem).toBe("pessoa");
      expect(ls.find((l) => l.tabela === "users")!.dados.tenant_id).toEqual({ de: T, para: OUTRA_LOJA });
    });
  });
});


d("1b. 'Saiu da loja X' — simétrico ao 'Entrou'", () => {
  it("sair da loja: a troca grava o de → para do `users` E 'Saiu da loja \"<a que deixou>\"' (tenants, verbo editou), mesmo autor e mesmo clique", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await c.query("UPDATE public.users SET tenant_id = $2 WHERE id = $1", [SUPER, OUTRA_LOJA]); // a pessoa está na "Controle de Estoque"
      const r = await roda("admin", "setActiveTenant", { tenant_id: null, salvar_id: SV }, SUPER);
      expect(r).toEqual({ ok: true });
      expect((await um<{ t: string | null }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBeNull();
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["tenants:editar", "users:editar"]);
      for (const l of ls) expect(l.user_id).toBe(SUPER);
      const saiu = ls.find((l) => l.tabela === "tenants")!;
      expect(saiu.descricao).toBe('Saiu da loja "Controle de Estoque"');
      expect(saiu.verbo).toBe("editou");
      expect(saiu.tenant_id).toBe(OUTRA_LOJA);
      expect(saiu.dados).toBeNull();
      expect(ls.find((l) => l.tabela === "users")!.dados.tenant_id).toEqual({ de: OUTRA_LOJA, para: null });
    });
  });
  it("sair sem estar em loja nenhuma: nada a registrar", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await c.query("UPDATE public.users SET tenant_id = NULL WHERE id = $1", [SUPER]);
      await roda("admin", "setActiveTenant", { tenant_id: null, salvar_id: SV }, SUPER);
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE tabela = 'tenants' AND salvar_id = $1", [SV])).toBe(0);
    });
  });
});

// ───────────────────────── 2. o que fica fora do cabeçalho ─────────────────────────
d("2. O que NÃO passa pelo PostgREST (auth.admin.*) e o que a Auditoria mostra", () => {
  it("resetUserPassword: o Auth troca a senha (sem linha própria) e o servidor registra 'Trocou a senha de <nome>' com o autor e o clique — sem senha, sem tamanho, sem pista", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      const SENHA = "nova-senha-AUDG-9";
      const antes = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n);
      await roda("admin", "resetUserPassword", { user_id: ALVO, new_password: SENHA, salvar_id: SV }, SUPER);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log")).n) - antes).toBe(1);
      const ls = await porClique(c, SV);
      expect(ls).toHaveLength(1);
      expect(ls[0]).toMatchObject({ tabela: "users", acao: "editar", verbo: "editou", user_id: SUPER, origem: "pessoa", salvar_id: SV, tenant_id: T, descricao: 'Trocou a senha de "Alvo AUDG"', dados: null });
      const tudo = JSON.stringify((await c.query("SELECT * FROM public.audit_log WHERE salvar_id = $1", [SV])).rows);
      expect(tudo).not.toContain(SENHA);
      expect(tudo).not.toMatch(/senha-AUDG|nova-senha|"password"|"senha"/);
    });
  });

  it("resetUserPassword com a auditoria recusando só o registro: a senha FOI trocada, a resposta é ok e nada é dito de falha", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "NOT (tabela = 'users' AND descricao LIKE 'Trocou a senha%')");
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      await expect(roda("admin", "resetUserPassword", { user_id: ALVO, new_password: "outra-senha-AUDG", salvar_id: SV }, SUPER)).resolves.toEqual({ ok: true });
      expect(await porClique(c, SV)).toHaveLength(0);
      expect(JSON.stringify(log.mock.calls)).toContain("auditoria_obrigatoria: users");
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/outra-senha|SECRETA/);
    });
  });

  it("toggleUserAtivo e updateUser (e-mail novo): a linha do gatilho de users já conta com autor (de → para de `ativo` e de `email`) — nenhuma linha duplicada", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false, salvar_id: SV }, SUPER);
      const t = await porClique(c, SV);
      expect(t).toHaveLength(1);
      expect(t[0]).toMatchObject({ tabela: "users", acao: "editar", verbo: "editou", user_id: SUPER, origem: "pessoa" });
      expect(t[0].dados.ativo).toEqual({ de: true, para: false });
      const SV2 = UID(691);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo AUDG", email: "email-novo-audg@teste.com", tenant_id: T, role: "user", salvar_id: SV2 }, SUPER);
      const u = await porClique(c, SV2);
      expect(chaves(u)).toEqual(["users:editar"]);
      expect(u[0].user_id).toBe(SUPER);
      expect(u[0].dados.email).toEqual({ de: `${ALVO}@teste`, para: "email-novo-audg@teste.com" });
    });
  });

  it("excluirLoja: o cliente de serviço só LÊ e apaga o login (auth.admin.deleteUser); nenhuma linha sai com o clique — a gravação da loja é da RPC `excluir_loja`, com o JWT do super admin", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      const loja = UID(650);
      await c.query("INSERT INTO public.tenants (id, nome) VALUES ($1, 'Loja descartavel AUDG')", [loja]);
      await criaUsuario(c, ALVO, loja, "Alvo da loja descartavel");
      // o cliente "do usuário" (stub) devolve ok em rpc('excluir_loja') e NÃO apaga a loja: aqui só interessa o que o cliente de serviço faz
      await roda("admin", "excluirLoja", { tenant_id: loja, salvar_id: SV }, SUPER);
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM auth.users WHERE id = $1", [ALVO])).n).toBe("0");
      expect(await porClique(c, SV)).toHaveLength(0);
      // o `users` que sumiu por CASCATA do auth.users (GoTrue, sem claims) fica com origem 'sistema' e motivo 'manutenção', sem clique; em produção a RPC já apagou a loja antes
      const g = (await c.query(`SELECT origem, motivo, salvar_id FROM public.audit_log WHERE tabela = 'users' AND acao = 'excluir' AND registro_id = $1`, [ALVO])).rows;
      expect(g).toEqual([{ origem: "sistema", motivo: "manutenção", salvar_id: null }]);
    });
  });
});

// ───────────────────────── 3. a 690000 ligada (exige o autor) ─────────────────────────
d("3. Com a 690000 ligada (_audit_exige_ator = true)", () => {
  const liga690 = async (c: Client) => {
    await aplicarArquivo(c, AUDG_ARQUIVOS["690000"].mig); // SÓ a 690000 (a 630000+ das Tasks 3/4 não entram aqui)
    await zeraTravas(c);
    expect((await um<{ v: boolean }>(c, "SELECT public._audit_exige_ator() AS v")).v).toBe(true);
  };

  it("todos os handlers que gravam passam COM o cabeçalho: nenhuma gravação crítica fica sem autor", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await liga690(c);
      await roda("admin", "createTenantUser", { email: "n690@teste.com", password: "123456", nome: "N 690", tenant_id: T, role: "user", salvar_id: SV }, SUPER);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo 2", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin" }, SUPER);
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false }, SUPER);
      await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA }, SUPER);
      await roda("tenant", "createStoreUser", { nome: "Loja 690", email: "l690@teste.com", password: "123456" }, ADMIN);
      await roda("admin", "deleteUser", { user_id: ALVO }, SUPER);
      const semAutor = (await c.query(`SELECT tabela, acao, user_id, origem FROM public.audit_log WHERE salvar_id IS NOT NULL AND (user_id IS NULL OR origem <> 'pessoa')`)).rows;
      expect(semAutor).toEqual([]);
    });
  });

  it("a gravação do GoTrue (sem claims) NÃO é recusada: passa com origem 'sistema' / motivo 'manutenção' — é por desenho, não bloqueia criar usuário", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await liga690(c);
      await roda("admin", "createTenantUser", { email: "gotrue690@teste.com", password: "123456", nome: "GoTrue 690", tenant_id: T, role: "user", salvar_id: SV }, SUPER);
      const g = (await c.query(`SELECT user_id, origem, motivo, salvar_id FROM public.audit_log WHERE tabela = 'user_roles' AND acao = 'criar' AND salvar_id IS NULL AND origem = 'sistema'`)).rows;
      expect(g).toHaveLength(h.st.gotrueEmulouGatilho);
      for (const l of g) expect(l).toEqual({ user_id: null, origem: "sistema", motivo: "manutenção", salvar_id: null }); // sem pessoa: só origem/motivo dizem "sistema"
    });
  });

  it("o cliente ANTIGO (chave de serviço SEM cabeçalho) é recusado numa gravação crítica: é isso que o Passo 0 e a troca de TODO o `supabaseAdmin` evitam", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await liga690(c);
      const antigo = h.criar(CHAVE, {}); // como o `supabaseAdmin` de antes: sem `global.headers`
      const r: any = await antigo.from("users").update({ ativo: false }).eq("id", ALVO);
      expect(r.error?.message).toMatch(/auditoria_sem_autor: users/);
      expect((await um<{ ativo: boolean }>(c, "SELECT ativo FROM public.users WHERE id = $1", [ALVO])).ativo).toBe(true); // a gravação inteira voltou
      // com o cabeçalho do autor, a mesma gravação passa
      const novo = h.criar(CHAVE, { global: { headers: { "x-sistrama-ator": SUPER, "x-sistrama-salvar": SV } } });
      const ok: any = await novo.from("users").update({ ativo: false }).eq("id", ALVO);
      expect(ok.error).toBeNull();
      expect((await porClique(c, SV)).map((l) => l.user_id)).toEqual([SUPER]);
    });
  });
});

// ───────────────────────── 5. a auditoria RECUSA (auditoria_obrigatoria): ninguém fica sem papel, nada fica pela metade ─────────────────────────
// Achado da revisão da Task 2: `user_roles`, `user_permissions` e `users` são tabelas CRÍTICAS — se o registro não puder ser gravado,
// o banco recusa a gravação (P0001 `auditoria_obrigatoria: <tabela>`). O servidor tem de conferir o erro de CADA passo.
d("5. Auditoria recusando: o servidor para no primeiro erro e nunca deixa o usuário sem papel nem apaga o login antes da hora", () => {
  const papeis = async (c: Client, uid: string) => (await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [uid])).rows.map((r) => r.role as string).sort();
  const TROCA = { user_id: ALVO, nome: "Alvo AUDG", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin", salvar_id: SV };
  const msg = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as Error | null)?.message ?? "";

  it("troca de papel com o papel NOVO recusado: o usuário MANTÉM o papel que tinha, a linha de users volta ao que era e o erro é o do banco", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'criar')");
      const m = await msg(roda("admin", "updateUser", TROCA, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toMatch(/papel anterior foi mantido/);
      expect(await papeis(c, ALVO)).toEqual(["user"]); // nunca ficou sem papel
      expect((await um<{ role: string; nome: string }>(c, "SELECT role, nome FROM public.users WHERE id = $1", [ALVO]))).toEqual({ role: "user", nome: "Alvo AUDG" }); // a volta da linha
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:editar", "users:editar"]); // a troca e a volta, as duas com autor; nenhum papel apagado
      for (const l of ls) expect(l.user_id).toBe(SUPER);
    });
  });

  it("troca de papel com a REMOÇÃO do antigo recusada: o novo que acabou de entrar é desfeito (nunca ficam dois) e o antigo é mantido", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, `NOT (tabela = 'user_roles' AND acao = 'excluir' AND descricao LIKE '%"user"')`); // só a remoção do papel 'user' é recusada
      const m = await msg(roda("admin", "updateUser", TROCA, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toMatch(/papel novo foi desfeito e o anterior foi mantido/);
      expect(await papeis(c, ALVO)).toEqual(["user"]);
      expect((await um<{ role: string }>(c, "SELECT role FROM public.users WHERE id = $1", [ALVO])).role).toBe("user");
      const ls = await porClique(c, SV);
      // gravou o novo, desfez o novo (as duas com o super admin), e a troca/volta do users
      expect(chaves(ls)).toEqual(["user_roles:criar", "user_roles:excluir", "users:editar", "users:editar"]);
      for (const l of ls) expect(l.user_id).toBe(SUPER);
    });
  });

  it("troca de papel com a remoção E o desfazer recusados: o usuário fica com os DOIS papéis (nunca sem papel) e a mensagem manda conferir", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'excluir')");
      const m = await msg(roda("admin", "updateUser", TROCA, SUPER));
      expect(m).toMatch(/papel novo ficou gravado junto com o anterior: confira o usuário/);
      expect(await papeis(c, ALVO)).toEqual(["tenant_admin", "user"]);
    });
  });

  it("excluir usuário com `user_roles` recusado: para ali, o login do Auth e o `users` continuam; tentar de novo (sem o freio) termina e TUDO sai com o autor", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "tabela <> 'user_roles'");
      const m = await msg(roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV }, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toMatch(/o usuário não foi excluído por completo; tente de novo/);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(1); // o Auth NÃO foi chamado
      expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1", [ALVO])).toBe(1);
      expect(await papeis(c, ALVO)).toEqual(["user"]);
      // nenhuma linha "de sistema": o que foi apagado antes da recusa tem autor
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND registro_id = $1", [ALVO])).toBe(0);
      await solta(c);
      expect(await roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV }, SUPER)).toEqual({ ok: true });
      for (const t of ["users", "user_roles", "user_permissions"]) expect(await n(c, `SELECT 1 FROM public.${t} WHERE ${t === "users" ? "id" : "user_id"} = $1`, [ALVO])).toBe(0);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(0);
      const fora = (await c.query(`SELECT tabela, acao, user_id, origem FROM public.audit_log WHERE salvar_id = $1 AND (user_id IS DISTINCT FROM $2 OR origem <> 'pessoa')`, [SV, SUPER])).rows;
      expect(fora).toEqual([]);
    });
  });

  it("excluir usuário com `users` recusado (último passo do banco): o Auth NÃO é chamado; nada de cascata sem autor", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "NOT (tabela = 'users' AND acao = 'excluir')");
      const m = await msg(roda("tenant", "deleteStoreUser", { user_id: ALVO, salvar_id: SV }, ADMIN));
      expect(m.startsWith("auditoria_obrigatoria: users")).toBe(true);
      expect(m).toMatch(/o usuário não foi excluído por completo; tente de novo/); // parou no passo do banco, antes de chamar o Auth
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(1);
      expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1", [ALVO])).toBe(1);
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND registro_id = $1", [ALVO])).toBe(0);
    });
  });

  it("criar usuário com o papel recusado: o que entrou é desfeito COM o autor (papel, users, login) e a mensagem diz que o usuário não foi criado", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await forca(c, `NOT (tabela = 'user_roles' AND acao = 'criar' AND descricao LIKE '%"tenant_admin"')`); // o 'user' que o GoTrue grava no createUser passa; o papel do handler não
      const m = await msg(roda("admin", "createTenantUser", { email: "recusa-audg@teste.com", password: "123456", nome: "Recusa", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toBe("auditoria_obrigatoria: user_roles — o usuário não foi criado.");
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'recusa-audg@teste.com'")).toBe(0);
      expect(await n(c, "SELECT 1 FROM public.users WHERE email = 'recusa-audg@teste.com'")).toBe(0);
      // o que o desfazer apagou saiu com o super admin e o mesmo clique
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toContain("users:excluir");
      for (const l of ls) expect(l.user_id).toBe(SUPER);
    });
  });

  it("criar usuário com o CADASTRO (users) recusado: o papel que o Auth já gravou sai COM o autor antes do login — nada de cascata 'de sistema'", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await forca(c, "NOT (tabela = 'users' AND acao = 'criar')");
      const m = await msg(roda("admin", "createTenantUser", { email: "semcad-audg@teste.com", password: "123456", nome: "Sem cadastro", tenant_id: T, role: "user", salvar_id: SV }, SUPER));
      expect(m).toBe("auditoria_obrigatoria: users — o usuário não foi criado.");
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'semcad-audg@teste.com'")).toBe(0);
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND tabela IN ('users','user_roles')")).toBe(0);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_roles:excluir"]); // só o papel do GoTrue, apagado com o super admin e o clique
      expect(ls[0].user_id).toBe(SUPER);
    });
  });

  it("criar usuário com o papel recusado E o desfazer do papel também: NÃO apaga o login (a cascata dele não teria autor) e avisa 'criado pela metade'", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await forca(c, `NOT (tabela = 'user_roles' AND ((acao = 'criar' AND descricao LIKE '%"tenant_admin"') OR acao = 'excluir'))`);
      const m = await msg(roda("admin", "createTenantUser", { email: "metade-audg@teste.com", password: "123456", nome: "Metade", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toMatch(/criado pela metade/);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'metade-audg@teste.com'")).toBe(1); // continua: o super admin o exclui na lista, com autor
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND tabela = 'users' AND acao = 'excluir'")).toBe(0);
    });
  });
});

// ───────────────────────── 4. bancos mais antigos (o site novo sobe antes da chave ser ligada) ─────────────────────────
d("4. Site novo com banco mais antigo: o cabeçalho a mais é ignorado e as telas funcionam igual", () => {
  it("banco ANTES da 620000 (610000 viva): criar, editar, desativar, trocar de loja e excluir funcionam; o autor é só o que o fn_audit antigo sabe", async () => {
    await withTx(async (c) => {
      h.st.c = c;
      await voltaAudgSePreciso(c);
      await aplicaAudg(c, "610000", { pular600: true });
      await semeia(c, { alvo: true });
      await roda("admin", "createTenantUser", { email: "ant@teste.com", password: "123456", nome: "Ant", tenant_id: T, role: "user", salvar_id: SV }, SUPER);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo 3", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin" }, SUPER);
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false }, SUPER);
      expect(await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA }, SUPER)).toEqual({ ok: true }); // `_audit_acao` existe (610000), só grava sem o autor novo
      await roda("admin", "deleteUser", { user_id: ALVO }, SUPER);
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.users WHERE id = $1", [ALVO])).n).toBe("0");
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE tabela = 'users'")).n).not.toBe("0");
    });
  });

  it("banco ANTES da 610000 (sem `_audit_acao` nem colunas novas): tudo funciona; a frase 'Entrou na loja' é pulada sem derrubar a troca", async () => {
    await withTx(async (c) => {
      h.st.c = c;
      await dropAudgSePreciso(c);
      expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL AS ok")).ok).toBe(true);
      await semeia(c, { alvo: true });
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA, salvar_id: SV }, SUPER)).toEqual({ ok: true });
      expect((await um<{ t: string }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBe(OUTRA_LOJA);
      expect(log.mock.calls.map((x) => String(x[1] ?? x[0])).join(" ")).toMatch(/_audit_acao|does not exist/);
      expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
      await roda("admin", "createTenantUser", { email: "ant2@teste.com", password: "123456", nome: "Ant 2", tenant_id: T, role: "user" }, SUPER);
      await roda("admin", "deleteUser", { user_id: ALVO }, SUPER);
    });
  });
});
