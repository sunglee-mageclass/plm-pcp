/**
 * Auditoria global — Task 6, RODADA 1 (achados I1, M1, M2 da revisão): a migration 20261231680000 cria UMA função do banco,
 * `admin_trocar_acesso`, que troca o ACESSO de uma pessoa (cadastro em `users` + papel em `user_roles`) numa transação só.
 * Antes, o servidor fazia isso em passos soltos (gravar o papel novo, apagar o antigo, desfazer às cegas se desse erro) e
 * "deu erro" era tratado como "não gravou": com a resposta perdida ou duas trocas ao mesmo tempo sobrava papel a mais, faltava
 * papel ou a lista mentia. Aqui se prova o lado do BANCO (o lado do servidor está em `audg-servidor.test.ts` e
 * `tests/unit/admin-cliente-ator.test.ts`):
 *   1. a migration (cabeçalho com o md5, só ASCII, EXECUTE só `service_role`, `search_path` fixo, guarda idempotente) e o `_down`/`_down_drop`;
 *   2. o COMPORTAMENTO DE HOJE para cada papel e loja: a mesma troca feita pela função e pelo caminho antigo (passos soltos) deixa
 *      EXATAMENTE o mesmo estado e as MESMAS linhas na Auditoria — inclusive quem tem dois papéis hoje, super admin sem loja,
 *      admin e usuário de loja;
 *   3. tudo-ou-nada: a Auditoria recusando em qualquer passo desfaz a troca INTEIRA (nem `users` nem o papel mudam);
 *   4. o AUTOR: os gatilhos da Auditoria seguem registrando com o autor e o clique do cabeçalho (inclusive com a 690000 ligada);
 *   5. DUAS conexões reais ao mesmo tempo (a 2ª espera a 1ª; no fim, exatamente 1 papel e `users.role` igual a ele).
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local; as migrations entram DENTRO da txn pelo harness (nenhuma é aplicada de vez).
 * ⚠️ Só o grupo 5 faz COMMIT de verdade: dados de teste com marca própria, apagados no fim, e a função entra como `pg_temp.…`
 * (do TEXTO da migration, na sessão de cada conexão; some quando a sessão fecha) — nada de DDL no schema `public`.
 */
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { parse as parseConnectionString } from "pg-connection-string";
import { hasDb, withTx, ehBancoLocal, um, dbUrl, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { AUDG_ARQUIVOS, aplicaAudg, voltaAudgSePreciso, zeraTravas, UID, semClaims, setClaims, setHeaders, lerArquivo } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const d = RODA ? describe : describe.skip;

export const MIG = "supabase/migrations/20261231680000_admin_trocar_acesso.sql";
export const DOWN = "supabase/rollback/20261231680000_admin_trocar_acesso_down.sql";
export const DROP = "supabase/rollback/20261231680000_admin_trocar_acesso_down_drop.sql";
export const SIG = "public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)";
const OUTRA_LOJA = "0ae51f24-381b-428a-b7a0-2a3f285371ff"; // "Controle de Estoque" (existe na cópia)

const SUPER = UID(801); // quem está logado (super admin)
const ALVO = UID(803); // a pessoa mexida
const SV = UID(890); // o clique
const NOME = "Alvo da troca AUDG";
const EMAIL = "alvo-troca-audg@teste.com";

const aplica680 = async (c: Client) => {
  await aplicarArquivo(c, MIG);
  await zeraTravas(c);
};
const rodaArq = async (c: Client, rel: string) => {
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
};
const md5Vivo = async (c: Client): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG])).rows[0].m;

type Resp = { ok: true; r: any } | { ok: false; code: string; message: string };
/** Uma "requisição" do PostgREST com a chave de serviço: savepoint + claims de serviço + cabeçalhos + papel `service_role`. */
async function comoSv(c: Client, h: { ator?: string | null; salvar?: string | null }, fn: () => Promise<any>): Promise<Resp> {
  await c.query("SAVEPOINT sv_call");
  try {
    await setClaims(c, { role: "service_role" });
    await setHeaders(c, h.ator || h.salvar ? { ...(h.ator ? { "x-sistrama-ator": h.ator } : {}), ...(h.salvar ? { "x-sistrama-salvar": h.salvar } : {}) } : null);
    await c.query("SET LOCAL ROLE service_role");
    const r = await fn();
    await c.query("RESET ROLE");
    await semClaims(c);
    await c.query("RELEASE SAVEPOINT sv_call");
    return { ok: true, r };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sv_call");
    await c.query("RELEASE SAVEPOINT sv_call");
    return { ok: false, code: String(e.code ?? ""), message: String(e.message ?? "") };
  }
}
type Pedido = { id?: string; role: string; tenant: string | null; nome?: string; email?: string; criar?: boolean };
const HDR = { ator: SUPER, salvar: SV };
const troca = (c: Client, p: Pedido, h: { ator?: string | null; salvar?: string | null } = HDR) =>
  comoSv(c, h, async () =>
    (await c.query("SELECT public.admin_trocar_acesso($1, $2, $3, $4, $5, $6) AS r", [p.id ?? ALVO, p.role, p.tenant, p.nome ?? NOME, p.email ?? EMAIL, p.criar ?? false])).rows[0].r,
  );
const ok = (x: Resp): any => {
  if (!x.ok) throw new Error(`esperava sucesso: ${x.code} ${x.message}`);
  return x.r;
};
const falha = (x: Resp): { code: string; message: string } => {
  if (x.ok) throw new Error("esperava erro, mas passou");
  return x;
};

