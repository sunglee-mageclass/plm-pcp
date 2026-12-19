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
 * Rodada 1 da Task 6: criar/editar usuário (papel e loja) é UMA função do banco, `admin_trocar_acesso` (20261231680000, aplicada AQUI também
 * dentro da txn: não depende da base de auditoria, por isso não entra no gancho AUDG_TXN). O fake sabe PERDER A RESPOSTA depois de gravar
 * (`st.perde`: "gravou e devolveu erro") e fazer o Auth falhar (devolver o e-mail, apagar o login).
 * Ordem: Plano A (1 clique = 1 salvar_id, autor certo) → o que fica fora do cabeçalho → 690000 ligada → auditoria recusando (tudo ou nada)
 * → resposta perdida → saída do super admin → bancos mais antigos (e o site novo sem a função).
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
  const st = {
    c: null as any,
    falhaBan: false,
    gotrueEmulouGatilho: 0,
    /**
     * Uma chamada cuja RESPOSTA se perde: o banco executa e FAZ O COMMIT (aqui: mantem o savepoint), mas o servidor recebe um erro sem
     * `code` ou uma excecao de rede. `alvo` = `rpc:<nome>` ou `<tabela>:<insert|update|delete>`; vale para as proximas `restam` chamadas.
     */
    perde: null as null | { alvo: string; como: "erro" | "lanca"; restam: number },
    /** `auth.admin.updateUserById` que falha: numero da chamada com e-mail (1 = a primeira) ou null. */
    falhaUpdateUserNaChamada: null as null | number,
    chamadasUpdateUser: 0,
    /** `auth.admin.deleteUser` que falha (o banco ja apagou o cadastro). */
    falhaDeleteUser: false,
    /** Chamadas ao Auth com e-mail, na ordem (para provar o que o servidor devolveu). */
    authUpdates: [] as { id: string; email?: string }[],
  };
  const ident = (s: string) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error("identificador de teste inválido: " + s);
    return `"${s}"`;
  };
  const erro = (e: any) => ({ data: null, error: { message: String(e.message), code: e.code } });

  /** Uma "requisição" do PostgREST: savepoint + claims de serviço + cabeçalhos + papel service_role. */
  async function pgrst(headers: Record<string, string>, fn: (c: any) => Promise<any>, depois?: "erro" | "lanca") {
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
      // a gravacao FICOU (como um COMMIT que o servidor nunca soube); a resposta e que se perdeu
      if (depois === "lanca") throw new Error("fetch failed (teste: a resposta do banco se perdeu)");
      if (depois === "erro") return { data: null, error: { message: "FetchError: a resposta do banco se perdeu (teste)", code: undefined } };
      return { data: data ?? null, error: null };
    } catch (e: any) {
      if (String(e?.message).startsWith("fetch failed (teste")) throw e;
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

  /** A resposta desta chamada se perde? (consome 1 das `restam`) */
  function perdeAgora(alvo: string): "erro" | "lanca" | undefined {
    if (!st.perde || st.perde.alvo !== alvo || st.perde.restam <= 0) return undefined;
    st.perde.restam--;
    return st.perde.como;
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
      then: (res: any, rej: any) => pgrst(headers, exec, perdeAgora(`${tab}:${q.op}`)).then(res, rej),
    };
    return b;
  }

  function criar(_chave: string, opts: any) {
    const headers: Record<string, string> = { ...(opts?.global?.headers ?? {}) };
    return {
      from: (tab: string) => from(tab, headers),
      rpc: (nome: string, args: Record<string, unknown> = {}) =>
        pgrst(
          headers,
          async (c) => {
            const ks = Object.keys(args);
            const r = await c.query(
              `SELECT * FROM public.${ident(nome)}(${ks.map((k, i) => `${ident(k)} => $${i + 1}`).join(", ")})`,
              ks.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])),
            );
            const linha = r.rows[0] ?? null;
            // funcao que devolve UM valor (jsonb, uuid...): o PostgREST entrega o valor, nao a linha
            return linha && Object.keys(linha).length === 1 && Object.keys(linha)[0] === nome ? linha[nome] : linha;
          },
          perdeAgora(`rpc:${nome}`),
        ),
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
              if (a.email !== undefined) {
                st.chamadasUpdateUser++;
                st.authUpdates.push({ id, email: a.email });
                if (st.falhaUpdateUserNaChamada === st.chamadasUpdateUser) throw new Error("falha de teste: o Auth nao devolveu o e-mail");
              }
              if (a.email) await c.query("UPDATE auth.users SET email = $2 WHERE id = $1", [id, a.email]);
              if (a.ban_duration) await c.query("UPDATE auth.users SET banned_until = CASE WHEN $2 = 'none' THEN NULL ELSE now() + interval '100 years' END WHERE id = $1", [id, a.ban_duration]);
              return { user: { id } };
            }),
          deleteUser: (id: string) =>
            gotrue(async (c) => {
              if (st.falhaDeleteUser) throw new Error("falha de teste: o Auth nao apagou o login");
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
const MIG_680 = "supabase/migrations/20261231680000_admin_trocar_acesso.sql";
/** A funcao `admin_trocar_acesso` (680000) NESTA txn: o site novo a exige; ela nao depende da base de auditoria (610000+), por isso nao entra no gancho AUDG_TXN. */
const aplica680 = async (c: Client): Promise<void> => {
  await aplicarArquivo(c, MIG_680);
  await zeraTravas(c);
};
const preparaComAuditoria = async (c: Client, o: { alvo?: boolean } = {}): Promise<void> => {
  h.st.c = c;
  await voltaAudgSePreciso(c); // gancho AUDG_TXN ligado ou não: parte sempre do 64º
  await aplicaAudg(c, "620000", { pular600: true });
  await aplica680(c);
  await semeia(c, o);
};

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", CHAVE);
  h.st.falhaBan = false;
  h.st.gotrueEmulouGatilho = 0;
  h.st.perde = null;
  h.st.falhaUpdateUserNaChamada = null;
  h.st.chamadasUpdateUser = 0;
  h.st.falhaDeleteUser = false;
  h.st.authUpdates = [];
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

  it("M5 — resetUserPassword com a auditoria recusando só o registro: a senha FOI trocada, a resposta é ok, a recusa é ANOTADA em `audit_falhas` (autor, loja, sem nada da senha) e vai ao log do servidor", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      await forca(c, "NOT (tabela = 'users' AND descricao LIKE 'Trocou a senha%')");
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      await expect(roda("admin", "resetUserPassword", { user_id: ALVO, new_password: "outra-senha-AUDG", salvar_id: SV }, SUPER)).resolves.toEqual({ ok: true });
      expect(await porClique(c, SV)).toHaveLength(0); // o registro NÃO entrou na Auditoria...
      expect(JSON.stringify(log.mock.calls)).toContain("auditoria_obrigatoria: users");
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/outra-senha|SECRETA/);
      // ...mas a recusa ficou guardada em `audit_falhas` (a `_audit_critica('users')` é sempre verdadeira: o banco levanta o erro em vez de gravar a falha)
      const falhas = (await c.query("SELECT tabela, operacao, sqlstate, mensagem, user_id, tenant_id FROM public.audit_falhas")).rows;
      expect(falhas).toHaveLength(1);
      expect(falhas[0]).toMatchObject({ tabela: "users", operacao: "ACAO", sqlstate: "P0001", user_id: SUPER, tenant_id: T });
      expect(falhas[0].mensagem.startsWith("auditoria_obrigatoria: users")).toBe(true);
      expect(falhas[0].mensagem).toContain("(a troca de senha)");
      expect(JSON.stringify(falhas)).not.toMatch(/outra-senha|SECRETA|senha-AUDG/);
    });
  });

  it("M5 — recusa por motivo que NÃO é da auditoria (rede, banco sem a função): fica só no log; nada é anotado em `audit_falhas`", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      h.st.perde = { alvo: "rpc:_audit_acao", como: "erro", restam: 1 }; // a resposta chega como erro sem `code` de auditoria
      await expect(roda("admin", "resetUserPassword", { user_id: ALVO, new_password: "outra-senha-AUDG", salvar_id: SV }, SUPER)).resolves.toEqual({ ok: true });
      expect(JSON.stringify(log.mock.calls)).toContain("[auditoria] a troca de senha não foi registrado");
      expect(await n(c, "SELECT 1 FROM public.audit_falhas")).toBe(0);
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

// ───────────────────────── 5. a auditoria RECUSA (auditoria_obrigatoria): a troca de acesso é TUDO OU NADA ─────────────────────────
// Achado da revisão da Task 2: `user_roles`, `user_permissions` e `users` são tabelas CRÍTICAS — se o registro não puder ser gravado,
// o banco recusa a gravação (P0001 `auditoria_obrigatoria: <tabela>`). Rodada 1 da Task 6 (I1/M1/M2): criar/editar usuário, papel e loja
// são UMA função do banco (`admin_trocar_acesso`, 680000), numa transação só: a recusa de QUALQUER passo desfaz TUDO — o cadastro, o
// papel novo, a remoção do antigo e as linhas de auditoria do pedido. O servidor não precisa mais "desfazer papel" nem "avisar que ficou com
// dois papéis": isso deixou de ser possível. Só o que está FORA do banco (o e-mail no Auth, o login recém-criado) é acertado pelo servidor.
d("5. Auditoria recusando: tudo ou nada — ninguém fica sem papel nem com papel pela metade, e o login só sai do Auth quando é seguro", () => {
  const papeis = async (c: Client, uid: string) => (await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [uid])).rows.map((r) => r.role as string).sort();
  const TROCA = { user_id: ALVO, nome: "Alvo AUDG", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin", salvar_id: SV };
  const msg = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as Error | null)?.message ?? "";
  /** Tudo o que importa de uma pessoa: o cadastro, os papéis e o e-mail que vale para entrar (Auth). */
  const estadoDe = async (c: Client, uid: string) => ({
    users: (await c.query("SELECT nome, email, role, tenant_id::text AS tenant_id, ativo FROM public.users WHERE id = $1", [uid])).rows[0] ?? null,
    papeis: await papeis(c, uid),
    emailNoAuth: (await c.query("SELECT email FROM auth.users WHERE id = $1", [uid])).rows[0]?.email ?? null,
  });

  const PASSOS: [string, string][] = [
    ["a gravação do cadastro (users)", "NOT (tabela = 'users' AND acao = 'editar')"],
    ["o papel NOVO (user_roles, criar)", "NOT (tabela = 'user_roles' AND acao = 'criar')"],
    ["a REMOÇÃO do papel antigo (user_roles, excluir)", "NOT (tabela = 'user_roles' AND acao = 'excluir')"],
  ];
  for (const [passo, cond] of PASSOS) {
    it(`troca de papel recusada em ${passo}: NADA muda (cadastro, papéis, loja), nenhuma linha de auditoria fica pela metade e o e-mail do Auth volta ao de antes`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c, { alvo: true });
        const antes = await estadoDe(c, ALVO);
        expect(antes.papeis).toEqual(["user"]);
        const total = await n(c, "SELECT 1 FROM public.audit_log");
        await forca(c, cond);
        const m = await msg(roda("admin", "updateUser", TROCA, SUPER));
        expect(m.startsWith("auditoria_obrigatoria: ")).toBe(true); // o texto do banco no COMEÇO (a tela traduz pelo prefixo)
        expect(m).toMatch(/nada foi alterado: o cadastro e o papel continuam como estavam/);
        expect(m).toMatch(/O e-mail e o nome de entrada também voltaram ao que eram/);
        expect(await estadoDe(c, ALVO)).toEqual(antes); // inclusive o e-mail do Auth
        expect(await porClique(c, SV)).toHaveLength(0); // nada de linha solta de uma troca que não aconteceu
        expect(await n(c, "SELECT 1 FROM public.audit_log")).toBe(total);
        // o servidor mexeu no Auth 2x: o e-mail novo e a devolução do antigo
        expect(h.st.authUpdates).toEqual([
          { id: ALVO, email: EMAIL_ALVO },
          { id: ALVO, email: `${ALVO}@teste` },
        ]);
      });
    });
  }

  it("I2 — a recusa do banco E a devolução do e-mail também falham: a mensagem diz qual e-mail vale para entrar e o que fazer; o cadastro não mudou", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      const antes = await estadoDe(c, ALVO);
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'criar')");
      h.st.falhaUpdateUserNaChamada = 2; // a 1ª (e-mail novo) passa; a 2ª (devolver o antigo) falha
      const m = await msg(roda("admin", "updateUser", TROCA, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles")).toBe(true);
      expect(m).toContain(`o login já mudou para o e-mail NOVO (${EMAIL_ALVO})`);
      expect(m).toContain(`não foi possível devolvê-lo ao antigo (falha de teste: o Auth nao devolveu o e-mail)`);
      expect(m).toContain(`a pessoa deve usar o e-mail ${EMAIL_ALVO}, mesmo que a lista mostre ${ALVO}@teste`);
      expect(m).toMatch(/peça a um administrador do sistema para devolver o e-mail do login para/);
      const depois = await estadoDe(c, ALVO);
      expect(depois.users).toEqual(antes.users);
      expect(depois.papeis).toEqual(antes.papeis);
      expect(depois.emailNoAuth).toBe(EMAIL_ALVO); // é este o e-mail que vale para entrar, como a mensagem diz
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

  it("M4 — excluir: só o Auth falha (o banco já apagou tudo): a mensagem diz que o login ficou, qual é (e-mail e id) e quem resolve; nada é dito de 'tentar de novo'", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      h.st.falhaDeleteUser = true;
      const m = await msg(roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV }, SUPER));
      expect(m).toContain("falha de teste: o Auth nao apagou o login");
      expect(m).toContain("o cadastro, o papel e as permissões já foram apagados");
      expect(m).toContain(`o login (${ALVO}@teste) ficou no Auth (id ${ALVO})`);
      expect(m).toContain(`peça a um administrador do sistema para remover o login ${ALVO}`);
      expect(m).toContain('"Tentar de novo" não funciona por aqui');
      // o banco: tudo apagado, com o autor e o clique; o Auth: só o login ficou
      for (const t of ["users", "user_roles", "user_permissions"]) expect(await n(c, `SELECT 1 FROM public.${t} WHERE ${t === "users" ? "id" : "user_id"} = $1`, [ALVO])).toBe(0);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(1);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_permissions:excluir", "user_permissions:excluir", "user_roles:excluir", "users:excluir"]);
      for (const l of ls) expect(l.user_id).toBe(SUPER);
    });
  });

  it("criar usuário com o papel recusado: NADA do cadastro entra; o papel que o Auth gravou sai COM o autor e depois o login; a mensagem diz que o usuário não foi criado", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await forca(c, `NOT (tabela = 'user_roles' AND acao = 'criar' AND descricao LIKE '%"tenant_admin"')`); // o 'user' que o GoTrue grava no createUser passa; o papel do handler não
      const m = await msg(roda("admin", "createTenantUser", { email: "recusa-audg@teste.com", password: "123456", nome: "Recusa", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER));
      expect(m).toBe("auditoria_obrigatoria: user_roles — o usuário não foi criado.");
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'recusa-audg@teste.com'")).toBe(0);
      expect(await n(c, "SELECT 1 FROM public.users WHERE email = 'recusa-audg@teste.com'")).toBe(0); // o cadastro nunca existiu (tudo ou nada)
      // o que sobrou do Auth foi desfeito COM o super admin e o mesmo clique: só o papel 'user' do GoTrue (o `users` nem chegou a entrar)
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["user_roles:excluir"]);
      for (const l of ls) expect(l.user_id).toBe(SUPER);
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND tabela IN ('users','user_roles')")).toBe(0);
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

  it("criar usuário com o papel recusado E o desfazer do papel também: NÃO apaga o login (a cascata dele não teria autor) e diz qual login ficou e quem o remove", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      await forca(c, `NOT (tabela = 'user_roles' AND ((acao = 'criar' AND descricao LIKE '%"tenant_admin"') OR acao = 'excluir'))`);
      const m = await msg(roda("admin", "createTenantUser", { email: "metade-audg@teste.com", password: "123456", nome: "Metade", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER));
      expect(m.startsWith("auditoria_obrigatoria: user_roles — ")).toBe(true);
      expect(m).toMatch(/o papel que o login recebeu ao nascer não pôde ser apagado \(auditoria_obrigatoria: user_roles\)/);
      expect(m).toMatch(/ficou no Auth sem cadastro \(não dá acesso a nada, mas segura o e-mail\): peça a um administrador do sistema para removê-lo/);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'metade-audg@teste.com'")).toBe(1); // o login fica; o cadastro nunca existiu
      expect(await n(c, "SELECT 1 FROM public.users WHERE email = 'metade-audg@teste.com'")).toBe(0);
      expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND tabela = 'users' AND acao = 'excluir'")).toBe(0);
    });
  });
});

