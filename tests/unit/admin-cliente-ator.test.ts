/**
 * Auditoria global — Task 6 (Deploy B, plano A): as funções do servidor que mexem em usuário, papel e permissão
 * (`admin.functions.ts`, `tenant-admin.functions.ts`) gravam com um cliente de serviço que carrega QUEM fez
 * (`x-sistrama-ator`) e QUAL clique (`x-sistrama-salvar`). O banco só confia nesses cabeçalhos quando a chave é a de serviço
 * (`_audit_autor`, migration 610000); aqui se prova o lado do site, sem banco:
 *   A. `salvar-id.ts` (uuid válido do navegador passa; lixo vira um uuid novo do servidor)
 *   B. `supabaseAdminComo` (fábrica: 1 cliente por chamada, os 2 cabeçalhos, sem estado global, sem chave em cabeçalho/log)
 *   C. anti-drift por texto (nenhum `supabaseAdmin` solto nos 2 arquivos; o autor SEMPRE é `context.userId`)
 *   D. cada handler de verdade (createServerFn capturado): autor = quem está logado, nunca o que o navegador mandou;
 *      um clique = um salvar_id, mesmo com várias gravações; duas pessoas ao mesmo tempo não se misturam.
 * O lado do banco (autor e grupo gravados em `audit_log`) está em tests/integration/audg-servidor.test.ts.
 *
 * RODADA 1 (achados I1, I2, M1–M5 da revisão): criar e editar usuário/papel/loja passam por UMA função do banco (`admin_trocar_acesso`,
 * migration 20261231680000: trava a pessoa e grava cadastro + papel numa transação só). Aqui o banco é um fake COM ESTADO (`h.acesso`):
 *   E1. editar: caminho feliz; recusa → e-mail do Auth devolvido (e, se nem isso der, a mensagem diz qual e-mail vale); "gravou e devolveu
 *       erro" (resposta perdida) = sucesso, SEM desfazer; releitura falhando = nada é desfeito; função ausente (banco sem a 680000);
 *   E2. criar: o cadastro e o papel juntos; só desfaz o login quando o cadastro NÃO foi gravado; M3 (a saída do super admin criado errado);
 *   E3. excluir: M4 (só o Auth falhou: a mensagem diz qual login ficou e quem resolve);
 *   F.  M5 (a recusa do registro da senha chega a `audit_falhas`) e as ações nomeadas ("Saiu da loja", "Trocou a senha").
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";

const UA = "a0d80000-0000-4000-8000-000000000001"; // quem está logado (super admin A)
const UB = "a0d80000-0000-4000-8000-000000000002"; // outra pessoa logada ao mesmo tempo
const ALVO = "a0d80000-0000-4000-8000-000000000003";
const LOJA = "a0d80000-0000-4000-8000-0000000000a1";
const SV = "a0d80000-0000-4000-8000-000000000090";
const FALSO = "a0d80000-0000-4000-8000-0000000000ff"; // o que um navegador malicioso tentaria mandar como "autor"
const CHAVE = "chave-de-servico-SECRETA-123";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const h = vi.hoisted(() => ({
  clientes: [] as { url: string; chave: string; opts: any; chamadas: string[]; rpcs: { nome: string; args: any }[]; envios: { op: string; tab: string; arg: any }[]; authArgs: { nome: string; args: any }[] }[],
  // O que falha: "insert:users" | "update:users" | "auth:updateUserById" …; "op:tabela@2" = só a 2ª vez que acontece; lista = várias.
  falha: null as string | string[] | null,
  erroMsg: "falha de teste", // texto do erro devolvido pelo banco (ex.: "auditoria_obrigatoria: user_roles")
  rpcErro: null as { message: string; code?: string } | null,
  rpcLanca: false, // o `rpc` levanta exceção (rede caída) em vez de devolver { error }
  linhaUnica: null as any, // troca a linha que `.maybeSingle()` devolve (ex.: { tenant_id: null } = a pessoa não estava em loja nenhuma)
  espera: 0, // ms que `auth.admin.*` espera (para as chamadas de 2 pessoas se entrelaçarem)
  // O ACESSO da pessoa mexida (users + papéis) como o banco o guarda; a função `admin_trocar_acesso` muda isto de verdade (tudo ou nada).
  acesso: { users: null as null | { nome: string; email: string; role: string; tenant_id: string | null }, papeis: [] as string[] },
  // Como a função `admin_trocar_acesso` se comporta: ok | recusa (nada gravado) | grava_e_erro / grava_e_lanca (gravou e a resposta se perdeu) | lanca (rede, nada gravado) | ausente (banco sem a migration)
  rpcAcesso: "ok" as "ok" | "recusa" | "grava_e_erro" | "grava_e_lanca" | "lanca" | "ausente",
  aoRecusar: null as null | (() => void), // o que "outra pessoa" muda no banco no instante da recusa (estado fica diferente do de antes)
  apagouMesmoAssim: null as null | string, // `delete:users`: o banco APAGOU o cadastro mas devolveu erro (a resposta se perdeu)
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, chave: string, opts: any) => {
    const entrada = { url, chave, opts, chamadas: [] as string[], rpcs: [] as { nome: string; args: any }[], envios: [] as { op: string; tab: string; arg: any }[], authArgs: [] as { nome: string; args: any }[] };
    h.clientes.push(entrada);
    const vez: Record<string, number> = {};
    const deveFalhar = (chave: string) => {
      vez[chave] = (vez[chave] ?? 0) + 1;
      const lista = h.falha == null ? [] : Array.isArray(h.falha) ? h.falha : [h.falha];
      return lista.some((f) => f === chave || f === `${chave}@${vez[chave]}`);
    };
    const dorme = () => (h.espera ? new Promise((r) => setTimeout(r, h.espera)) : Promise.resolve());
    const from = (tab: string) => {
      const st = { op: "select", single: false, arg: undefined as any };
      const b: any = {
        select: () => b,
        insert: (a: any) => ((st.op = "insert"), (st.arg = a), b),
        update: (a: any) => ((st.op = "update"), (st.arg = a), b),
        delete: () => ((st.op = "delete"), b),
        eq: () => b,
        maybeSingle: () => ((st.single = true), b),
        then: (res: any, rej: any) => {
          entrada.chamadas.push(`${st.op}:${tab}`);
          entrada.envios.push({ op: st.op, tab, arg: st.arg });
          if (deveFalhar(`${st.op}:${tab}`)) {
            if (h.apagouMesmoAssim === `${st.op}:${tab}` && tab === "users") h.acesso.users = null; // gravou e devolveu erro
            return Promise.resolve({ data: null, error: { message: h.erroMsg } }).then(res, rej);
          }
          let data: any = null;
          if (st.op === "select") {
            if (st.single) data = h.linhaUnica ?? (tab === "users" ? h.acesso.users : { role: "user", tenant_id: LOJA, nome: "Loja X" });
            else if (tab === "user_roles") data = h.acesso.papeis.map((role, i) => ({ id: `r${i}`, role }));
            else data = [{ id: ALVO, role: "user" }];
          }
          return Promise.resolve({ data, error: null }).then(res, rej);
        },
      };
      return b;
    };
    const auth = (nome: string, extra: any = {}) => async (...args: any[]) => {
      entrada.chamadas.push(`auth:${nome}`);
      entrada.authArgs.push({ nome, args });
      await dorme();
      if (deveFalhar(`auth:${nome}`)) return { data: null, error: { message: h.erroMsg } };
      return { data: { user: { id: ALVO } }, error: null, ...extra };
    };
    return {
      from,
      rpc: async (nome: string, args: any) => {
        entrada.chamadas.push(`rpc:${nome}`);
        entrada.rpcs.push({ nome, args });
        if (nome === "admin_trocar_acesso") {
          const grava = () => {
            h.acesso.users = { nome: args._nome, email: args._email, role: args._role, tenant_id: args._role === "super_admin" ? null : args._tenant_id };
            h.acesso.papeis = [args._role];
          };
          const modo = h.rpcAcesso;
          if (modo === "ok") {
            grava();
            return { data: { ok: true }, error: null };
          }
          if (modo === "grava_e_erro") {
            grava();
            return { data: null, error: { message: h.erroMsg, code: "P0001" } };
          }
          if (modo === "grava_e_lanca") {
            grava();
            throw new Error("fetch failed");
          }
          if (modo === "lanca") throw new Error("fetch failed");
          if (modo === "ausente") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_trocar_acesso(_criar, _email, _nome, _role, _tenant_id, _user_id) in the schema cache" } };
          h.aoRecusar?.();
          return { data: null, error: { message: h.erroMsg, code: "P0001" } };
        }
        if (h.rpcLanca) throw new Error("rede caída no registro");
        return { data: null, error: h.rpcErro };
      },
      auth: { admin: { createUser: auth("createUser"), updateUserById: auth("updateUserById"), deleteUser: auth("deleteUser") } },
    };
  },
}));

// createServerFn de mentira: guarda o validador e o handler para o teste chamar o corpo de verdade.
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

const ler = (p: string) => readFileSync(p, "utf8");
const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const ARQ_ADMIN = "src/lib/admin.functions.ts";
const ARQ_TENANT = "src/lib/tenant-admin.functions.ts";

beforeEach(() => {
  vi.resetModules();
  h.clientes.length = 0;
  h.falha = null;
  h.erroMsg = "falha de teste";
  h.rpcErro = null;
  h.rpcLanca = false;
  h.linhaUnica = null;
  h.apagouMesmoAssim = null;
  h.espera = 0;
  h.rpcAcesso = "ok";
  h.aoRecusar = null;
  // a pessoa mexida: usuário comum da loja, 1 papel (o que a maioria dos testes espera)
  h.acesso = { users: { nome: "Loja X", email: "antigo@x.com", role: "user", tenant_id: LOJA }, papeis: ["user"] };
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", CHAVE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ───────────────────────────── A. salvar-id.ts ─────────────────────────────
describe("A. salvar-id.ts — uuid do clique", () => {
  it("uuid válido do navegador é aceito (e padronizado em minúsculas)", async () => {
    const { salvarIdOuNovo, ehUuid } = await import("@/lib/salvar-id");
    expect(ehUuid(SV)).toBe(true);
    expect(salvarIdOuNovo(SV)).toBe(SV);
    expect(salvarIdOuNovo(SV.toUpperCase())).toBe(SV);
  });
  it.each([undefined, null, "", "lixo", 123, {}, [], `${SV}\r\nX-Evil: 1`, ` ${SV}`, `${SV}x`, SV.slice(1), "{" + SV + "}", SV.replace(/-/g, "")])(
    "valor inválido (%j) vira um uuid NOVO do servidor",
    async (v) => {
      const { salvarIdOuNovo, ehUuid } = await import("@/lib/salvar-id");
      expect(ehUuid(v)).toBe(false);
      const r = salvarIdOuNovo(v);
      expect(r).toMatch(UUID);
      expect(r).not.toBe(v);
    },
  );
  it("cada chamada sem valor gera um id diferente", async () => {
    const { salvarIdOuNovo } = await import("@/lib/salvar-id");
    const ids = new Set(Array.from({ length: 50 }, () => salvarIdOuNovo(undefined)));
    expect(ids.size).toBe(50);
  });
  it("o campo do validador (zod) aceita QUALQUER coisa e nunca recusa a chamada", async () => {
    const { salvarIdSchema } = await import("@/lib/salvar-id");
    for (const v of [undefined, SV, "lixo", 7, null, {}]) expect(salvarIdSchema.safeParse(v).success).toBe(true);
  });
  it("o arquivo vai para o navegador: nada de servidor dentro", () => {
    const t = semComentarios(ler("src/lib/salvar-id.ts"));
    expect(t).not.toMatch(/client\.server|process\.env|from\s+["']node:|SERVICE_ROLE/);
  });
});

// ───────────────────────────── B. a fábrica ─────────────────────────────
describe("B. supabaseAdminComo — 1 cliente por chamada, com os 2 cabeçalhos", () => {
  it("manda x-sistrama-ator e x-sistrama-salvar; a chave só vai no 2º argumento do createClient", async () => {
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    supabaseAdminComo(UA, SV);
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0];
    expect(c.opts.global.headers).toEqual({ "x-sistrama-ator": UA, "x-sistrama-salvar": SV });
    expect(c.chave).toBe(CHAVE);
    expect(JSON.stringify(c.opts)).not.toContain(CHAVE);
    expect(c.opts.auth).toMatchObject({ persistSession: false, autoRefreshToken: false });
  });
  it("salvar_id ausente ou inválido: o servidor gera um uuid; válido do navegador é respeitado", async () => {
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    supabaseAdminComo(UA, undefined);
    supabaseAdminComo(UA, "lixo");
    supabaseAdminComo(UA, `${SV}\r\nX-Evil: 1`);
    supabaseAdminComo(UA, SV);
    const salvar = h.clientes.map((c) => c.opts.global.headers["x-sistrama-salvar"]);
    expect(salvar[0]).toMatch(UUID);
    expect(salvar[1]).toMatch(UUID);
    expect(salvar[2]).toMatch(UUID);
    expect(new Set(salvar.slice(0, 3)).size).toBe(3);
    expect(salvar[3]).toBe(SV);
  });
  it("autor que não é uuid: recusa (nada é gravado como 'alguém') e não cria cliente", async () => {
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    for (const ruim of ["", "lixo", undefined as any, null as any, `${UA}\r\nX: 1`]) {
      expect(() => supabaseAdminComo(ruim, SV)).toThrow(/autor/i);
    }
    expect(h.clientes).toHaveLength(0);
  });
  it("sem estado global: duas pessoas, dois clientes, cabeçalhos próprios e o 1º não muda depois do 2º", async () => {
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    supabaseAdminComo(UA, SV);
    supabaseAdminComo(UB, undefined);
    expect(h.clientes).toHaveLength(2);
    expect(h.clientes[0].opts.global.headers["x-sistrama-ator"]).toBe(UA);
    expect(h.clientes[0].opts.global.headers["x-sistrama-salvar"]).toBe(SV);
    expect(h.clientes[1].opts.global.headers["x-sistrama-ator"]).toBe(UB);
    expect(h.clientes[0].opts.global.headers).not.toBe(h.clientes[1].opts.global.headers);
  });
  it("o cliente antigo (supabaseAdmin) continua igual: 1 só, SEM cabeçalho de autor (rota da Integração/fotos)", async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    void (supabaseAdmin as any).auth;
    void (supabaseAdmin as any).rpc;
    expect(h.clientes).toHaveLength(1);
    expect(h.clientes[0].opts.global?.headers?.["x-sistrama-ator"]).toBeUndefined();
    expect(h.clientes[0].opts.global?.headers?.["x-sistrama-salvar"]).toBeUndefined();
  });
  it("falta de variável: o erro nomeia a variável e NUNCA mostra o valor da chave (nem no log)", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    let msg = "";
    try {
      supabaseAdminComo(UA, SV);
    } catch (e: any) {
      msg = String(e.message);
    }
    expect(msg).toMatch(/SUPABASE_URL/);
    expect(msg).not.toContain(CHAVE);
    expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
  });
});

// ───────────────────────────── C. anti-drift por texto ─────────────────────────────
describe("C. anti-drift — nenhuma gravação do servidor escapa do cliente com autor", () => {
  const arquivos = [ARQ_ADMIN, ARQ_TENANT];

  it.each(arquivos)("%s: o nome `supabaseAdmin` (cliente SEM autor) não aparece (fora de comentário)", (arq) => {
    expect(semComentarios(ler(arq))).not.toMatch(/\bsupabaseAdmin\b/);
  });

  it.each(arquivos)("%s: nenhum .from(...).insert/update/delete/upsert que não seja do cliente `db` (o com autor)", (arq) => {
    const t = semComentarios(ler(arq));
    const escritas = t.split(";").filter((s) => /\.from\(/.test(s) && /\.(insert|update|delete|upsert)\(/.test(s));
    // o admin ainda grava direto (ativar/desativar, loja ativa); o do admin da loja só grava pelo servidor (função do banco + excluir), então pode não ter nenhuma
    if (arq === ARQ_ADMIN) expect(escritas.length).toBeGreaterThan(0);
    for (const s of escritas) {
      expect(s, s.trim().slice(0, 120)).toMatch(/\bdb\s*\.from\(/);
      expect(s, s.trim().slice(0, 120)).not.toMatch(/\bsupabase\s*\.from\(|context\.supabase/);
    }
  });

  it.each(arquivos)("%s: só import DINÂMICO do client.server (arquivo de função vai para o pacote do navegador)", (arq) => {
    const t = semComentarios(ler(arq));
    expect(t).not.toMatch(/^\s*import[^;]*client\.server/m);
    expect(t).toMatch(/await import\("@\/integrations\/supabase\/client\.server"\)/);
  });

  it.each(arquivos)("%s: o autor é SEMPRE context.userId e o clique é data.salvar_id; no máximo 1 cliente por handler", (arq) => {
    const t = semComentarios(ler(arq));
    const chamadas = [...t.matchAll(/supabaseAdminComo\(([^)]*)\)/g)].map((m) => m[1].split(",").map((x) => x.trim()));
    expect(chamadas.length).toBeGreaterThan(0);
    for (const [autor, clique, resto] of chamadas) {
      expect(autor).toBe("context.userId");
      expect(clique).toBe("data.salvar_id");
      expect(resto).toBeUndefined();
    }
    const handlers = t.split(/export const \w+ = createServerFn/).slice(1);
    expect(handlers.length).toBeGreaterThan(0);
    for (const corpo of handlers) {
      expect([...corpo.matchAll(/supabaseAdminComo\(/g)].length).toBeLessThanOrEqual(1);
      if (/\bdb\s*\./.test(corpo)) expect(corpo).toMatch(/const db = supabaseAdminComo\(/);
    }
  });

  it.each(arquivos)("%s: nenhum validador aceita um 'autor' vindo do navegador; só salvar_id (opcional e frouxo)", (arq) => {
    const t = semComentarios(ler(arq));
    expect(t).not.toMatch(/\b(ator|autor|actor|author|ator_id|autor_id|x-sistrama[\w-]*)\s*:\s*z\./i);
    const comClique = [...t.matchAll(/salvar_id\s*:\s*([\w.()]+)/g)].map((m) => m[1].trim());
    expect(comClique.length).toBeGreaterThan(0);
    for (const v of comClique) expect(v).toBe("salvarIdSchema");
  });

  it("o papel só muda pela função do banco: NADA em src/ grava (insert/update/upsert) em user_roles, nem grava `role` em users", () => {
    const achados: string[] = [];
    const visita = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const caminho = `${dir}/${f}`;
        if (statSync(caminho).isDirectory()) visita(caminho);
        else if (/\.(ts|tsx)$/.test(f) && !caminho.endsWith("supabase/types.ts")) {
          for (const stm of semComentarios(ler(caminho)).split(";")) {
            if (/from\(\s*["']user_roles["']\s*\)/.test(stm) && /\.(insert|update|upsert)\(/.test(stm)) achados.push(`${caminho}: user_roles → ${stm.trim().slice(0, 80)}`);
            if (/from\(\s*["']users["']\s*\)/.test(stm) && /\.(insert|update|upsert)\(\s*[\w.]*\{[^}]*\brole\b/.test(stm)) achados.push(`${caminho}: users.role → ${stm.trim().slice(0, 80)}`);
          }
        }
      }
    };
    visita("src");
    expect(achados).toEqual([]);
  });

  it.each(arquivos)("%s: não chama a função do banco direto (só por trocarAcesso) nem os helpers antigos de papel em passos", (arq) => {
    const t = semComentarios(ler(arq));
    expect(t).not.toMatch(/admin_trocar_acesso/);
    expect(t).not.toMatch(/garantirPapelUnico|desfazerUsuarioCriado|ErroDePapel/);
  });

  it("client.server.ts: a função do banco é chamada num lugar só, com a loja já normalizada e o `_criar` explícito", () => {
    const t = semComentarios(ler("src/integrations/supabase/client.server.ts"));
    expect([...t.matchAll(/rpc\('admin_trocar_acesso'/g)]).toHaveLength(1);
    expect(t).toMatch(/_tenant_id: tenantDoPapel\(p\.role, p\.tenantId\)/);
    expect(t).toMatch(/_criar: !!o\.criar/);
    expect(t).not.toMatch(/garantirPapelUnico|ErroDePapel/);
  });

  it("client.server.ts: os 2 cabeçalhos, a fábrica exportada e nenhuma variável de módulo com cabeçalho de pessoa", () => {
    const t = semComentarios(ler("src/integrations/supabase/client.server.ts"));
    expect(t).toMatch(/x-sistrama-ator/);
    expect(t).toMatch(/x-sistrama-salvar/);
    expect(t).toMatch(/export function supabaseAdminComo\(/);
    // única variável mutável de módulo é o singleton antigo
    expect([...t.matchAll(/^let\s+(\w+)/gm)].map((m) => m[1])).toEqual(["_supabaseAdmin"]);
    // a chave nunca entra em log nem em cabeçalho
    expect(t).not.toMatch(/console\.\w+\([^)]*SERVICE_ROLE_KEY/);
    expect(t).not.toMatch(/headers[^;]*SERVICE_ROLE_KEY/);
  });
});

// ───────────────────────────── D. os handlers de verdade ─────────────────────────────
type Fn = { __handler: (a: any) => Promise<any>; __validator: any };
const ctxDe = (userId: string) => {
  const q: any = {
    select: () => q,
    eq: () => q,
    maybeSingle: () => Promise.resolve({ data: { role: "super_admin", tenant_id: LOJA }, error: null }),
    then: (res: any, rej: any) => Promise.resolve({ data: { role: "super_admin", tenant_id: LOJA }, error: null }).then(res, rej),
  };
  return { supabase: { from: () => q, rpc: async () => ({ error: null }) }, userId, claims: {} };
};
async function roda(mod: Record<string, any>, nome: string, data: any, userId = UA) {
  const fn = mod[nome] as Fn;
  const dado = fn.__validator ? fn.__validator.parse(data) : data;
  return fn.__handler({ data: dado, context: ctxDe(userId) });
}
const clientesDoClique = () => h.clientes.map((c) => c.opts.global?.headers ?? {});

const CASOS: { arq: string; nome: string; data: any; grava: string[] }[] = [
  { arq: "admin", nome: "createTenantUser", data: { email: "novo@x.com", password: "123456", nome: "Novo", tenant_id: LOJA, role: "tenant_admin" }, grava: ["auth:createUser", "rpc:admin_trocar_acesso"] },
  { arq: "admin", nome: "updateUser", data: { user_id: ALVO, nome: "Novo", email: "novo@x.com", tenant_id: LOJA, role: "tenant_admin" }, grava: ["select:users", "select:user_roles", "auth:updateUserById", "rpc:admin_trocar_acesso"] },
  { arq: "admin", nome: "deleteUser", data: { user_id: ALVO }, grava: ["select:users", "delete:user_permissions", "delete:user_roles", "delete:users", "auth:deleteUser"] },
  { arq: "admin", nome: "excluirLoja", data: { tenant_id: LOJA }, grava: ["select:users", "auth:deleteUser"] },
  { arq: "admin", nome: "resetUserPassword", data: { user_id: ALVO, new_password: "abcdef" }, grava: ["auth:updateUserById"] },
  { arq: "admin", nome: "toggleUserAtivo", data: { user_id: ALVO, ativo: false }, grava: ["update:users", "auth:updateUserById"] },
  { arq: "admin", nome: "setActiveTenant", data: { tenant_id: LOJA }, grava: ["update:users", "rpc:_audit_acao"] },
  { arq: "tenant", nome: "createStoreUser", data: { nome: "Novo", email: "novo@x.com", password: "123456" }, grava: ["auth:createUser", "rpc:admin_trocar_acesso"] },
  { arq: "tenant", nome: "deleteStoreUser", data: { user_id: ALVO }, grava: ["select:users", "delete:user_permissions", "delete:user_roles", "delete:users", "auth:deleteUser"] },
];
const modulo = async (arq: string) => (arq === "admin" ? await import("@/lib/admin.functions") : await import("@/lib/tenant-admin.functions"));

describe.each(CASOS)("D. $nome", ({ arq, nome, data, grava }) => {
  it("1 cliente só; as gravações esperadas passam todas por ele", async () => {
    const mod = await modulo(arq);
    await roda(mod, nome, data);
    expect(h.clientes).toHaveLength(1);
    const feitas = h.clientes[0].chamadas;
    for (const g of grava) expect(feitas, `faltou ${g}`).toContain(g);
  });

  it("o autor é quem está logado, mesmo que o navegador mande outro (user_id, ator, autor, x-sistrama-ator)", async () => {
    const mod = await modulo(arq);
    await roda(mod, nome, { ...data, ator: FALSO, autor: FALSO, "x-sistrama-ator": FALSO, actor: FALSO });
    for (const hd of clientesDoClique()) {
      expect(hd["x-sistrama-ator"]).toBe(UA);
      expect(JSON.stringify(hd)).not.toContain(FALSO);
    }
    expect(h.clientes.length).toBeGreaterThan(0);
  });

  it("salvar_id: o uuid válido do navegador vale; lixo vira uuid novo do servidor; cada clique tem o seu", async () => {
    const mod = await modulo(arq);
    await roda(mod, nome, { ...data, salvar_id: SV });
    expect(clientesDoClique().map((x) => x["x-sistrama-salvar"])).toEqual([SV]);
    h.clientes.length = 0;
    await roda(mod, nome, { ...data, salvar_id: "lixo" });
    await roda(mod, nome, { ...data });
    const ids = clientesDoClique().map((x) => x["x-sistrama-salvar"]);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(ids[0]).not.toBe("lixo");
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("a chave de serviço não aparece em cabeçalho nem em log", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "info")].map((s) => s.mockImplementation(() => {}));
    const mod = await modulo(arq);
    await roda(mod, nome, data);
    expect(JSON.stringify(clientesDoClique())).not.toContain(CHAVE);
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toContain(CHAVE);
  });
});

describe("D. duas pessoas ao mesmo tempo (o Worker atende várias)", () => {
  it("cada clique mantém o SEU autor e o SEU salvar_id, mesmo com as chamadas entrelaçadas", async () => {
    h.espera = 15;
    const mod = await modulo("admin");
    await Promise.all([
      roda(mod, "deleteUser", { user_id: ALVO }, UA),
      roda(mod, "toggleUserAtivo", { user_id: ALVO, ativo: false }, UB),
      roda(mod, "createTenantUser", { email: "n@x.com", password: "123456", nome: "N", tenant_id: LOJA, role: "user" }, UB),
    ]);
    expect(h.clientes).toHaveLength(3);
    const porAutor = (u: string) => h.clientes.filter((c) => c.opts.global.headers["x-sistrama-ator"] === u);
    expect(porAutor(UA)).toHaveLength(1);
    expect(porAutor(UB)).toHaveLength(2);
    const ids = h.clientes.map((c) => c.opts.global.headers["x-sistrama-salvar"]);
    expect(new Set(ids).size).toBe(3);
    // a gravação de cada um ficou no cliente dele
    expect(porAutor(UA)[0].chamadas).toContain("delete:users");
    expect(porAutor(UB).flatMap((c) => c.chamadas)).toContain("update:users");
  });
});

describe("D. compensações e falhas continuam no MESMO clique", () => {
  it("createTenantUser: se o banco não gravou o cadastro, o desfazer (papel do Auth + login) sai com o mesmo cliente, nesta ordem", async () => {
    h.rpcAcesso = "recusa";
    h.acesso = { users: null, papeis: ["user"] };
    const mod = await modulo("admin");
    await expect(roda(mod, "createTenantUser", { email: "n@x.com", password: "123456", nome: "N", tenant_id: LOJA, role: "tenant_admin" })).rejects.toThrow(/falha de teste/);
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0].chamadas;
    expect(c.slice(c.indexOf("rpc:admin_trocar_acesso"))).toEqual(["rpc:admin_trocar_acesso", "select:users", "select:user_roles", "delete:user_roles", "auth:deleteUser"]);
  });
  it("createStoreUser: o mesmo desfazer, com o admin da loja", async () => {
    h.rpcAcesso = "recusa";
    h.acesso = { users: null, papeis: ["user"] };
    const mod = await modulo("tenant");
    await expect(roda(mod, "createStoreUser", { nome: "N", email: "n@x.com", password: "123456" })).rejects.toThrow(/falha de teste/);
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0].chamadas;
    expect(c.slice(c.indexOf("rpc:admin_trocar_acesso"))).toEqual(["rpc:admin_trocar_acesso", "select:users", "select:user_roles", "delete:user_roles", "auth:deleteUser"]);
  });
  it("toggleUserAtivo: se o bloqueio no Auth falha, o desfazer do flag usa o mesmo cliente", async () => {
    h.falha = "auth:updateUserById";
    const mod = await modulo("admin");
    await expect(roda(mod, "toggleUserAtivo", { user_id: ALVO, ativo: false })).rejects.toThrow(/falha de teste/);
    expect(h.clientes).toHaveLength(1);
    expect(h.clientes[0].chamadas.filter((c) => c === "update:users")).toHaveLength(2);
  });
  it("deleteUser de si mesmo continua recusado (regra antiga) ANTES de qualquer cliente de serviço", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "deleteUser", { user_id: UA })).rejects.toThrow(/si mesmo/);
    expect(h.clientes).toHaveLength(0);
  });
});

// ───────── E. a troca de acesso (criar/editar usuário, papel e loja) é UMA chamada ao banco; o erro nunca é tratado como "não gravou" ─────────
// Rodada 1 da revisão: antes eram passos soltos (gravar `users`, gravar o papel novo, apagar os antigos, "desfazer" às cegas). Erro não quer
// dizer "não gravou" (a resposta pode se perder DEPOIS do COMMIT) e duas trocas ao mesmo tempo se cruzavam (I1, M1). Agora: uma chamada
// (`admin_trocar_acesso`), e depois de QUALQUER erro o servidor RELÊ o que ficou gravado e responde por isso.
const escritasDeAcesso = (c: { envios: { op: string; tab: string; arg: any }[] }) => c.envios.filter((e) => (e.tab === "user_roles" || e.tab === "users") && e.op !== "select");
const authDe = (c: { authArgs: { nome: string; args: any }[] }, nome: string) => c.authArgs.filter((a) => a.nome === nome);
const trocasDeAcesso = (c: { rpcs: { nome: string; args: any }[] }) => c.rpcs.filter((r) => r.nome === "admin_trocar_acesso");

describe("E1. editar usuário: papel, loja, nome e e-mail pela função do banco", () => {
  const TROCA = { user_id: ALVO, nome: "Nome Novo", email: "novo@x.com", tenant_id: LOJA, role: "tenant_admin" };

  it("caminho feliz: lê como está, troca o login e faz UMA chamada ao banco — nenhuma gravação solta em users/user_roles", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).resolves.toEqual({ ok: true });
    const c = h.clientes[0];
    expect(c.chamadas).toEqual(["select:users", "select:user_roles", "auth:updateUserById", "rpc:admin_trocar_acesso"]);
    expect(trocasDeAcesso(c)[0].args).toEqual({ _user_id: ALVO, _role: "tenant_admin", _tenant_id: LOJA, _nome: "Nome Novo", _email: "novo@x.com", _criar: false });
    expect(escritasDeAcesso(c)).toEqual([]);
    expect(h.acesso).toEqual({ users: { nome: "Nome Novo", email: "novo@x.com", role: "tenant_admin", tenant_id: LOJA }, papeis: ["tenant_admin"] });
  });

  it("super admin é global: a loja vai nula, mesmo que a tela mande uma", async () => {
    const mod = await modulo("admin");
    await roda(mod, "updateUser", { ...TROCA, role: "super_admin" });
    expect(trocasDeAcesso(h.clientes[0])[0].args).toMatchObject({ _role: "super_admin", _tenant_id: null });
    expect(h.acesso.users).toMatchObject({ role: "super_admin", tenant_id: null });
  });

  it("a loja pode ser nula no pedido (como a tela aceitava): vai nula para o banco", async () => {
    const mod = await modulo("admin");
    await roda(mod, "updateUser", { ...TROCA, tenant_id: null, role: "user" });
    expect(trocasDeAcesso(h.clientes[0])[0].args._tenant_id).toBeNull();
  });

  it("I2 — o banco RECUSOU: nada foi gravado, então o e-mail e o nome voltam ao que eram NO AUTH, com o mesmo cliente (mesmo autor e clique)", async () => {
    h.rpcAcesso = "recusa";
    h.erroMsg = "auditoria_obrigatoria: user_roles";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e.message.startsWith("auditoria_obrigatoria: user_roles")).toBe(true); // a tela traduz pelo começo do texto (Task 7)
    expect(e.message).toMatch(/nada foi alterado: o cadastro e o papel continuam como estavam/);
    expect(e.message).toMatch(/também voltaram ao que eram/);
    const c = h.clientes[0];
    expect(h.clientes).toHaveLength(1);
    const trocas = authDe(c, "updateUserById");
    expect(trocas).toHaveLength(2);
    expect(trocas[0].args).toEqual([ALVO, { email: "novo@x.com", user_metadata: { full_name: "Nome Novo" } }]);
    expect(trocas[1].args).toEqual([ALVO, { email: "antigo@x.com", user_metadata: { full_name: "Loja X" } }]); // exatamente o que estava gravado
    expect(escritasDeAcesso(c)).toEqual([]); // nenhum "desfazer" em users/user_roles: a função já desfez tudo
    expect(h.acesso).toEqual({ users: { nome: "Loja X", email: "antigo@x.com", role: "user", tenant_id: LOJA }, papeis: ["user"] });
  });

  it("I2 — recusado E a devolução do e-mail no Auth também falha: a mensagem diz QUAL e-mail vale para entrar e o que fazer", async () => {
    h.rpcAcesso = "recusa";
    h.falha = "auth:updateUserById@2";
    h.erroMsg = "auditoria_obrigatoria: users";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e.message.startsWith("auditoria_obrigatoria: users")).toBe(true);
    expect(e.message).toMatch(/o login já mudou para o e-mail NOVO \(novo@x\.com\)/);
    expect(e.message).toMatch(/deve usar o e-mail novo@x\.com, mesmo que a lista mostre antigo@x\.com/);
    expect(e.message).toMatch(/salve este usuário de novo com o e-mail novo@x\.com/);
    expect(e.message).toMatch(/peça a um administrador do sistema para devolver o e-mail do login para antigo@x\.com/);
    expect(escritasDeAcesso(h.clientes[0])).toEqual([]);
  });

  it("recusado, mas e-mail e nome NÃO mudaram: não há o que devolver no Auth (e a mensagem não promete isso)", async () => {
    h.rpcAcesso = "recusa";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", { ...TROCA, nome: "Loja X", email: "antigo@x.com" }).catch((x) => x);
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(1);
    expect(e.message).toMatch(/nada foi alterado/);
    expect(e.message).not.toMatch(/voltaram/);
  });

  it("recusado com a pessoa tendo DOIS papéis hoje: relido igual ao de antes → mesma resposta (nada foi alterado)", async () => {
    h.acesso.papeis = ["user", "tenant_admin"];
    h.rpcAcesso = "recusa";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", { ...TROCA, role: "user" }).catch((x) => x);
    expect(e.message).toMatch(/nada foi alterado/);
    expect(h.acesso.papeis).toEqual(["user", "tenant_admin"]);
  });

  it("I1 — PROMOVER: o banco gravou e devolveu erro (resposta perdida): conta como sucesso; NADA é desfeito (nem no Auth, nem em users/user_roles)", async () => {
    h.rpcAcesso = "grava_e_erro";
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).resolves.toEqual({ ok: true });
    const c = h.clientes[0];
    expect(authDe(c, "updateUserById")).toHaveLength(1); // o e-mail novo fica valendo: a gravação deu certo
    expect(escritasDeAcesso(c)).toEqual([]);
    expect(c.chamadas.filter((x) => x === "select:users")).toHaveLength(2); // releu o que ficou
    expect(h.acesso).toEqual({ users: { nome: "Nome Novo", email: "novo@x.com", role: "tenant_admin", tenant_id: LOJA }, papeis: ["tenant_admin"] });
  });

  it("I1 — REBAIXAR: o banco gravou e devolveu erro: conta como sucesso; o papel antigo NÃO é regravado nem o novo apagado", async () => {
    h.acesso = { users: { nome: "Loja X", email: "antigo@x.com", role: "tenant_admin", tenant_id: LOJA }, papeis: ["tenant_admin"] };
    h.rpcAcesso = "grava_e_erro";
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", { ...TROCA, role: "user" })).resolves.toEqual({ ok: true });
    expect(escritasDeAcesso(h.clientes[0])).toEqual([]);
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(1);
    expect(h.acesso).toEqual({ users: { nome: "Nome Novo", email: "novo@x.com", role: "user", tenant_id: LOJA }, papeis: ["user"] });
  });

  it("I1 — a resposta nem chegou (exceção de rede) mas o banco gravou: sucesso, sem desfazer", async () => {
    h.rpcAcesso = "grava_e_lanca";
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).resolves.toEqual({ ok: true });
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(1);
    expect(escritasDeAcesso(h.clientes[0])).toEqual([]);
  });

  it("a rede caiu ANTES de gravar (exceção, nada gravado): o erro é o da rede, nada foi alterado e o e-mail do Auth volta", async () => {
    h.rpcAcesso = "lanca";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e.message.startsWith("fetch failed")).toBe(true);
    expect(e.message).toMatch(/nada foi alterado/);
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(2);
  });

  it("a releitura também falha (rede): NÃO desfaz nada (nem o Auth) e manda conferir o usuário, dizendo qual e-mail vale no login", async () => {
    h.rpcAcesso = "recusa";
    h.falha = "select:users@2"; // 1ª = leitura de antes; 2ª = a releitura depois do erro
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e.message).toMatch(/não foi possível conferir o que ficou gravado/);
    expect(e.message).toMatch(/confira o usuário na lista/);
    expect(e.message).toMatch(/O e-mail do login já é novo@x\.com/);
    const c = h.clientes[0];
    expect(authDe(c, "updateUserById")).toHaveLength(1);
    expect(escritasDeAcesso(c)).toEqual([]);
  });

  it("o banco ficou DIFERENTE do pedido e do de antes (outra pessoa mexeu): não desfaz nada e diz como ficou", async () => {
    h.rpcAcesso = "recusa";
    h.aoRecusar = () => {
      h.acesso = { users: { nome: "Loja X", email: "antigo@x.com", role: "super_admin", tenant_id: null }, papeis: ["super_admin"] };
    };
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e.message).toMatch(/ficou diferente do pedido: agora aparece como Super admin, com o\(s\) papel\(éis\) Super admin/);
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(1);
    expect(escritasDeAcesso(h.clientes[0])).toEqual([]);
    expect(h.acesso.users?.role).toBe("super_admin"); // o que a outra pessoa gravou continua lá
  });

  it("banco sem a migration 680000: erro claro de atualização pendente, nada foi alterado e o Auth volta", async () => {
    h.rpcAcesso = "ausente";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "updateUser", TROCA).catch((x) => x);
    expect(e.message.startsWith("acesso_funcao_ausente:")).toBe(true);
    expect(e.message).toMatch(/a atualização do banco está pendente/);
    expect(e.message).toMatch(/nada foi alterado/);
    expect(authDe(h.clientes[0], "updateUserById")).toHaveLength(2);
  });

  it("pessoa que não está em users: para ANTES de mexer no Auth, sem chamar o banco", async () => {
    h.acesso = { users: null, papeis: [] };
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).rejects.toThrow(/^acesso_usuario_nao_encontrado: /);
    expect(h.clientes[0].chamadas).toEqual(["select:users", "select:user_roles"]);
  });

  it("não conseguir LER o cadastro ou os papéis: para antes de mexer no Auth", async () => {
    h.falha = "select:users";
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).toEqual(["select:users"]);
    h.clientes.length = 0;
    h.falha = "select:user_roles";
    await expect(roda(mod, "updateUser", TROCA)).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).toEqual(["select:users", "select:user_roles"]);
  });

  it("o Auth recusar o e-mail novo: para ali, o banco nem é chamado", async () => {
    h.falha = "auth:updateUserById";
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", TROCA)).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).not.toContain("rpc:admin_trocar_acesso");
  });

  it("super admin não rebaixa a si mesmo (regra antiga): recusa ANTES de qualquer cliente de serviço", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "updateUser", { ...TROCA, user_id: UA, role: "user" })).rejects.toThrow(/rebaixar a si mesmo/);
    expect(h.clientes).toHaveLength(0);
  });
});

describe("E2. criar usuário: o cadastro e o papel entram JUNTOS; o login só é desfeito se o cadastro NÃO foi gravado", () => {
  const NOVO = { email: "n@x.com", password: "123456", nome: "N", tenant_id: LOJA, role: "tenant_admin" };
  const NOVO_LOJA = { nome: "N", email: "n@x.com", password: "123456" };
  beforeEach(() => {
    h.acesso = { users: null, papeis: ["user"] }; // o login acabou de nascer: sem cadastro; o papel "user" é o que o Auth grava sozinho
  });

  it("createTenantUser: uma chamada ao banco (criar) e mais nada — sem insert em users nem papel solto", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "createTenantUser", NOVO)).resolves.toEqual({ id: ALVO });
    const c = h.clientes[0];
    expect(c.chamadas).toEqual(["auth:createUser", "rpc:admin_trocar_acesso"]);
    expect(trocasDeAcesso(c)[0].args).toEqual({ _user_id: ALVO, _role: "tenant_admin", _tenant_id: LOJA, _nome: "N", _email: "n@x.com", _criar: true });
    expect(escritasDeAcesso(c)).toEqual([]);
    expect(h.acesso).toEqual({ users: { nome: "N", email: "n@x.com", role: "tenant_admin", tenant_id: LOJA }, papeis: ["tenant_admin"] });
  });
  it("createTenantUser super admin: a loja vai nula", async () => {
    const mod = await modulo("admin");
    await roda(mod, "createTenantUser", { ...NOVO, role: "super_admin" });
    expect(trocasDeAcesso(h.clientes[0])[0].args).toMatchObject({ _role: "super_admin", _tenant_id: null, _criar: true });
  });
  it("createStoreUser: papel 'user' na loja do admin que está logado", async () => {
    const mod = await modulo("tenant");
    await expect(roda(mod, "createStoreUser", NOVO_LOJA)).resolves.toEqual({ id: ALVO });
    const c = h.clientes[0];
    expect(c.chamadas).toEqual(["auth:createUser", "rpc:admin_trocar_acesso"]);
    expect(trocasDeAcesso(c)[0].args).toEqual({ _user_id: ALVO, _role: "user", _tenant_id: LOJA, _nome: "N", _email: "n@x.com", _criar: true });
  });

  for (const { arq, nome, data } of [
    { arq: "admin", nome: "createTenantUser", data: NOVO },
    { arq: "tenant", nome: "createStoreUser", data: NOVO_LOJA },
  ]) {
    it(`${nome}: o banco recusou e NADA foi gravado → desfaz o papel do Auth COM autor e SÓ DEPOIS o login (a cascata do Auth não tem autor)`, async () => {
      h.rpcAcesso = "recusa";
      h.erroMsg = "auditoria_obrigatoria: users";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message).toBe("auditoria_obrigatoria: users — o usuário não foi criado.");
      expect(h.clientes[0].chamadas).toEqual(["auth:createUser", "rpc:admin_trocar_acesso", "select:users", "select:user_roles", "delete:user_roles", "auth:deleteUser"]);
    });
    it(`${nome}: recusado E o papel não pôde ser apagado → NÃO apaga o login e diz qual login ficou sem cadastro`, async () => {
      h.rpcAcesso = "recusa";
      h.falha = "delete:user_roles";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message).toMatch(new RegExp(`falha de teste — o papel que o login recebeu ao nascer não pôde ser apagado \\(falha de teste\\), então o login \\(${ALVO}\\) ficou no Auth sem cadastro \\(não dá acesso a nada, mas segura o e-mail\\): peça a um administrador do sistema para removê-lo\\.`));
      expect(e.message).not.toMatch(/exclua-o na lista/); // não há linha de usuário na lista
      expect(h.clientes[0].chamadas).not.toContain("auth:deleteUser");
    });
    it(`${nome}: recusado E o Auth não apagou o login → o aviso diz que o login ficou`, async () => {
      h.rpcAcesso = "recusa";
      h.falha = "auth:deleteUser";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message).toMatch(/ficou no Auth sem cadastro/);
    });
    it(`${nome}: I1 — o banco gravou e devolveu erro (ou a resposta nem chegou) → sucesso; NADA é apagado`, async () => {
      for (const modo of ["grava_e_erro", "grava_e_lanca"] as const) {
        h.clientes.length = 0;
        h.acesso = { users: null, papeis: ["user"] };
        h.rpcAcesso = modo;
        const mod = await modulo(arq);
        await expect(roda(mod, nome, data), modo).resolves.toEqual({ id: ALVO });
        const c = h.clientes[0];
        expect(c.chamadas.filter((x) => x.startsWith("delete:") || x === "auth:deleteUser"), modo).toEqual([]);
        expect(h.acesso.users, modo).not.toBeNull();
      }
    });
    it(`${nome}: banco sem a migration 680000 → atualização pendente; como nada foi gravado, o login criado é desfeito`, async () => {
      h.rpcAcesso = "ausente";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message.startsWith("acesso_funcao_ausente:")).toBe(true);
      expect(e.message).toMatch(/o usuário não foi criado\.$/);
      expect(h.clientes[0].chamadas).toContain("auth:deleteUser");
    });
    it(`${nome}: o Auth recusa criar o login → o banco nem é chamado`, async () => {
      h.falha = "auth:createUser";
      const mod = await modulo(arq);
      await expect(roda(mod, nome, data)).rejects.toThrow(/falha de teste/);
      expect(h.clientes[0].chamadas).toEqual(["auth:createUser"]);
    });
  }

  it("a releitura falha depois de um erro (não se sabe se gravou): NÃO apaga nada e manda procurar o e-mail na lista", async () => {
    h.rpcAcesso = "recusa";
    h.falha = "select:users";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "createTenantUser", { ...NOVO, role: "user" }).catch((x) => x);
    expect(e.message).toMatch(/não foi possível conferir o que ficou gravado/);
    expect(e.message).toMatch(/procure esse e-mail na lista de usuários e confira o papel e a loja/);
    expect(e.message).not.toMatch(/Usuário \(Editar\)/); // a dica de super admin só aparece quando o papel pedido era super admin
    const c = h.clientes[0].chamadas;
    expect(c).not.toContain("auth:deleteUser");
    expect(c).not.toContain("delete:user_roles");
  });

  it("M3 — super admin que ficou criado de um jeito que não se confirma: a mensagem traz a saída que FUNCIONA (trocar o papel para Usuário e só então excluir)", async () => {
    h.rpcAcesso = "recusa";
    h.falha = "select:users";
    const mod = await modulo("admin");
    const e: any = await roda(mod, "createTenantUser", { ...NOVO, role: "super_admin" }).catch((x) => x);
    expect(e.message).toMatch(/Para excluir um super admin é preciso, primeiro, trocar o papel dele para Usuário \(Editar\) e só depois excluir/);
    expect(e.message).not.toMatch(/exclua-o na lista/); // era a frase que mandava para um botão que não existe
    expect(h.clientes[0].chamadas).not.toContain("auth:deleteUser");
  });

  it("ficou um cadastro DIFERENTE do pedido: não apaga o login (já tem cadastro) e diz como ficou", async () => {
    h.rpcAcesso = "recusa";
    h.aoRecusar = () => {
      h.acesso = { users: { nome: "N", email: "n@x.com", role: "user", tenant_id: LOJA }, papeis: ["user"] };
    };
    const mod = await modulo("admin");
    const e: any = await roda(mod, "createTenantUser", NOVO).catch((x) => x);
    expect(e.message).toMatch(/ficou diferente do pedido: agora aparece como Usuário/);
    expect(h.clientes[0].chamadas).not.toContain("auth:deleteUser");
  });

  it("deleteUser de super admin: a recusa diz o caminho que funciona (rebaixar e depois excluir)", async () => {
    h.acesso = { users: { nome: "S", email: "s@x.com", role: "super_admin", tenant_id: null }, papeis: ["super_admin"] };
    const mod = await modulo("admin");
    await expect(roda(mod, "deleteUser", { user_id: ALVO })).rejects.toThrow(/Não é permitido excluir um super_admin\. Para excluí-lo, primeiro troque o papel dele para Usuário \(Editar\) e só depois exclua/);
    expect(h.clientes[0].chamadas).toEqual(["select:users"]);
  });
});

describe("E. excluir usuário: para no primeiro erro e SÓ chama o Auth depois de tudo gravado", () => {
  const PASSOS = ["delete:user_permissions", "delete:user_roles", "delete:users"];
  const DEPOIS: Record<string, string[]> = {
    "delete:user_permissions": ["delete:user_roles", "delete:users", "auth:deleteUser"],
    "delete:user_roles": ["delete:users", "auth:deleteUser"],
    "delete:users": ["auth:deleteUser"],
  };
  const CHAMADAS = [
    { arq: "admin", nome: "deleteUser", data: { user_id: ALVO } },
    { arq: "tenant", nome: "deleteStoreUser", data: { user_id: ALVO } },
  ];
  for (const { arq, nome, data } of CHAMADAS) {
    for (const passo of PASSOS) {
      it(`${nome}: '${passo}' recusado → erro legível, nada depois acontece (nem o Auth)`, async () => {
        h.falha = passo;
        h.erroMsg = "auditoria_obrigatoria: users";
        const mod = await modulo(arq);
        const e: any = await roda(mod, nome, data).catch((x) => x);
        expect(e).toBeInstanceOf(Error);
        expect(e.message.startsWith("auditoria_obrigatoria: users")).toBe(true);
        expect(e.message).toMatch(/o usuário não foi excluído por completo; tente de novo/);
        for (const nao of DEPOIS[passo]) expect(h.clientes[0].chamadas, `não podia chamar ${nao}`).not.toContain(nao);
      });
    }
    it(`${nome}: não conseguir ler o alvo → para antes de apagar qualquer coisa`, async () => {
      h.falha = "select:users";
      const mod = await modulo(arq);
      await expect(roda(mod, nome, data)).rejects.toThrow(/falha de teste/);
      expect(h.clientes[0].chamadas).toEqual(["select:users"]);
    });
    it(`${nome}: tudo gravado → o Auth é o ÚLTIMO passo`, async () => {
      const mod = await modulo(arq);
      await roda(mod, nome, data);
      const c = h.clientes[0].chamadas;
      expect(c[c.length - 1]).toBe("auth:deleteUser");
      expect(c.slice(-4)).toEqual(["delete:user_permissions", "delete:user_roles", "delete:users", "auth:deleteUser"]);
    });
    it(`${nome}: o Auth recusa depois de tudo gravado → o erro do Auth sobe (como antes)`, async () => {
      h.falha = "auth:deleteUser";
      const mod = await modulo(arq);
      await expect(roda(mod, nome, data)).rejects.toThrow(/falha de teste/);
    });
    it(`${nome}: M4 — SÓ o Auth falhou: a mensagem diz que o cadastro já saiu, qual login ficou (id e e-mail), que "tentar de novo" não serve e quem resolve`, async () => {
      h.falha = "auth:deleteUser";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message.startsWith("falha de teste — ")).toBe(true); // o texto do Auth continua no começo
      expect(e.message).toMatch(/o cadastro, o papel e as permissões já foram apagados/);
      expect(e.message).toContain(`o login (antigo@x.com) ficou no Auth (id ${ALVO})`);
      expect(e.message).toMatch(/não dá acesso a nada, mas continua segurando o e-mail/);
      expect(e.message).toMatch(/"Tentar de novo" não funciona por aqui \(a pessoa já saiu da lista\)/);
      expect(e.message).toContain(`peça a um administrador do sistema para remover o login ${ALVO}`);
    });
    it(`${nome}: o banco APAGOU o cadastro mas a resposta se perdeu (erro sem a linha) → relê, vê que a pessoa já saiu e segue para o Auth: termina, sem pedir "tentar de novo"`, async () => {
      h.falha = "delete:users";
      h.apagouMesmoAssim = "delete:users";
      h.erroMsg = "FetchError: a resposta do banco se perdeu";
      const mod = await modulo(arq);
      await expect(roda(mod, nome, data)).resolves.toEqual({ ok: true });
      expect(h.clientes[0].chamadas.slice(-5)).toEqual(["delete:user_permissions", "delete:user_roles", "delete:users", "select:users", "auth:deleteUser"]);
    });
    it(`${nome}: o cadastro foi apagado (resposta perdida) E o Auth também falha → a mensagem do M4 (o login ficou; quem resolve)`, async () => {
      h.falha = ["delete:users", "auth:deleteUser"];
      h.apagouMesmoAssim = "delete:users";
      const mod = await modulo(arq);
      const e: any = await roda(mod, nome, data).catch((x) => x);
      expect(e.message).toMatch(/o cadastro, o papel e as permissões já foram apagados/);
      expect(e.message).toContain(`peça a um administrador do sistema para remover o login ${ALVO}`);
    });
    it(`${nome}: erro ao apagar o cadastro e a releitura NÃO confirma que sumiu (falha ou a linha ainda existe) → continua "tente de novo" e o Auth NÃO é chamado`, async () => {
      for (const releitura of ["select:users@2", null] as const) {
        h.clientes.length = 0;
        h.falha = releitura ? ["delete:users", releitura] : "delete:users"; // 1ª leitura = o alvo; 2ª = a releitura depois do erro
        const mod = await modulo(arq);
        const e: any = await roda(mod, nome, data).catch((x) => x);
        expect(e.message, String(releitura)).toMatch(/o usuário não foi excluído por completo; tente de novo/);
        expect(h.clientes[0].chamadas, String(releitura)).not.toContain("auth:deleteUser");
      }
    });
  }
  it("excluirLoja: não conseguir listar os usuários da loja → para ANTES de apagar a loja (senão as contas do Auth viram zumbi)", async () => {
    h.falha = "select:users";
    const mod = await modulo("admin");
    await expect(roda(mod, "excluirLoja", { tenant_id: LOJA })).rejects.toThrow(/a loja não foi excluída/);
    expect(h.clientes[0].chamadas).toEqual(["select:users"]);
  });
});

describe("E. ativar/desativar: se o desfazer do flag também falha, a mensagem manda conferir", () => {
  it("bloqueio no Auth recusado + desfazer recusado", async () => {
    h.falha = ["auth:updateUserById", "update:users@2"];
    const mod = await modulo("admin");
    await expect(roda(mod, "toggleUserAtivo", { user_id: ALVO, ativo: false })).rejects.toThrow(/falha de teste[\s\S]*o desfazer falhou[\s\S]*confira/);
  });
});

describe("D. setActiveTenant — 'Entrou na loja X'", () => {
  it("grava a ação depois da troca: _audit_acao com a loja, a descrição e o mesmo clique; sem migration nova", async () => {
    const mod = await modulo("admin");
    await roda(mod, "setActiveTenant", { tenant_id: LOJA, salvar_id: SV });
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0];
    expect(c.chamadas.indexOf("update:users")).toBeLessThan(c.chamadas.indexOf("rpc:_audit_acao"));
    expect(c.rpcs).toHaveLength(1);
    const a = c.rpcs[0].args;
    expect(a._tabela).toBe("tenants");
    expect(a._registro_id).toBe(LOJA);
    expect(a._tenant).toBe(LOJA);
    expect(a._verbo).toBe("editou"); // o vocabulário de verbos é fechado (32); a frase vai na descrição
    expect(a._descricao).toBe('Entrou na loja "Loja X"');
    expect(a._critica ?? false).toBe(false);
    expect(c.opts.global.headers["x-sistrama-salvar"]).toBe(SV);
  });
  it("banco sem a função (antes da 610000) ou com erro no registro: a troca NÃO falha", async () => {
    h.rpcErro = { message: "Could not find the function public._audit_acao", code: "PGRST202" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: LOJA })).resolves.toEqual({ ok: true });
  });
  it("a troca em si falhou: nada é registrado como 'entrou'", async () => {
    h.falha = "update:users";
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: LOJA })).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).not.toContain("rpc:_audit_acao");
  });
});

describe("F. 'Saiu da loja X' (simétrico ao entrar) e 'Trocou a senha de X': a ação acontece e, se deu certo, é registrada (melhor esforço)", () => {
  const SENHA = "Senh@-Secreta-77";
  const argsDe = (i = 0) => h.clientes[0].rpcs[i].args;

  it("sair da loja: depois da troca, _audit_acao com a loja que a pessoa DEIXOU (lida antes), 'Saiu da loja \"…\"', mesmo cliente e mesmo clique", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: null, salvar_id: SV })).resolves.toEqual({ ok: true });
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0];
    expect(c.chamadas[0]).toBe("select:users"); // a loja de antes é lida ANTES da troca
    expect(c.chamadas.indexOf("update:users")).toBeLessThan(c.chamadas.indexOf("rpc:_audit_acao"));
    expect(c.rpcs).toHaveLength(1);
    expect(argsDe()).toEqual({ _verbo: "editou", _entidade: "Loja", _tabela: "tenants", _registro_id: LOJA, _tenant: LOJA, _descricao: 'Saiu da loja "Loja X"', _dados: null, _critica: false });
    expect(c.opts.global.headers["x-sistrama-salvar"]).toBe(SV);
    expect(c.envios.find((e) => e.op === "update" && e.tab === "users")!.arg).toEqual({ tenant_id: null });
  });
  it("sair sem estar em loja nenhuma: só a troca, nada de 'Saiu'", async () => {
    h.linhaUnica = { tenant_id: null };
    const mod = await modulo("admin");
    await roda(mod, "setActiveTenant", { tenant_id: null });
    expect(h.clientes[0].chamadas).not.toContain("rpc:_audit_acao");
  });
  it("a troca falhou: nada é registrado como 'Saiu'", async () => {
    h.falha = "update:users";
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: null })).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).not.toContain("rpc:_audit_acao");
  });
  it("não conseguir ler a loja de antes: a troca segue (só o registro 'Saiu' fica de fora) e o erro vai para o log, não para a tela", async () => {
    h.falha = "select:users";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: null })).resolves.toEqual({ ok: true });
    expect(h.clientes[0].chamadas).toContain("update:users");
    expect(h.clientes[0].chamadas).not.toContain("rpc:_audit_acao");
    expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
  });
  it("só o registro de 'Saiu' falha (erro do banco ou exceção): a pessoa vê a troca feita; o erro vai para o log do servidor, sem a chave", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcErro = { message: "auditoria_obrigatoria: tenants" };
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: null })).resolves.toEqual({ ok: true });
    expect(JSON.stringify(log.mock.calls)).toContain("auditoria_obrigatoria: tenants");
    h.rpcErro = null;
    h.rpcLanca = true;
    h.clientes.length = 0;
    await expect(roda(mod, "setActiveTenant", { tenant_id: null })).resolves.toEqual({ ok: true });
    expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
  });
  it("ENTRAR numa loja não lê a loja anterior nem grava 'Saiu' (só 'Entrou')", async () => {
    const mod = await modulo("admin");
    await roda(mod, "setActiveTenant", { tenant_id: LOJA });
    expect(h.clientes[0].chamadas[0]).toBe("update:users");
    expect(argsDe()._descricao).toMatch(/^Entrou na loja/);
  });

  it("trocar a senha: depois do Auth, _audit_acao 'Trocou a senha de <nome>' em users, com o mesmo cliente (autor e clique)", async () => {
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA, salvar_id: SV })).resolves.toEqual({ ok: true });
    expect(h.clientes).toHaveLength(1);
    const c = h.clientes[0];
    expect(c.chamadas.indexOf("auth:updateUserById")).toBeLessThan(c.chamadas.indexOf("rpc:_audit_acao"));
    expect(c.rpcs).toHaveLength(1);
    expect(argsDe()).toEqual({ _verbo: "editou", _entidade: "Usuário", _tabela: "users", _registro_id: ALVO, _tenant: LOJA, _descricao: 'Trocou a senha de "Loja X"', _dados: null, _critica: false });
    expect(c.opts.global.headers["x-sistrama-salvar"]).toBe(SV);
    expect(c.opts.global.headers["x-sistrama-ator"]).toBe(UA);
  });
  it("NUNCA a senha, nem o tamanho, nem pista dela: nada do que vai ao registro, ao log ou à resposta a contém", async () => {
    const log = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")].map((l) => l.mockImplementation(() => {}));
    h.rpcErro = { message: "falha qualquer no registro" };
    const mod = await modulo("admin");
    const r = await roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA, salvar_id: SV });
    const visto = JSON.stringify([h.clientes[0].rpcs, h.clientes[0].envios, log.map((l) => l.mock.calls), r]);
    expect(visto).not.toContain(SENHA);
    expect(visto).not.toContain(SENHA.slice(0, 5));
    expect(Object.keys(argsDe()).sort()).toEqual(["_critica", "_dados", "_descricao", "_entidade", "_registro_id", "_tabela", "_tenant", "_verbo"]);
    expect(argsDe()._dados).toBeNull(); // nenhum campo de apoio onde um tamanho/hash pudesse entrar
    expect(argsDe()._descricao).not.toMatch(/\d/); // sem número nenhum (o nome do teste não tem dígito)
    expect(visto).not.toContain(CHAVE);
  });
  it("o Auth recusou a troca: nada é registrado e o erro sobe", async () => {
    h.falha = "auth:updateUserById";
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).rejects.toThrow(/falha de teste/);
    expect(h.clientes[0].chamadas).not.toContain("rpc:_audit_acao");
  });
  it("a senha FOI trocada e só o registro falhou (erro do banco): resposta ok; o erro vai para o log do servidor (não diz que a troca falhou)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcErro = { message: "auditoria_obrigatoria: users" };
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
    expect(JSON.stringify(log.mock.calls)).toContain("auditoria_obrigatoria: users");
  });
  it("M5 — a recusa do registro (P0001 auditoria_obrigatoria) chega a audit_falhas: autor, loja e tabela; nada da senha; a resposta segue ok", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcErro = { message: "auditoria_obrigatoria: users", code: "P0001" };
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA, salvar_id: SV })).resolves.toEqual({ ok: true });
    const c = h.clientes[0];
    const ins = c.envios.filter((e) => e.op === "insert" && e.tab === "audit_falhas");
    expect(ins).toHaveLength(1);
    expect(ins[0].arg).toEqual({ tabela: "users", operacao: "ACAO", sqlstate: "P0001", mensagem: "auditoria_obrigatoria: users (a troca de senha)", user_id: UA, tenant_id: LOJA });
    expect(c.chamadas.indexOf("rpc:_audit_acao")).toBeLessThan(c.chamadas.indexOf("insert:audit_falhas"));
    expect(JSON.stringify(c.envios)).not.toContain(SENHA);
    expect(c.opts.global.headers["x-sistrama-ator"]).toBe(UA); // a anotação sai pelo mesmo cliente (mesmo autor e clique)
  });
  it("M5 — só a recusa da auditoria vai para audit_falhas: banco sem a função (PGRST202), erro sem código e exceção de rede ficam só no log", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await modulo("admin");
    for (const erro of [{ message: "Could not find the function public._audit_acao", code: "PGRST202" }, { message: "auditoria_obrigatoria: users" }, { message: "outra coisa", code: "P0001" }]) {
      h.clientes.length = 0;
      h.rpcErro = erro;
      await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
      expect(h.clientes[0].chamadas, JSON.stringify(erro)).not.toContain("insert:audit_falhas");
    }
    h.clientes.length = 0;
    h.rpcErro = null;
    h.rpcLanca = true;
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
    expect(h.clientes[0].chamadas).not.toContain("insert:audit_falhas");
  });
  it("M5 — nem a anotação em audit_falhas dá (tabela ausente antes da 610000, rede): a resposta segue ok e o log guarda o motivo", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcErro = { message: "auditoria_obrigatoria: users", code: "P0001" };
    h.falha = "insert:audit_falhas";
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
    expect(JSON.stringify(log.mock.calls)).toContain("audit_falhas");
    expect(JSON.stringify(log.mock.calls)).not.toContain(SENHA);
    expect(JSON.stringify(log.mock.calls)).not.toContain(CHAVE);
  });
  it("M5 — a recusa de 'Saiu da loja' também é anotada, com a loja que a pessoa deixou", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcErro = { message: "auditoria_obrigatoria: tenants", code: "P0001" };
    const mod = await modulo("admin");
    await expect(roda(mod, "setActiveTenant", { tenant_id: null })).resolves.toEqual({ ok: true });
    const ins = h.clientes[0].envios.find((e) => e.op === "insert" && e.tab === "audit_falhas")!;
    expect(ins.arg).toMatchObject({ tabela: "tenants", operacao: "ACAO", user_id: UA, tenant_id: LOJA });
  });
  it("a senha FOI trocada e o registro levantou exceção: resposta ok", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.rpcLanca = true;
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
  });
  it("não conseguir ler o nome do usuário: registra mesmo assim, com 'usuário sem nome'", async () => {
    h.falha = "select:users";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await modulo("admin");
    await expect(roda(mod, "resetUserPassword", { user_id: ALVO, new_password: SENHA })).resolves.toEqual({ ok: true });
    expect(argsDe()._descricao).toBe('Trocou a senha de "usuário sem nome"');
    expect(argsDe()._tenant).toBeNull();
  });
  it("NÃO duplica o que o gatilho de users já conta com autor: ativar/desativar e mudar e-mail/papel não chamam _audit_acao", async () => {
    const mod = await modulo("admin");
    await roda(mod, "toggleUserAtivo", { user_id: ALVO, ativo: false });
    await roda(mod, "updateUser", { user_id: ALVO, nome: "N", email: "novo@x.com", tenant_id: LOJA, role: "tenant_admin" });
    for (const c of h.clientes) expect(c.chamadas).not.toContain("rpc:_audit_acao");
  });
});

describe("D. quem NÃO usa a chave de serviço continua igual (autor = o login, via RPC)", () => {
  it("savePermissionsAsSuperAdmin e savePermissions chamam set_user_permissions pelo cliente do usuário; nenhum cliente de serviço é criado", async () => {
    const adm = await modulo("admin");
    const ten = await modulo("tenant");
    await roda(adm, "savePermissionsAsSuperAdmin", { user_id: ALVO, tenant_id: LOJA, perms: [] });
    await roda(ten, "savePermissions", { user_id: ALVO, perms: [] }).catch(() => {}); // o stub devolve papel de super; só importa não criar cliente de serviço
    expect(h.clientes).toHaveLength(0);
  });
});