/** O que o servidor fazia ANTES desta rodada (`updateUser` + `garantirPapelUnico`): passos soltos, com a mesma chave de serviço. */
const legado = (c: Client, p: Pedido) =>
  comoSv(c, HDR, async () => {
    const id = p.id ?? ALVO;
    const atuais = (await c.query("SELECT id, role::text AS role FROM public.user_roles WHERE user_id = $1", [id])).rows as { id: string; role: string }[];
    await c.query("UPDATE public.users SET nome = $2, email = $3, role = $4, tenant_id = $5 WHERE id = $1", [id, p.nome ?? NOME, p.email ?? EMAIL, p.role, p.role === "super_admin" ? null : p.tenant]);
    if (!atuais.some((r) => r.role === p.role)) await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)", [id, p.role]);
    for (const a of atuais.filter((r) => r.role !== p.role)) await c.query("DELETE FROM public.user_roles WHERE id = $1", [a.id]);
  });

/** Pessoa de teste (auth.users + users + papéis), preparada como o dono do banco (sem claims). */
async function semeia(c: Client, o: { role?: string; tenant?: string | null; papeis?: string[]; id?: string } = {}) {
  const id = o.id ?? ALVO;
  await semClaims(c);
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [id, `${id}@teste`]);
  await c.query("INSERT INTO public.users (id, tenant_id, nome, email, role) VALUES ($1, $2, $3, $4, $5)", [id, o.tenant === undefined ? T : o.tenant, "Antes AUDG", "antes-audg@teste.com", o.role ?? "user"]);
  for (const p of o.papeis ?? [o.role ?? "user"]) await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)", [id, p]);
}
/** super admin que está logado (precisa existir em `users` para o autor ser reconhecido). */
async function semeiaSuper(c: Client, id = SUPER) {
  await semClaims(c);
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [id, `${id}@teste`]);
  await c.query("INSERT INTO public.users (id, tenant_id, nome, email, role) VALUES ($1, $2, 'Super AUDG', $3, 'super_admin') ON CONFLICT (id) DO NOTHING", [id, T, `${id}@teste`]);
  await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin') ON CONFLICT DO NOTHING", [id]);
}
const estado = async (c: Client, id = ALVO) => ({
  u: (await c.query("SELECT nome, email, role, tenant_id FROM public.users WHERE id = $1", [id])).rows[0] ?? null,
  r: (await c.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1 ORDER BY 1", [id])).rows.map((x) => x.role as string),
});
const idsDoLog = async (c: Client): Promise<string[]> => (await c.query("SELECT coalesce(array_agg(id), '{}') AS ids FROM public.audit_log")).rows[0].ids;
const linhasNovas = async (c: Client, antes: string[]) =>
  (await c.query("SELECT tabela, acao, tenant_id, descricao, dados FROM public.audit_log WHERE id <> ALL($1::uuid[]) AND tabela IN ('users','user_roles') ORDER BY tabela, acao, descricao", [antes])).rows;
const forca = (c: Client, cond: string) => c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg_forca_audit_log CHECK (${cond}) NOT VALID`);

// ───────────────────────── 1. a migration e a volta ─────────────────────────
d("1. 20261231680000_admin_trocar_acesso — a migration, o _down e o _down_drop", () => {
  it("os 3 arquivos existem, só em ASCII, com BEGIN/COMMIT e a função citada com a assinatura completa", () => {
    for (const rel of [MIG, DOWN, DROP]) {
      const t = lerArquivo(rel);
      expect(t, rel).toMatch(/^[\x00-\x7f]*$/);
      expect(t, rel).toContain("admin_trocar_acesso");
      expect(t.match(/^BEGIN;$/gm)?.length, rel).toBe(1);
      expect(t.match(/^COMMIT;$/gm)?.length, rel).toBe(1);
    }
    expect(AUDG_ARQUIVOS["600000"]).toBeTruthy(); // o harness da frente existe (a 680000 NAO entra no gancho AUDG_TXN: nao depende da Auditoria)
  });

  it("o md5 do cabeçalho (ACCEPTED-MD5) é o do texto que vai para o banco; EXECUTE só para service_role; search_path fixo; DEFINER", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      const m = lerArquivo(MIG).match(/admin_trocar_acesso\(uuid,text,uuid,text,text,boolean\)\s+ANTES \(ausente: funcao NOVA\)\s+DEPOIS ([0-9a-f]{32})/);
      expect(m, "cabecalho ACCEPTED-MD5").toBeTruthy();
      expect(await md5Vivo(c)).toBe(m![1]);
      const f = await um<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean; svc: boolean; publico: boolean; n: string }>(
        c,
        `SELECT p.prosecdef AS definer, p.proconfig AS cfg,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS publico,
                (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'admin_trocar_acesso') AS n
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG],
      );
      expect(f).toMatchObject({ definer: true, anon: false, auth: false, svc: true, publico: false, n: "1" });
      expect(f.cfg).toEqual(["search_path=public"]);
    });
  });

  it("o corpo da função não cita nada da Auditoria (o `_down_drop` da 610000 varre o texto das funções, comentários inclusive)", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).s;
      expect(src).not.toMatch(/audit/i);
      expect(src).not.toMatch(/\bverbo\b|\bsalvar_id\b/);
    });
  });

  it("aplicar de novo é no-op (mesmo md5); texto desconhecido da função = recusa `audg680_texto` e NADA muda", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      const m1 = await md5Vivo(c);
      await aplica680(c);
      expect(await md5Vivo(c)).toBe(m1);
      await c.query(`ALTER FUNCTION ${SIG} SET search_path = public, pg_temp`);
      const m2 = await md5Vivo(c);
      expect(m2).not.toBe(m1);
      await c.query("SAVEPOINT g");
      const e: any = await aplica680(c).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(e?.message).toMatch(/audg680_texto/);
      expect(await md5Vivo(c)).toBe(m2);
    });
  });

  it("a guarda recusa uma função de mesmo nome com OUTRA assinatura (`audg680_assinatura`) e a falta da UNIQUE de papel (`audg680_dep`)", async () => {
    await withTx(async (c) => {
      await c.query("CREATE FUNCTION public.admin_trocar_acesso(_x integer) RETURNS integer LANGUAGE sql AS 'SELECT 1'");
      await c.query("SAVEPOINT g");
      const e: any = await aplica680(c).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(e?.message).toMatch(/audg680_assinatura/);
    });
    await withTx(async (c) => {
      await c.query("ALTER TABLE public.user_roles DROP CONSTRAINT user_roles_user_id_role_key");
      await c.query("SAVEPOINT g");
      const e: any = await aplica680(c).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(e?.message).toMatch(/audg680_dep/);
      expect(await md5Vivo(c)).toBeNull();
    });
  });

  it("_down: so GUARDA (a função fica inerte para o site antigo); recusa se outra função a cita (`audg680d_em_uso`); texto estranho = `audg680d_texto`; sem a função = no-op", async () => {
    await withTx(async (c) => {
      await rodaArq(c, DOWN); // sem a função: no-op
      expect(await md5Vivo(c)).toBeNull();
      await aplica680(c);
      const m = await md5Vivo(c);
      await rodaArq(c, DOWN);
      expect(await md5Vivo(c)).toBe(m); // nada a desfazer
      await c.query("CREATE FUNCTION public.zz_cita_troca() RETURNS void LANGUAGE sql AS $$ SELECT public.admin_trocar_acesso(NULL, 'user', NULL, 'x', 'y', false) $$");
      await c.query("SAVEPOINT g");
      const e: any = await rodaArq(c, DOWN).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(e?.message).toMatch(/audg680d_em_uso/);
      await c.query("DROP FUNCTION public.zz_cita_troca()");
      await c.query(`ALTER FUNCTION ${SIG} SET search_path = public, pg_temp`);
      await c.query("SAVEPOINT g2");
      const e2: any = await rodaArq(c, DOWN).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g2");
      expect(e2?.message).toMatch(/audg680d_texto/);
    });
  });

  it("_down_drop: apaga a função; recusa se outra a cita ou se o texto é estranho; sem a função = no-op (idempotente)", async () => {
    await withTx(async (c) => {
      await rodaArq(c, DROP);
      await aplica680(c);
      expect(await md5Vivo(c)).not.toBeNull();
      await c.query("CREATE FUNCTION public.zz_cita_troca() RETURNS void LANGUAGE sql AS $$ SELECT public.admin_trocar_acesso(NULL, 'user', NULL, 'x', 'y', false) $$");
      await c.query("SAVEPOINT g");
      const e: any = await rodaArq(c, DROP).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(e?.message).toMatch(/audg680x_em_uso/);
      expect(await md5Vivo(c)).not.toBeNull();
      await c.query("DROP FUNCTION public.zz_cita_troca()");
      await rodaArq(c, DROP);
      expect(await md5Vivo(c)).toBeNull();
      await rodaArq(c, DROP); // de novo: no-op
      await aplica680(c);
      await c.query(`ALTER FUNCTION ${SIG} SET search_path = public, pg_temp`);
      await c.query("SAVEPOINT g2");
      const e2: any = await rodaArq(c, DROP).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT g2");
      expect(e2?.message).toMatch(/audg680x_texto/);
    });
  });

  it("banco antigo (sem a Auditoria nova) e banco novo (610000 + 620000): a função se aplica nos dois — não depende de nada da frente", async () => {
    await withTx(async (c) => {
      await voltaAudgSePreciso(c);
      await aplica680(c);
      expect(await md5Vivo(c)).not.toBeNull();
    });
    await withTx(async (c) => {
      await voltaAudgSePreciso(c);
      await aplicaAudg(c, "620000", { pular600: true });
      await aplica680(c);
      expect(await md5Vivo(c)).not.toBeNull();
    });
  });

  it("quem não é o servidor não executa: anon e authenticated levam 42501 (permission denied)", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      await semeia(c);
      for (const papel of ["anon", "authenticated"]) {
        await c.query("SAVEPOINT p");
        await c.query(`SET LOCAL ROLE ${papel}`);
        const e: any = await c.query("SELECT public.admin_trocar_acesso($1, 'tenant_admin', $2, $3, $4, false)", [ALVO, T, NOME, EMAIL]).then(() => null, (x) => x);
        await c.query("ROLLBACK TO SAVEPOINT p");
        expect(e?.code, papel).toBe("42501");
      }
      expect((await estado(c)).r).toEqual(["user"]);
    });
  });
});