// ───────────────────────── 6. a resposta se perde DEPOIS de gravar (gravou e devolveu erro) ─────────────────────────
// Rodada 1 (I1/M6): "deu erro" não quer dizer "não gravou". O servidor relê o que ficou gravado e responde por isso; não desfaz às cegas.
d("6. Gravou e devolveu erro: o servidor relê o estado e responde pelo que ficou — sem desfazer nada", () => {
  const papeis = async (c: Client, uid: string) => (await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [uid])).rows.map((r) => r.role as string).sort();
  const perde = (alvo: string, como: "erro" | "lanca" = "erro", restam = 1) => (h.st.perde = { alvo, como, restam });
  const msg = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as Error | null)?.message ?? "";
  const PEDIDO = { nome: "Alvo AUDG", email: EMAIL_ALVO, tenant_id: T, salvar_id: SV };
  /** O alvo já é admin da loja (cadastro e papel), semeado sem passar pelo servidor. */
  const alvoAdmin = async (c: Client) => {
    await c.query("UPDATE public.users SET role = 'tenant_admin' WHERE id = $1", [ALVO]);
    await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [ALVO]);
    await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')", [ALVO]);
  };

  for (const como of ["erro", "lanca"] as const) {
    const quando = como === "erro" ? "o banco devolve erro (resposta perdida)" : "a conexão cai (exceção de rede)";
    it(`editar — promover (${quando}): o banco gravou → o servidor relê, vê o pedido cumprido e responde ok; e-mail do Auth NÃO é devolvido; a auditoria sai 1× com o autor`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c, { alvo: true });
        perde("rpc:admin_trocar_acesso", como);
        expect(await roda("admin", "updateUser", { ...PEDIDO, user_id: ALVO, role: "tenant_admin" }, SUPER)).toEqual({ ok: true });
        expect(h.st.perde!.restam).toBe(0); // a perda realmente aconteceu
        expect(await papeis(c, ALVO)).toEqual(["tenant_admin"]);
        expect((await um<{ role: string }>(c, "SELECT role FROM public.users WHERE id = $1", [ALVO])).role).toBe("tenant_admin");
        expect(h.st.authUpdates).toEqual([{ id: ALVO, email: EMAIL_ALVO }]); // só a ida: nada devolvido
        const ls = await porClique(c, SV);
        expect(chaves(ls)).toEqual(["user_roles:criar", "user_roles:excluir", "users:editar"]);
        for (const l of ls) expect(l.user_id).toBe(SUPER);
      });
    });

    it(`editar — rebaixar (${quando}): idem; fica 1 papel só e a loja é a pedida`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c, { alvo: true });
        await alvoAdmin(c);
        perde("rpc:admin_trocar_acesso", como);
        expect(await roda("admin", "updateUser", { ...PEDIDO, user_id: ALVO, role: "user", tenant_id: OUTRA_LOJA }, SUPER)).toEqual({ ok: true });
        expect(await papeis(c, ALVO)).toEqual(["user"]);
        expect((await um<{ role: string; t: string }>(c, "SELECT role, tenant_id::text AS t FROM public.users WHERE id = $1", [ALVO]))).toEqual({ role: "user", t: OUTRA_LOJA });
        expect(chaves(await porClique(c, SV))).toEqual(["user_roles:criar", "user_roles:excluir", "users:editar"]);
      });
    });

    it(`criar (${quando}): o banco gravou o cadastro → responde ok com o id e NÃO apaga o login (nem o papel) do Auth`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c);
        perde("rpc:admin_trocar_acesso", como);
        const r = await roda("admin", "createTenantUser", { email: "perdeu-audg@teste.com", password: "123456", nome: "Perdeu", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER);
        expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [r.id])).toBe(1);
        expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1 AND role = 'tenant_admin' AND tenant_id = $2", [r.id, T])).toBe(1);
        expect(await papeis(c, r.id)).toEqual(["tenant_admin"]);
        const ls = await porClique(c, SV);
        expect(chaves(ls)).toEqual(["user_roles:criar", "user_roles:excluir", "users:criar"]);
        for (const l of ls) expect(l.user_id).toBe(SUPER);
        expect(await n(c, "SELECT 1 FROM public.audit_log WHERE tabela = 'users' AND acao = 'excluir' AND registro_id = $1", [r.id])).toBe(0); // nada foi apagado às cegas
      });
    });
  }

  it("criar o usuário da LOJA (createStoreUser) com a resposta perdida: mesmo caminho — responde ok, o login fica, o autor é o admin da loja", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c);
      perde("rpc:admin_trocar_acesso");
      const r = await roda("tenant", "createStoreUser", { nome: "Da Loja Perdeu", email: "lojaperdeu-audg@teste.com", password: "123456", salvar_id: SV }, ADMIN);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [r.id])).toBe(1);
      expect(await papeis(c, r.id)).toEqual(["user"]);
      const ls = await porClique(c, SV);
      expect(chaves(ls)).toEqual(["users:criar"]);
      expect(ls[0].user_id).toBe(ADMIN);
    });
  });

  // as duas telas que apagam usuário: o super admin (Gerenciar usuários) e o admin da loja (Usuários da loja)
  const EXCLUSORES = [
    { arq: "admin" as const, nome: "deleteUser", autor: SUPER },
    { arq: "tenant" as const, nome: "deleteStoreUser", autor: ADMIN },
  ];
  for (const { arq, nome, autor } of EXCLUSORES) {
    it(`apagar — ${nome} (a resposta do \`users\` se perde DEPOIS de apagar): o servidor relê, vê que a pessoa já saiu e termina (apaga o login); não pede "tentar de novo", que a lista nem deixaria`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c, { alvo: true });
        perde("users:delete");
        expect(await roda(arq, nome, { user_id: ALVO, salvar_id: SV }, autor)).toEqual({ ok: true });
        expect(h.st.perde!.restam).toBe(0); // a perda aconteceu
        for (const t of ["users", "user_roles", "user_permissions"]) expect(await n(c, `SELECT 1 FROM public.${t} WHERE ${t === "users" ? "id" : "user_id"} = $1`, [ALVO])).toBe(0);
        expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(0); // o login saiu por último
        const ls = await porClique(c, SV);
        expect(chaves(ls)).toEqual(["user_permissions:excluir", "user_permissions:excluir", "user_roles:excluir", "users:excluir"]);
        for (const l of ls) expect(l.user_id).toBe(autor);
        expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND registro_id = $1", [ALVO])).toBe(0);
      });
    });

    it(`apagar — ${nome} (a resposta do \`user_roles\` se perde): 'tente de novo' — e a repetição TERMINA (o cadastro ainda está na lista); nada fica sem autor`, async () => {
      await withTx(async (c) => {
        await preparaComAuditoria(c, { alvo: true });
        perde("user_roles:delete");
        const m = await msg(roda(arq, nome, { user_id: ALVO, salvar_id: SV }, autor));
        expect(m).toMatch(/a resposta do banco se perdeu .*o usuário não foi excluído por completo; tente de novo/);
        expect(await n(c, "SELECT 1 FROM public.user_roles WHERE user_id = $1", [ALVO])).toBe(0); // o banco apagou
        expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1", [ALVO])).toBe(1); // e parou ali: o cadastro e o login continuam
        expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(1);
        expect(await roda(arq, nome, { user_id: ALVO, salvar_id: SV }, autor)).toEqual({ ok: true }); // tentar de novo funciona
        expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(0);
        expect(await n(c, "SELECT 1 FROM public.audit_log WHERE origem = 'sistema' AND acao = 'excluir' AND registro_id = $1", [ALVO])).toBe(0);
        const fora = (await c.query(`SELECT tabela, acao FROM public.audit_log WHERE salvar_id = $1 AND (user_id IS DISTINCT FROM $2 OR origem <> 'pessoa')`, [SV, autor])).rows;
        expect(fora).toEqual([]);
      });
    });
  }
});