// ───────────────────────── 2. o comportamento de hoje, para cada papel e loja ─────────────────────────
// A mesma troca pelo caminho ANTIGO (passos soltos) e pela função, na MESMA pessoa e a partir do MESMO estado (savepoint entre uma e outra): o estado final
// (cadastro + papéis) e as linhas da Auditoria (tabela, ação, loja, texto, de → para) têm de ser IGUAIS. Roda sobre o banco de hoje (fn_audit do 64º): a
// equivalência é do que o banco faz, não do que a Auditoria nova escreve (o autor está no grupo 4).
const CASOS: { nome: string; antes: { role: string; tenant: string | null; papeis: string[] }; pedido: Pedido; fica: { role: string; tenant: string | null } }[] = [
  { nome: "usuário da loja → admin da loja", antes: { role: "user", tenant: T, papeis: ["user"] }, pedido: { role: "tenant_admin", tenant: T }, fica: { role: "tenant_admin", tenant: T } },
  { nome: "admin da loja → usuário da loja (rebaixar)", antes: { role: "tenant_admin", tenant: T, papeis: ["tenant_admin"] }, pedido: { role: "user", tenant: T }, fica: { role: "user", tenant: T } },
  { nome: "usuário da loja → super admin: a loja some (super admin é global)", antes: { role: "user", tenant: T, papeis: ["user"] }, pedido: { role: "super_admin", tenant: T }, fica: { role: "super_admin", tenant: null } },
  { nome: "super admin sem loja → usuário da loja T (rebaixar e dar loja)", antes: { role: "super_admin", tenant: null, papeis: ["super_admin"] }, pedido: { role: "user", tenant: T }, fica: { role: "user", tenant: T } },
  { nome: "super admin sem loja → admin de OUTRA loja", antes: { role: "super_admin", tenant: null, papeis: ["super_admin"] }, pedido: { role: "tenant_admin", tenant: OUTRA_LOJA }, fica: { role: "tenant_admin", tenant: OUTRA_LOJA } },
  { nome: "super admin sem loja → super admin (nada muda no papel)", antes: { role: "super_admin", tenant: null, papeis: ["super_admin"] }, pedido: { role: "super_admin", tenant: T }, fica: { role: "super_admin", tenant: null } },
  { nome: "DOIS papéis hoje (user + tenant_admin) → fica só user", antes: { role: "user", tenant: T, papeis: ["user", "tenant_admin"] }, pedido: { role: "user", tenant: T }, fica: { role: "user", tenant: T } },
  { nome: "DOIS papéis hoje (user + tenant_admin) → fica só tenant_admin, em OUTRA loja", antes: { role: "user", tenant: T, papeis: ["user", "tenant_admin"] }, pedido: { role: "tenant_admin", tenant: OUTRA_LOJA }, fica: { role: "tenant_admin", tenant: OUTRA_LOJA } },
  { nome: "DOIS papéis hoje (user + super_admin) → fica só super_admin, sem loja", antes: { role: "user", tenant: T, papeis: ["user", "super_admin"] }, pedido: { role: "super_admin", tenant: T }, fica: { role: "super_admin", tenant: null } },
  { nome: "TRÊS papéis hoje → fica só user", antes: { role: "user", tenant: T, papeis: ["user", "tenant_admin", "super_admin"] }, pedido: { role: "user", tenant: T }, fica: { role: "user", tenant: T } },
  { nome: "mesmo papel e mesma loja (só o nome e o e-mail mudam)", antes: { role: "tenant_admin", tenant: T, papeis: ["tenant_admin"] }, pedido: { role: "tenant_admin", tenant: T, nome: "Nome novo", email: "novo-audg@teste.com" }, fica: { role: "tenant_admin", tenant: T } },
  { nome: "sem papel nenhum hoje → ganha o papel pedido", antes: { role: "user", tenant: T, papeis: [] }, pedido: { role: "user", tenant: T }, fica: { role: "user", tenant: T } },
  { nome: "nada muda (mesmos dados): nenhuma linha na Auditoria", antes: { role: "user", tenant: T, papeis: ["user"] }, pedido: { role: "user", tenant: T, nome: "Antes AUDG", email: "antes-audg@teste.com" }, fica: { role: "user", tenant: T } },
];

d("2. Mesmo resultado do caminho antigo, para cada papel e loja (cadastro, papéis e linhas da Auditoria)", () => {
  for (const cs of CASOS) {
    it(cs.nome, async () => {
      await withTx(async (c) => {
        await voltaAudgSePreciso(c); // o banco de hoje (o 64º)
        await aplica680(c);
        await semeiaSuper(c);
        await semeia(c, cs.antes);
        const log0 = await idsDoLog(c);
        await c.query("SAVEPOINT eq");
        ok(await legado(c, cs.pedido));
        const viaAntigo = { e: await estado(c), a: await linhasNovas(c, log0) };
        await c.query("ROLLBACK TO SAVEPOINT eq");
        expect(await estado(c)).toMatchObject({ u: { role: cs.antes.role, tenant_id: cs.antes.tenant } }); // voltou ao ponto de partida
        const r = ok(await troca(c, cs.pedido));
        const viaFuncao = { e: await estado(c), a: await linhasNovas(c, log0) };
        expect(viaFuncao).toEqual(viaAntigo);
        // e o que ficou é o que se esperava (não só "igual ao antigo")
        expect(viaFuncao.e.r).toEqual([cs.fica.role]);
        expect(viaFuncao.e.u).toMatchObject({ role: cs.fica.role, tenant_id: cs.fica.tenant, nome: cs.pedido.nome ?? NOME, email: cs.pedido.email ?? EMAIL });
        expect(r.depois).toMatchObject({ role: cs.fica.role, tenant_id: cs.fica.tenant, papeis: [cs.fica.role] });
        expect(r.antes).toMatchObject({ role: cs.antes.role, tenant_id: cs.antes.tenant, papeis: [...cs.antes.papeis].sort() });
      });
    });
  }

  it("o papel que a pessoa JÁ tem não é apagado nem regravado (só o que sobra sai; nenhuma linha de papel à toa)", async () => {
    await withTx(async (c) => {
      await voltaAudgSePreciso(c);
      await aplica680(c);
      await semeiaSuper(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user", "tenant_admin"] });
      const antes = (await c.query("SELECT id FROM public.user_roles WHERE user_id = $1 AND role = 'user'", [ALVO])).rows[0].id;
      ok(await troca(c, { role: "user", tenant: T }));
      expect((await c.query("SELECT id FROM public.user_roles WHERE user_id = $1", [ALVO])).rows.map((x) => x.id)).toEqual([antes]); // a MESMA linha
    });
  });

  it("pessoa que não existe em `users`: recusa clara `acesso_usuario_nao_encontrado` e nada é gravado (antes o papel era gravado calado)", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      await semeiaSuper(c);
      const log0 = await idsDoLog(c);
      const e = falha(await troca(c, { id: UID(899), role: "tenant_admin", tenant: T }));
      expect(e.code).toBe("P0001");
      expect(e.message).toMatch(/^acesso_usuario_nao_encontrado: /);
      expect((await estado(c, UID(899))).r).toEqual([]);
      expect(await linhasNovas(c, log0)).toEqual([]);
    });
  });

  it("pedidos inválidos: papel fora da lista, nome ou e-mail vazios, pessoa nula — P0001 em ASCII, nada gravado", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      await semeiaSuper(c);
      await semeia(c);
      const log0 = await idsDoLog(c);
      for (const [p, re] of [
        [{ role: "admin", tenant: T }, /^acesso_papel_invalido: admin/],
        [{ role: "root", tenant: T }, /^acesso_papel_invalido: root/],
        [{ role: "user", tenant: T, nome: "   " }, /^acesso_dados_invalidos/],
        [{ role: "user", tenant: T, email: "" }, /^acesso_dados_invalidos/],
      ] as [Pedido, RegExp][]) {
        const e = falha(await troca(c, p));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(re);
        expect(e.message).toMatch(/^[\x00-\x7f]*$/);
      }
      const e = falha(await comoSv(c, HDR, async () => (await c.query("SELECT public.admin_trocar_acesso(NULL, 'user', $1, $2, $3, false)", [T, NOME, EMAIL])).rows[0]));
      expect(e.message).toMatch(/^acesso_dados_invalidos/);
      expect((await estado(c)).r).toEqual(["user"]);
      expect(await linhasNovas(c, log0)).toEqual([]);
    });
  });
});