// ───────────────────────── 7. M3: a saída para excluir um super admin funciona de verdade ─────────────────────────
d("7. Super admin não se exclui direto: trocar o papel para Usuário (Editar) e só depois excluir — o caminho que a mensagem manda", () => {
  it("deleteUser recusa e diz o caminho; updateUser rebaixa (1 papel, loja pedida); deleteUser então exclui, tudo com o autor", async () => {
    await withTx(async (c) => {
      await preparaComAuditoria(c, { alvo: true });
      // o alvo vira super admin global (semeado calado: sem gatilhos)
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("UPDATE public.users SET role = 'super_admin', tenant_id = NULL WHERE id = $1", [ALVO]);
      await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [ALVO]);
      await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin')", [ALVO]);
      await c.query("SET LOCAL session_replication_role = origin");

      const m = ((await roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV }, SUPER).then(() => null, (e) => e)) as Error).message;
      expect(m).toBe("Não é permitido excluir um super_admin. Para excluí-lo, primeiro troque o papel dele para Usuário (Editar) e só depois exclua.");
      expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1", [ALVO])).toBe(1); // nada foi apagado

      const SV2 = UID(691);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo AUDG", email: EMAIL_ALVO, tenant_id: T, role: "user", salvar_id: SV2 }, SUPER);
      expect((await um<{ role: string; t: string }>(c, "SELECT role, tenant_id::text AS t FROM public.users WHERE id = $1", [ALVO]))).toEqual({ role: "user", t: T });
      expect((await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [ALVO])).rows).toEqual([{ role: "user" }]);

      const SV3 = UID(692);
      expect(await roda("admin", "deleteUser", { user_id: ALVO, salvar_id: SV3 }, SUPER)).toEqual({ ok: true });
      for (const t of ["users", "user_roles", "user_permissions"]) expect(await n(c, `SELECT 1 FROM public.${t} WHERE ${t === "users" ? "id" : "user_id"} = $1`, [ALVO])).toBe(0);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE id = $1", [ALVO])).toBe(0);
      for (const sv of [SV2, SV3]) for (const l of await porClique(c, sv)) expect(l.user_id).toBe(SUPER);
    });
  });
});