// ───────────────────────── 3. criar: o cadastro e o papel numa transação só ─────────────────────────
d("3. Criar (`_criar = true`): o cadastro e o papel saem juntos", () => {
  const NOVO = UID(850);
  const gotrue = async (c: Client) => {
    await semClaims(c);
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [NOVO, "novo-audg@teste.com"]);
    await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'user')", [NOVO]); // o que o gatilho do Auth (handle_new_user) grava
  };

  for (const [role, tenant, fica] of [
    ["user", T, T],
    ["tenant_admin", T, T],
    ["super_admin", T, null],
  ] as [string, string, string | null][]) {
    it(`papel ${role}: grava o cadastro (ativo) e deixa exatamente 1 papel, como o caminho antigo`, async () => {
      await withTx(async (c) => {
        await voltaAudgSePreciso(c);
        await aplica680(c);
        await semeiaSuper(c);
        await gotrue(c);
        const log0 = await idsDoLog(c);
        const r = ok(await troca(c, { id: NOVO, role, tenant, nome: "Novo AUDG", email: "novo-audg@teste.com", criar: true }));
        expect(r.antes).toBeNull();
        const e = await estado(c, NOVO);
        expect(e.u).toEqual({ nome: "Novo AUDG", email: "novo-audg@teste.com", role, tenant_id: fica });
        expect(e.r).toEqual([role]);
        expect((await um<{ ativo: boolean }>(c, "SELECT ativo FROM public.users WHERE id = $1", [NOVO])).ativo).toBe(true);
        const a = (await linhasNovas(c, log0)).map((x: any) => `${x.tabela}:${x.acao}`).sort();
        expect(a).toEqual(role === "user" ? ["users:criar"] : ["user_roles:criar", "user_roles:excluir", "users:criar"]); // o 'user' do Auth NÃO é apagado e regravado à toa
      });
    });
  }

  it("criar com a pessoa já cadastrada: `acesso_usuario_ja_existe` e nada muda", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      await semeiaSuper(c);
      await semeia(c);
      const e = falha(await troca(c, { role: "tenant_admin", tenant: T, criar: true }));
      expect(e.message).toMatch(/^acesso_usuario_ja_existe: /);
      expect((await estado(c)).r).toEqual(["user"]);
    });
  });

  it("criar sem o login no Auth: a chave estrangeira recusa e nada fica pela metade (cadastro e papel voltam juntos)", async () => {
    await withTx(async (c) => {
      await aplica680(c);
      await semeiaSuper(c);
      const e = falha(await troca(c, { id: UID(851), role: "user", tenant: T, criar: true }));
      expect(e.code).toBe("23503");
      expect((await estado(c, UID(851)))).toEqual({ u: null, r: [] });
    });
  });
});