// ───────────────────────── 4. bancos mais antigos (o site novo sobe antes da chave ser ligada) ─────────────────────────
// O site novo EXIGE a função `admin_trocar_acesso` (680000); a 680000 não depende da base de auditoria (610000+). Estes casos aplicam a 680000 e
// deixam a base de auditoria no estado antigo: o cabeçalho a mais é ignorado e as telas funcionam igual. O último caso é o site novo SEM a 680000.
d("4. Site novo com banco mais antigo: o cabeçalho a mais é ignorado e as telas funcionam igual", () => {
  it("banco ANTES da 620000 (610000 viva): criar, editar, desativar, trocar de loja, SAIR da loja, trocar a senha e excluir funcionam; o autor é só o que o fn_audit antigo sabe", async () => {
    await withTx(async (c) => {
      h.st.c = c;
      await voltaAudgSePreciso(c);
      await aplicaAudg(c, "610000", { pular600: true });
      await aplica680(c);
      await semeia(c, { alvo: true });
      await roda("admin", "createTenantUser", { email: "ant@teste.com", password: "123456", nome: "Ant", tenant_id: T, role: "user", salvar_id: SV }, SUPER);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo 3", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin" }, SUPER);
      expect((await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [ALVO])).rows).toEqual([{ role: "tenant_admin" }]);
      await roda("admin", "toggleUserAtivo", { user_id: ALVO, ativo: false }, SUPER);
      expect(await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA }, SUPER)).toEqual({ ok: true }); // `_audit_acao` existe (610000), só grava sem o autor novo
      expect(await roda("admin", "setActiveTenant", { tenant_id: null }, SUPER)).toEqual({ ok: true }); // "Saiu"
      expect((await um<{ t: string | null }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBeNull();
      expect(await roda("admin", "resetUserPassword", { user_id: ALVO, new_password: "senha-antiga-9" }, SUPER)).toEqual({ ok: true });
      await roda("admin", "deleteUser", { user_id: ALVO }, SUPER);
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.users WHERE id = $1", [ALVO])).n).toBe("0");
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE tabela = 'users'")).n).not.toBe("0");
    });
  });

  it("banco ANTES da 610000 (sem `_audit_acao` nem colunas novas): tudo funciona (inclusive trocar a senha e sair da loja); as frases 'Entrou/Saiu/Trocou a senha' são puladas sem derrubar a ação", async () => {
    await withTx(async (c) => {
      h.st.c = c;
      await dropAudgSePreciso(c);
      expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL AS ok")).ok).toBe(true);
      await aplica680(c);
      await semeia(c, { alvo: true });
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await roda("admin", "setActiveTenant", { tenant_id: OUTRA_LOJA, salvar_id: SV }, SUPER)).toEqual({ ok: true });
      expect((await um<{ t: string }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBe(OUTRA_LOJA);
      expect(log.mock.calls.map((x) => String(x[1] ?? x[0])).join(" ")).toMatch(/_audit_acao|does not exist/);
      expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
      expect(await roda("admin", "setActiveTenant", { tenant_id: null, salvar_id: SV }, SUPER)).toEqual({ ok: true }); // "Saiu": a frase é pulada, a saída vale
      expect((await um<{ t: string | null }>(c, "SELECT tenant_id::text AS t FROM public.users WHERE id = $1", [SUPER])).t).toBeNull();
      expect(await roda("admin", "resetUserPassword", { user_id: ALVO, new_password: "senha-antiga-9", salvar_id: SV }, SUPER)).toEqual({ ok: true });
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/senha-antiga/);
      await roda("admin", "createTenantUser", { email: "ant2@teste.com", password: "123456", nome: "Ant 2", tenant_id: T, role: "tenant_admin" }, SUPER);
      await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo 4", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin" }, SUPER);
      await roda("admin", "deleteUser", { user_id: ALVO }, SUPER);
      // sem a base de auditoria não há `audit_falhas`: a recusa do registro nem existe, e nada dá erro por causa disso
      expect(await n(c, "SELECT 1 FROM public.users WHERE id = $1", [ALVO])).toBe(0);
    });
  });

  it("site novo SEM a 680000 (o banco ainda não recebeu a função): criar e editar dizem `acesso_funcao_ausente` e o que ficou; nada é gravado pela metade e o e-mail do Auth volta", async () => {
    await withTx(async (c) => {
      h.st.c = c;
      await voltaAudgSePreciso(c);
      await aplicaAudg(c, "620000", { pular600: true });
      await semeia(c, { alvo: true });
      expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)') IS NULL AS ok")).ok).toBe(true);

      // criar: o login nasce, o cadastro não grava → o servidor desfaz o login (e o papel do Auth, com autor) e diz o que falta
      const m1 = ((await roda("admin", "createTenantUser", { email: "semfuncao-audg@teste.com", password: "123456", nome: "Sem função", tenant_id: T, role: "tenant_admin", salvar_id: SV }, SUPER).then(() => null, (e) => e)) as Error).message;
      expect(m1.startsWith("acesso_funcao_ausente: ")).toBe(true);
      expect(m1).toMatch(/avise o suporte: a atualização do banco está pendente/);
      expect(m1).toMatch(/o usuário não foi criado\.$/);
      expect(await n(c, "SELECT 1 FROM auth.users WHERE email = 'semfuncao-audg@teste.com'")).toBe(0);
      expect(await n(c, "SELECT 1 FROM public.users WHERE email = 'semfuncao-audg@teste.com'")).toBe(0);

      // editar: nada muda no banco e o e-mail do Auth volta ao de antes
      const antes = (await um<{ role: string; email: string }>(c, "SELECT role, email FROM public.users WHERE id = $1", [ALVO]));
      const m2 = ((await roda("admin", "updateUser", { user_id: ALVO, nome: "Alvo AUDG", email: EMAIL_ALVO, tenant_id: T, role: "tenant_admin", salvar_id: UID(691) }, SUPER).then(() => null, (e) => e)) as Error).message;
      expect(m2.startsWith("acesso_funcao_ausente: ")).toBe(true);
      expect(m2).toMatch(/nada foi alterado/);
      expect(m2).toMatch(/avise o suporte: a atualização do banco está pendente/);
      expect(await um(c, "SELECT role, email FROM public.users WHERE id = $1", [ALVO])).toEqual(antes);
      expect((await um<{ email: string }>(c, "SELECT email FROM auth.users WHERE id = $1", [ALVO])).email).toBe(`${ALVO}@teste`);
      expect((await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1", [ALVO])).rows).toEqual([{ role: "user" }]);
    });
  });
});