// ───────────────────────── 4. tudo ou nada, e o AUTOR ─────────────────────────
d("4. Tudo ou nada com a Auditoria recusando — e o autor e o clique chegam ao banco", () => {
  const preparaAuditoria = async (c: Client) => {
    await voltaAudgSePreciso(c);
    await aplicaAudg(c, "620000", { pular600: true });
    await aplica680(c);
    await semeiaSuper(c);
  };

  it("a Auditoria recusa o papel NOVO: `users` NÃO fica trocado e o papel de antes continua (nenhum desfazer à mão)", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'criar')");
      const e = falha(await troca(c, { role: "tenant_admin", tenant: OUTRA_LOJA, nome: "Nome novo" }));
      expect(e.message).toMatch(/^auditoria_obrigatoria: user_roles/);
      expect(await estado(c)).toMatchObject({ u: { role: "user", tenant_id: T, nome: "Antes AUDG" }, r: ["user"] });
    });
  });

  it("a Auditoria recusa a REMOÇÃO do papel antigo (2º passo): o papel novo que já tinha entrado volta junto — nunca ficam dois", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'excluir')");
      const e = falha(await troca(c, { role: "tenant_admin", tenant: T }));
      expect(e.message).toMatch(/^auditoria_obrigatoria: user_roles/);
      expect(await estado(c)).toMatchObject({ u: { role: "user" }, r: ["user"] });
    });
  });

  it("a Auditoria recusa o `users` (1º passo): nada é gravado, nem papel", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      await forca(c, "NOT (tabela = 'users' AND acao = 'editar')");
      const e = falha(await troca(c, { role: "tenant_admin", tenant: T }));
      expect(e.message).toMatch(/^auditoria_obrigatoria: users/);
      expect(await estado(c)).toMatchObject({ u: { role: "user" }, r: ["user"] });
    });
  });

  it("criar com a Auditoria recusando o papel: o cadastro novo também volta (nada de usuário criado pela metade)", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      const NOVO = UID(852);
      await c.query("INSERT INTO auth.users (id, email) VALUES ($1, 'n852@teste.com')", [NOVO]);
      await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'user')", [NOVO]);
      await forca(c, "NOT (tabela = 'user_roles' AND acao = 'criar' AND descricao LIKE '%\"tenant_admin\"')");
      const e = falha(await troca(c, { id: NOVO, role: "tenant_admin", tenant: T, nome: "Novo", email: "n852@teste.com", criar: true }));
      expect(e.message).toMatch(/^auditoria_obrigatoria: user_roles/);
      expect(await estado(c, NOVO)).toEqual({ u: null, r: ["user"] }); // só o que o Auth já tinha gravado
    });
  });

  it("o AUTOR e o clique: as linhas de `users` e de `user_roles` saem com o super admin do cabeçalho, origem `pessoa`, o MESMO salvar_id e a loja NOVA nas linhas de papel", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      ok(await troca(c, { role: "tenant_admin", tenant: OUTRA_LOJA }));
      const ls = (await c.query("SELECT tabela, acao, user_id, user_nome, origem, motivo, salvar_id, tenant_id FROM public.audit_log WHERE salvar_id = $1 ORDER BY tabela, acao", [SV])).rows;
      expect(ls.map((l) => `${l.tabela}:${l.acao}`)).toEqual(["user_roles:criar", "user_roles:excluir", "users:editar"]);
      for (const l of ls) expect(l).toMatchObject({ user_id: SUPER, user_nome: "Super AUDG", origem: "pessoa", motivo: null, salvar_id: SV, tenant_id: OUTRA_LOJA });
    });
  });

  it("com a 690000 LIGADA: com o cabeçalho passa (mesmo autor); sem cabeçalho a troca INTEIRA é recusada (`auditoria_sem_autor`) e nada muda; autor que não existe também", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await rodaArq(c, AUDG_ARQUIVOS["690000"].mig);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      const sem = falha(await troca(c, { role: "tenant_admin", tenant: T }, { ator: null, salvar: SV }));
      expect(sem.message).toMatch(/^auditoria_sem_autor: /);
      expect(await estado(c)).toMatchObject({ u: { role: "user" }, r: ["user"] });
      const falso = falha(await troca(c, { role: "tenant_admin", tenant: T }, { ator: UID(898), salvar: SV }));
      expect(falso.message).toMatch(/^auditoria_sem_autor: /);
      expect(await estado(c)).toMatchObject({ u: { role: "user" }, r: ["user"] });
      ok(await troca(c, { role: "tenant_admin", tenant: T }));
      expect(await estado(c)).toMatchObject({ u: { role: "tenant_admin" }, r: ["tenant_admin"] });
      const semAutor = (await c.query("SELECT 1 FROM public.audit_log WHERE salvar_id = $1 AND (user_id IS DISTINCT FROM $2 OR origem <> 'pessoa')", [SV, SUPER])).rowCount;
      expect(semAutor).toBe(0);
    });
  });

  it("um login COMUM não consegue forjar o autor pela função (nem a executa); e o cabeçalho de um autor é jogado fora quando a chave não é a de serviço", async () => {
    await withTx(async (c) => {
      await preparaAuditoria(c);
      await semeia(c, { role: "user", tenant: T, papeis: ["user"] });
      await setClaims(c, { sub: UID(802), role: "authenticated" });
      await setHeaders(c, { "x-sistrama-ator": SUPER });
      await c.query("SAVEPOINT p");
      await c.query("SET LOCAL ROLE authenticated");
      const e: any = await c.query("SELECT public.admin_trocar_acesso($1, 'super_admin', $2, $3, $4, false)", [ALVO, T, NOME, EMAIL]).then(() => null, (x) => x);
      await c.query("ROLLBACK TO SAVEPOINT p");
      expect(e?.code).toBe("42501");
      expect((await estado(c)).r).toEqual(["user"]);
    });
  });
});

// ───────────────────────── 5. duas trocas ao mesmo tempo: 2 conexões REAIS ─────────────────────────
// A 2ª conexão só enxerga o que foi COMMITADO. Por isso (e só aqui): a pessoa de teste é gravada de verdade (com marca própria, apagada no fim, só em
// 127.0.0.1:54422) e a função entra como `pg_temp.admin_trocar_acesso`, criada em cada sessão a partir do TEXTO da migration (nada de DDL no schema `public`;
// a função some quando a sessão fecha). O que se prova é o corpo da função: a trava da linha de `users`, a 2ª troca esperando a 1ª.
const CONC_ALVO = UID(870);
const CONC_EMAIL = "zz-conc-audg@teste.com";
function corpoTemporario(): string {
  const t = lerArquivo(MIG);
  const ini = t.indexOf("CREATE OR REPLACE FUNCTION public.admin_trocar_acesso(");
  const fim = t.indexOf("$function$;", t.indexOf("AS $function$", ini));
  expect(ini, "inicio da funcao").toBeGreaterThan(-1);
  expect(fim, "fim da funcao").toBeGreaterThan(ini);
  return t.slice(ini, fim + "$function$;".length).replace("public.admin_trocar_acesso(", "pg_temp.admin_trocar_acesso(");
}
function destinoLocalUnico(): boolean {
  try {
    const { host, port } = parseConnectionString(dbUrl());
    return host === "127.0.0.1" && port === "54422";
  } catch {
    return false;
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dispara = <R,>(p: Promise<R>): Promise<{ ok: true; r: R } | { ok: false; erro: any }> => p.then((r) => ({ ok: true as const, r }), (erro) => ({ ok: false as const, erro }));

d("5. Duas trocas da mesma pessoa ao mesmo tempo (2 conexões reais, COMMIT de verdade na cópia local)", () => {
  const rodaConc = RODA && destinoLocalUnico();
  const itc = rodaConc ? it : it.skip;

  /**
   * Ids das LINHAS de `user_roles` que a pessoa de teste teve nesta cena. A Auditoria de `user_roles` guarda o id da linha do papel (não o da
   * pessoa): é por esses ids (e pelo id da pessoa, nas linhas de `users`) que a limpeza acha o que apagar da `audit_log` — e SÓ isso, sem
   * "foto" do que já existia e sem tocar em linha que outra sessão tenha gravado.
   */
  let vistos = new Set<string>();

  /** A limpeza da cena: apaga a pessoa de teste e a Auditoria dela, confere que nada ficou e DEVOLVE os erros (nada é engolido). */
  async function limpa(a: Client, b: Client, obs: Client): Promise<string[]> {
    const falhas: string[] = [];
    const passo = async (nome: string, f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e: any) {
        falhas.push(`${nome}: ${e?.message ?? e}`);
      }
    };
    const filtroAuditoria = "(tabela = 'users' AND registro_id = $1) OR (tabela = 'user_roles' AND registro_id = ANY($2::uuid[]))";
    await passo("ROLLBACK da conexão A", () => a.query("ROLLBACK"));
    await passo("ROLLBACK da conexão B", () => b.query("ROLLBACK"));
    await passo("anotar os papéis que sobraram", async () => {
      for (const x of (await obs.query("SELECT id FROM public.user_roles WHERE user_id = $1", [CONC_ALVO])).rows) vistos.add(x.id);
    });
    await passo("apagar os papéis da pessoa de teste", () => obs.query("DELETE FROM public.user_roles WHERE user_id = $1", [CONC_ALVO]));
    await passo("apagar a pessoa de teste (users)", () => obs.query("DELETE FROM public.users WHERE id = $1", [CONC_ALVO]));
    await passo("apagar a pessoa de teste (auth.users)", () => obs.query("DELETE FROM auth.users WHERE id = $1", [CONC_ALVO]));
    await passo("apagar a Auditoria da pessoa de teste", () => obs.query(`DELETE FROM public.audit_log WHERE ${filtroAuditoria}`, [CONC_ALVO, [...vistos]]));
    await passo("conferir que nada da pessoa de teste ficou", async () => {
      const r = (
        await obs.query(
          `SELECT (SELECT count(*) FROM public.users WHERE id = $1) AS users, (SELECT count(*) FROM public.user_roles WHERE user_id = $1) AS papeis,
                  (SELECT count(*) FROM auth.users WHERE id = $1) AS login, (SELECT count(*) FROM public.audit_log WHERE ${filtroAuditoria}) AS auditoria`,
          [CONC_ALVO, [...vistos]],
        )
      ).rows[0];
      if (Number(r.users) + Number(r.papeis) + Number(r.login) + Number(r.auditoria) > 0) throw new Error(`sobrou da pessoa de teste: ${JSON.stringify(r)}`);
    });
    for (const [nome, cl] of [["A", a], ["B", b], ["observadora", obs]] as const) await passo(`fechar a conexão ${nome}`, () => cl.end());
    return falhas;
  }

  async function cena(corpo: (a: Client, b: Client, obs: Client) => Promise<void>) {
    vistos = new Set();
    const novo = async () => {
      const cl = new Client({ connectionString: dbUrl(), ssl: false });
      await cl.connect();
      return cl;
    };
    const a = await novo();
    const b = await novo();
    const obs = await novo();
    let falhouCorpo = false;
    let falhaDoCorpo: unknown = null;
    try {
      for (const cl of [a, b]) {
        await cl.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role: "service_role" })]);
        await cl.query("SELECT set_config('request.headers', $1, false)", [JSON.stringify({ "x-sistrama-ator": SUPER, "x-sistrama-salvar": SV })]);
        await cl.query(corpoTemporario());
      }
      await corpo(a, b, obs);
    } catch (e) {
      falhouCorpo = true;
      falhaDoCorpo = e;
    }
    const falhasDaLimpeza = await limpa(a, b, obs);
    if (falhasDaLimpeza.length) {
      const l = new Error(`a limpeza do grupo 5 falhou (a pessoa de teste ${CONC_ALVO} pode ter ficado na cópia local): ${falhasDaLimpeza.join(" | ")}`);
      if (falhouCorpo) throw new AggregateError([falhaDoCorpo, l], "o teste falhou e a limpeza também");
      throw l;
    }
    if (falhouCorpo) throw falhaDoCorpo;
  }
  const semeiaCommitado = async (cl: Client, papeis: string[], role = "user") => {
    await cl.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [CONC_ALVO, CONC_EMAIL]);
    await cl.query("INSERT INTO public.users (id, tenant_id, nome, email, role) VALUES ($1, $2, 'ZZ CONC AUDG', $3, $4)", [CONC_ALVO, T, CONC_EMAIL, role]);
    for (const p of papeis) vistos.add((await cl.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2) RETURNING id", [CONC_ALVO, p])).rows[0].id);
  };
  /**
   * A troca e a leitura dos papéis da pessoa vão na MESMA mensagem (o servidor as executa numa transação só, com a pessoa travada pela função):
   * a outra conexão não consegue apagar o papel que acabou de nascer antes de o id dele ser anotado em `vistos`. Devolve o resultado da troca.
   */
  const chama = async (cl: Client, role: string, tenant: string | null) => {
    const lit = (v: string) => cl.escapeLiteral(v);
    const rs = (await cl.query(
      `SELECT pg_temp.admin_trocar_acesso(${lit(CONC_ALVO)}::uuid, ${lit(role)}, ${tenant ? `${lit(tenant)}::uuid` : "NULL::uuid"}, 'ZZ CONC AUDG', ${lit(CONC_EMAIL)}, false) AS r;
       SELECT id FROM public.user_roles WHERE user_id = ${lit(CONC_ALVO)}::uuid`,
    )) as unknown as { rows: any[] }[];
    for (const x of rs[1].rows) vistos.add(x.id);
    return rs[0];
  };
  const lido = async (cl: Client) => ({
    u: (await cl.query("SELECT role, tenant_id FROM public.users WHERE id = $1", [CONC_ALVO])).rows[0],
    r: (await cl.query("SELECT role::text AS role FROM public.user_roles WHERE user_id = $1 ORDER BY 1", [CONC_ALVO])).rows.map((x) => x.role as string),
  });
  /** Espera a conexão `pid` ficar presa numa trava (vista pela observadora) ou estourar o tempo. */
  async function presa(obs: Client, pid: number, ms = 8000): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const r = await obs.query("SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'", [pid]);
      if (r.rowCount) return true;
      await sleep(40);
    }
    return false;
  }

  itc("a 2ª troca ESPERA a 1ª terminar (trava da linha de `users`) e, no fim, há exatamente 1 papel e `users.role` é o dele — tenant_admin e super_admin ao mesmo tempo", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user"]);
      const pidB = (await b.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
      await a.query("BEGIN");
      await chama(a, "tenant_admin", T); // a 1ª troca, ainda sem COMMIT
      let terminou = false;
      const pb = dispara(chama(b, "super_admin", T).then((r) => ((terminou = true), r))); // a 2ª, em outra conexão
      expect(await presa(obs, pidB), "a 2ª troca tem de ficar presa na trava da pessoa").toBe(true);
      expect(terminou).toBe(false);
      await a.query("COMMIT");
      const rb = await pb;
      expect(rb.ok, JSON.stringify((rb as any).erro?.message)).toBe(true);
      const f = await lido(obs);
      expect(f.r).toEqual(["super_admin"]); // a ÚLTIMA vale; nunca os dois
      expect(f.u).toEqual({ role: "super_admin", tenant_id: null });
    });
  });

  itc("a mesma troca ao mesmo tempo: nenhuma das duas dá erro de 'valor duplicado' e fica 1 papel só", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user"]);
      const pidB = (await b.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
      await a.query("BEGIN");
      await chama(a, "tenant_admin", T);
      const pb = dispara(chama(b, "tenant_admin", T));
      expect(await presa(obs, pidB)).toBe(true);
      await a.query("COMMIT");
      expect((await pb).ok).toBe(true);
      expect(await lido(obs)).toEqual({ u: { role: "tenant_admin", tenant_id: T }, r: ["tenant_admin"] });
    });
  });

  itc("quem já tinha DOIS papéis: duas trocas ao mesmo tempo (user e tenant_admin) terminam com 1 papel", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user", "tenant_admin"]);
      const pidB = (await b.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
      await a.query("BEGIN");
      await chama(a, "user", T);
      const pb = dispara(chama(b, "tenant_admin", T));
      expect(await presa(obs, pidB)).toBe(true);
      await a.query("COMMIT");
      expect((await pb).ok).toBe(true);
      expect(await lido(obs)).toEqual({ u: { role: "tenant_admin", tenant_id: T }, r: ["tenant_admin"] });
    });
  });

  itc("o pedido que, sobre o estado de ANTES, não mudaria nada TAMBÉM espera a 1ª troca (a trava vem antes de qualquer leitura) e vale depois dela", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user"]);
      const pidB = (await b.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
      await a.query("BEGIN");
      await chama(a, "tenant_admin", T); // a 1ª troca promove, ainda sem COMMIT
      let terminou = false;
      const pb = dispara(chama(b, "user", T).then((r) => ((terminou = true), r))); // a 2ª pede o que a pessoa tinha: sem a trava, "nada a fazer" e termina na hora
      expect(await presa(obs, pidB), "a 2ª troca tem de esperar a pessoa, mesmo sem nada a mudar sobre o estado antigo").toBe(true);
      expect(terminou).toBe(false);
      await a.query("COMMIT");
      expect((await pb).ok).toBe(true);
      expect(await lido(obs)).toEqual({ u: { role: "user", tenant_id: T }, r: ["user"] }); // a ÚLTIMA pedida vale
    });
  });

  itc("a 1ª troca DESFEITA (rollback) deixa a 2ª valer sozinha, sobre o estado de antes", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user"]);
      const pidB = (await b.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
      await a.query("BEGIN");
      await chama(a, "super_admin", T);
      const pb = dispara(chama(b, "tenant_admin", T));
      expect(await presa(obs, pidB)).toBe(true);
      await a.query("ROLLBACK");
      expect((await pb).ok).toBe(true);
      expect(await lido(obs)).toEqual({ u: { role: "tenant_admin", tenant_id: T }, r: ["tenant_admin"] });
    });
  });

  itc("corrida solta, 12 vezes (sem orquestrar a ordem): sempre exatamente 1 papel e `users.role` igual a ele", async () => {
    await cena(async (a, b, obs) => {
      await semeiaCommitado(a, ["user"]);
      const alvos: [string, string][] = [["tenant_admin", "super_admin"], ["super_admin", "user"], ["user", "tenant_admin"], ["tenant_admin", "tenant_admin"]];
      for (let i = 0; i < 12; i++) {
        const [x, y] = alvos[i % alvos.length];
        const rs = await Promise.all([dispara(chama(a, x, T)), dispara(chama(b, y, T))]);
        for (const r of rs) expect(r.ok, JSON.stringify((r as any).erro?.message)).toBe(true);
        const f = await lido(obs);
        expect(f.r, `rodada ${i}`).toHaveLength(1);
        expect(f.r[0], `rodada ${i}`).toBe(f.u.role);
        expect([x, y]).toContain(f.u.role);
        expect(f.u.tenant_id).toBe(f.u.role === "super_admin" ? null : T);
      }
    });
  });
});
