/**
 * Auditoria global — Task 1 (Deploy B): a permissão "Ver Auditoria" (chave `auditoria`) NASCE PROTEGIDA no banco, ANTES de existir em qualquer tela.
 * Migration `supabase/migrations/20261231600000_auditoria_permissao_guarda.sql` (+ `_down`); plano `docs/superpowers/plans/2026-12-18-auditoria-global.md`
 * (D2, RF-2). Só super admin grava a linha em `user_permissions`; o papel NUNCA a carrega; gravação sem JWT de super admin é ignorada em silêncio —
 * a regra que a Integração já tem, estendida a `auditoria` e `auditoria:*` por troca exata em `fn_integracao_perm_user`/`fn_integracao_perm_papel`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. A 600000 NUNCA é aplicada de vez: `aplica600` lê o arquivo da migration e o aplica DENTRO
 * da txn do teste (`aplicarArquivo`, sem BEGIN/COMMIT, nunca `\i`). Enquanto o arquivo não existe, `aplica600` não faz nada e a bateria roda
 * contra o banco SEM a proteção — é o vermelho "o admin da loja gravou 1 linha", não "arquivo não achado".
 *
 * A bateria roda para as DUAS chaves (`integracao` e `auditoria`): a metade `integracao` é a prova de que as regras de hoje seguem iguais DEPOIS da
 * 600000 (a suíte `integracao-permissao-super.test.ts` sozinha não prova isso: ela não enxerga a 600000, que só vive dentro da txn deste arquivo).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, comoUsuario, semUsuario, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231600000_auditoria_permissao_guarda.sql";
const DOWN = "supabase/rollback/20261231600000_auditoria_permissao_guarda_down.sql";
const SIG_USER = "public.fn_integracao_perm_user()";
const SIG_PAPEL = "public.fn_integracao_perm_papel()";
const SIG_PODE = "public._auditoria_pode()";
/** md5(pg_get_functiondef): ANTES = produção/cópia de hoje (plano, base b24a7a02); DEPOIS = o que a 600000 deixa. Regerou a migration → atualize aqui. */
const MD5 = {
  user: { antes: "76ac18993bc8e664ebe7edcf25d29cf9", depois: "3c54014ba43ffeacf4d8bd308ad358d9" },
  papel: { antes: "18b6e1f1e4886204d7116a03356ab7fe", depois: "d897aad745f7ea4700434f90179b952b" },
} as const;

// usuários de teste (criados na txn)
const ID = (n: number) => `a0d70000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TA = ID(1); // admin da loja (tenant_admin)
const X = ID(2); // usuário comum (alvo)
const Y = ID(3); // usuário comum (2º alvo)
const Z = ID(4); // usuário comum (3º)

type Skip = () => void;

// ───────────────────────── infraestrutura ─────────────────────────
const md5Vivo = async (c: Client, sig: string): Promise<string> =>
  (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m;
const defVivo = async (c: Client, sig: string): Promise<string> =>
  (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) AS d`, [sig])).d;
const md5Texto = (s: string): string => createHash("md5").update(s).digest("hex");
const temPode = async (c: Client): Promise<boolean> =>
  (await um<{ ok: boolean }>(c, `SELECT to_regprocedure('${SIG_PODE}') IS NOT NULL AS ok`)).ok;

async function estado(c: Client): Promise<"antes" | "depois" | "misto"> {
  const u = await md5Vivo(c, SIG_USER);
  const p = await md5Vivo(c, SIG_PAPEL);
  if (u === MD5.user.antes && p === MD5.papel.antes) return "antes";
  if (u === MD5.user.depois && p === MD5.papel.depois) return "depois";
  return "misto";
}
/** Devolve as travas da suíte (as migrations fazem `SET LOCAL lock_timeout`, que vale para a txn inteira). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
}
/** Deixa a 600000 viva NESTA txn. Sem o arquivo no disco = no-op (o teste então roda sem a proteção e falha pelo motivo certo). */
async function aplica600(c: Client): Promise<void> {
  if (!existsSync(ROOT + MIG)) return;
  if (!((await estado(c)) === "depois" && (await temPode(c)))) await aplicarArquivo(c, MIG);
  await zeraTravas(c);
}
/** O `_down` recusa enquanto outra função de `public` citar `_auditoria_pode` (ex.: a `auditoria_listar` da Task 4). */
async function podeVoltar(c: Client): Promise<boolean> {
  const r = await um<{ n: string }>(c,
    `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname <> '_auditoria_pode' AND prosrc ~ '_auditoria_pode'`);
  return r.n === "0";
}
/** Deixa o banco no ANTES nesta txn (volta pelo `_down` se a 600000 está viva). false = o `_down` recusaria; o teste pula. */
async function garanteAntes(c: Client): Promise<boolean> {
  if (!((await estado(c)) === "antes" && !(await temPode(c)))) {
    if (!(await podeVoltar(c))) return false;
    await aplicarArquivo(c, DOWN);
    await zeraTravas(c);
    expect(await estado(c)).toBe("antes");
  }
  // com a 600000 viva de verdade na cópia, o super admin pode já ter linhas `auditoria`: a ida recusaria por causa delas e os casos contam as suas
  // (só nesta txn, que é revertida)
  await c.query(`DELETE FROM public.user_permissions WHERE pagina LIKE 'auditoria%'`);
  await c.query(`DELETE FROM public.papel_permissoes WHERE pagina LIKE 'auditoria%'`);
  return true;
}
async function antesOuPula(c: Client, skip: Skip): Promise<void> {
  if (!(await garanteAntes(c))) skip();
}
async function erro(c: Client, sql: string, params: unknown[] = []): Promise<{ code: string; message: string }> {
  await c.query("SAVEPOINT audg_e");
  try {
    await c.query(sql, params);
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT audg_e");
    return { code: e.code, message: e.message };
  }
  await c.query("RELEASE SAVEPOINT audg_e");
  throw new Error(`esperava erro em: ${sql}`);
}
async function aplicaEErro(c: Client, rel: string): Promise<{ code: string; message: string }> {
  try {
    await aplicarArquivo(c, rel);
  } catch (e: any) {
    await zeraTravas(c);
    return { code: e.code, message: e.message };
  }
  throw new Error(`esperava erro ao aplicar ${rel}`);
}
async function criaUsuario(c: Client, uid: string, o: { tenantAdmin?: boolean; papel?: string } = {}): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, papel_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, papel_id = excluded.papel_id`,
    [uid, T, `${uid}@teste`, `Teste AUDG ${uid.slice(-2)}`, o.papel ?? null],
  );
  if (o.tenantAdmin) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [uid]);
}
async function como(c: Client, uid: string): Promise<void> {
  await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: "authenticated" })]);
}
/** Roda `fn` com a ROLE do Postgres trocada (RLS e ACL valem) e SEMPRE volta à role da txn. */
async function comoRole<R>(c: Client, role: "authenticated" | "service_role" | "anon", fn: () => Promise<R>): Promise<R> {
  await c.query("SAVEPOINT audg_r");
  await c.query(`SET LOCAL ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT audg_r");
  }
}
/** Grava a linha COMO o super admin (USER_TESTE) — a única forma de a chave entrar. Deixa o JWT = super admin. */
async function concedePeloSuper(c: Client, uid: string, pagina: string, ver = true, editar = false): Promise<void> {
  await comoUsuario(c, U);
  await c.query(
    `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`,
    [uid, T, pagina, ver, editar],
  );
}
async function permsDe(c: Client, uid: string): Promise<Record<string, [boolean, boolean]>> {
  const r = await c.query(`SELECT pagina, pode_ver, pode_editar FROM public.user_permissions WHERE user_id = $1 ORDER BY pagina`, [uid]);
  return Object.fromEntries(r.rows.map((x) => [x.pagina, [x.pode_ver, x.pode_editar]]));
}
async function setPerms(c: Client, uid: string, perms: Array<{ pagina: string; ver: boolean; editar: boolean }>): Promise<void> {
  await c.query(`SELECT public.set_user_permissions($1, $2, $3::jsonb)`, [
    uid, T, JSON.stringify(perms.map((p) => ({ pagina: p.pagina, pode_ver: p.ver, pode_editar: p.editar }))),
  ]);
}
async function salvaPapel(c: Client, nome: string, paginas: string[]): Promise<string> {
  const payload = JSON.stringify(paginas.map((pagina) => ({ pagina, pode_ver: true, pode_editar: true })));
  return (await um<{ id: string }>(c, `SELECT public.salvar_papel(NULL, $1, $2, NULL, $3::jsonb) AS id`, [T, nome, payload])).id;
}
async function paginasDoPapel(c: Client, ...ids: string[]): Promise<string[]> {
  return (await c.query(`SELECT pagina FROM public.papel_permissoes WHERE papel_id = ANY($1::uuid[]) ORDER BY pagina`, [ids])).rows.map((x) => x.pagina);
}
async function retrato(c: Client) {
  return um<{ u: string; p: string; f: string; tg: string; pode: boolean }>(c,
    `SELECT md5(pg_get_functiondef('${SIG_USER}'::regprocedure)) AS u, md5(pg_get_functiondef('${SIG_PAPEL}'::regprocedure)) AS p,
            (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace) AS f,
            (SELECT string_agg(md5(pg_get_triggerdef(t.oid)), '|' ORDER BY t.tgname, k.relname) FROM pg_trigger t
              JOIN pg_class k ON k.oid = t.tgrelid WHERE k.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS tg,
            to_regprocedure('${SIG_PODE}') IS NOT NULL AS pode`);
}
/** `CREATE OR REPLACE FUNCTION public.<nome>(` … `$function$;` do arquivo, no formato de pg_get_functiondef (termina em "$function$\n"). */
function textoDoArquivo(rel: string, nome: string): string {
  const s = readFileSync(`${ROOT}${rel}`, "utf8");
  const i = s.indexOf(`\nCREATE OR REPLACE FUNCTION public.${nome}(`) + 1;
  const f = s.indexOf("$function$;", i);
  if (i === 0 || f < 0) throw new Error(`${rel}: CREATE OR REPLACE de ${nome} não achado`);
  return s.slice(i, f + "$function$".length) + "\n";
}

// ───────────────────────── a bateria, por chave ─────────────────────────
describe.skipIf(!hasDb || !ehBancoLocal())("auditoria global T1 — a permissão nasce protegida (600000)", () => {
  for (const K of ["integracao", "auditoria"] as const) {
    describe(`chave \`${K}\``, () => {
      it("admin da loja NÃO concede pelo set_user_permissions (a chave e `chave:*` caem em silêncio; o resto grava) nem por INSERT direto", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, TA, { tenantAdmin: true });
          await criaUsuario(c, X);
          await como(c, TA);
          await setPerms(c, X, [
            { pagina: K, ver: true, editar: true },
            { pagina: `${K}:sub`, ver: true, editar: true },
            { pagina: "criacao_planejamento", ver: true, editar: false },
          ]);
          expect(await permsDe(c, X)).toEqual({ criacao_planejamento: [true, false] });
          // INSERT direto pela API (role authenticated, RLS do admin da loja): 0 linhas
          const ins = await comoRole(c, "authenticated", () =>
            c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [X, T, K]));
          const ins2 = await comoRole(c, "authenticated", () =>
            c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [X, T, `${K}:sub`]));
          expect([ins.rowCount, ins2.rowCount]).toEqual([0, 0]);
          expect(await permsDe(c, X)).toEqual({ criacao_planejamento: [true, false] });
        });
      });

      it("a linha dada pelo super admin sobrevive ao admin da loja: set_user_permissions sem a chave, UPDATE, DELETE e renomear para a chave são ignorados", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, TA, { tenantAdmin: true });
          await criaUsuario(c, X);
          await concedePeloSuper(c, X, K, true, false);
          await como(c, TA);
          // 1) payload do admin da loja COM a chave ver+editar → fica a do super (ver-só)
          await setPerms(c, X, [{ pagina: K, ver: true, editar: true }, { pagina: "criacao_planejamento", ver: true, editar: true }]);
          expect(await permsDe(c, X)).toEqual({ criacao_planejamento: [true, true], [K]: [true, false] });
          // 2) payload SEM a chave (o admin "desmarca") → a do super continua
          await setPerms(c, X, [{ pagina: "cadastro_tecidos", ver: true, editar: false }]);
          expect(await permsDe(c, X)).toEqual({ cadastro_tecidos: [true, false], [K]: [true, false] });
          // 3) escrita DIRETA como authenticated (RLS do admin da loja): UPDATE/DELETE/renomear ignorados
          const r = await comoRole(c, "authenticated", async () => [
            (await c.query(`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = $2`, [X, K])).rowCount,
            (await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [X, K])).rowCount,
            (await c.query(`UPDATE public.user_permissions SET pagina = $2 WHERE user_id = $1 AND pagina = 'cadastro_tecidos'`, [X, K])).rowCount,
          ]);
          expect(r).toEqual([0, 0, 0]);
          // 4) e sair DA chave (renomear a linha do super para outra página) também é ignorado
          const sai = await c.query(`UPDATE public.user_permissions SET pagina = 'outra_pagina' WHERE user_id = $1 AND pagina = $2`, [X, K]);
          expect(sai.rowCount).toBe(0);
          expect(await permsDe(c, X)).toEqual({ cadastro_tecidos: [true, false], [K]: [true, false] });
          // 5) passar a linha do super para OUTRO usuário e upsert por cima dela (direto, como o admin da loja): ignorados
          await criaUsuario(c, Y);
          const r2 = await comoRole(c, "authenticated", async () => [
            (await c.query(`UPDATE public.user_permissions SET user_id = $3 WHERE user_id = $1 AND pagina = $2`, [X, K, Y])).rowCount,
            (await c.query(
              `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)
               ON CONFLICT (user_id, pagina) DO UPDATE SET pode_editar = true`, [X, T, K])).rowCount,
          ]);
          expect(r2).toEqual([0, 0]);
          expect(await permsDe(c, X)).toEqual({ cadastro_tecidos: [true, false], [K]: [true, false] });
          expect(await permsDe(c, Y)).toEqual({});
        });
      });

      it("super admin concede e retira (set_user_permissions e INSERT direto); `chave:sub` também; quem recebeu tem a linha", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, X);
          await criaUsuario(c, Y);
          await comoUsuario(c, U);
          await setPerms(c, X, [{ pagina: K, ver: true, editar: true }, { pagina: `${K}:sub`, ver: true, editar: false }, { pagina: "criacao_planejamento", ver: true, editar: false }]);
          expect(await permsDe(c, X)).toEqual({ criacao_planejamento: [true, false], [K]: [true, true], [`${K}:sub`]: [true, false] });
          await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [Y, T, K]);
          expect(await permsDe(c, Y)).toEqual({ [K]: [true, false] });
          // retira pelo set_user_permissions (sem a chave) e por DELETE direto
          await setPerms(c, X, [{ pagina: "criacao_planejamento", ver: true, editar: false }]);
          expect(await permsDe(c, X)).toEqual({ criacao_planejamento: [true, false] });
          expect((await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [Y, K])).rowCount).toBe(1);
          expect(await permsDe(c, Y)).toEqual({});
        });
      });

      it("o papel NUNCA carrega a chave: salvar_papel (admin da loja e super admin), INSERT e UPDATE direto (nem o super) — o resto do papel grava", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, TA, { tenantAdmin: true });
          await como(c, TA);
          const p1 = await salvaPapel(c, "Papel AUDG loja", [K, `${K}:sub`, "criacao_planejamento"]);
          await comoUsuario(c, U);
          const p2 = await salvaPapel(c, "Papel AUDG super", [K, `${K}:sub`, "criacao_planejamento"]);
          expect(await paginasDoPapel(c, p1, p2)).toEqual(["criacao_planejamento", "criacao_planejamento"]);
          // direto, como o super admin: INSERT e UPDATE (renomear) ignorados
          const ins = await c.query(
            `INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [p2, T, K]);
          const upd = await c.query(`UPDATE public.papel_permissoes SET pagina = $2 WHERE papel_id = $1`, [p2, K]);
          expect([ins.rowCount, upd.rowCount]).toEqual([0, 0]);
          expect(await paginasDoPapel(c, p1, p2)).toEqual(["criacao_planejamento", "criacao_planejamento"]);
          // usuário do papel não ganha a chave
          await criaUsuario(c, X, { papel: p1 });
          await como(c, X);
          expect(await um(c, `SELECT count(*)::int AS n FROM public._perm_efetiva($1) WHERE pagina = $2`, [X, K])).toEqual({ n: 0 });
        });
      });

      it("service_role SEM JWT de super admin (sem claims, claims só de role, ou sub comum) não grava nem apaga a chave", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, X);
          await criaUsuario(c, Y);
          await concedePeloSuper(c, Y, K, true, false); // JWT = super admin
          const papelSvc = await salvaPapel(c, "Papel AUDG svc", ["criacao_planejamento"]);
          const ins = (): Promise<number | null> =>
            comoRole(c, "service_role", async () =>
              (await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [X, T, K])).rowCount);
          const del = (): Promise<number | null> =>
            comoRole(c, "service_role", async () =>
              (await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [Y, K])).rowCount);
          const claims = async (v: string): Promise<void> => void (await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [v]));
          const sem: Array<[string, () => Promise<void>]> = [
            ["sem claims", () => semUsuario(c)],
            ["só role service_role", () => claims(JSON.stringify({ role: "service_role" }))],
            ["sub de usuário comum", () => claims(JSON.stringify({ sub: X, role: "service_role" }))],
          ];
          for (const [nome, prepara] of sem) {
            await prepara();
            expect(await ins(), nome).toBe(0);
            expect(await del(), nome).toBe(0);
          }
          expect(await permsDe(c, X)).toEqual({});
          expect(await permsDe(c, Y)).toEqual({ [K]: [true, false] });
          // o papel também não: service_role não grava a chave num papel
          await semUsuario(c);
          const insP = await comoRole(c, "service_role", () =>
            c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [papelSvc, T, K]));
          expect(insP.rowCount).toBe(0);
        });
      });

      it("limite do padrão: só `chave` e `chave:*` são protegidas — `chaveXYZ` e `chave_marketplace` passam (usuário e papel)", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, TA, { tenantAdmin: true });
          await criaUsuario(c, X);
          await como(c, TA);
          for (const pagina of [`${K}XYZ`, `${K}_marketplace`, `${K}:sub`, K]) {
            await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [X, T, pagina]);
          }
          expect(await permsDe(c, X)).toEqual({ [`${K}XYZ`]: [true, true], [`${K}_marketplace`]: [true, true] });
          const upd = await c.query(`UPDATE public.user_permissions SET pode_editar = false WHERE user_id = $1 AND pagina = $2`, [X, `${K}XYZ`]);
          const del = await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [X, `${K}_marketplace`]);
          expect([upd.rowCount, del.rowCount]).toEqual([1, 1]);
          const p = await salvaPapel(c, "Papel AUDG XYZ", [`${K}XYZ`, K, `${K}:sub`]);
          expect(await paginasDoPapel(c, p)).toEqual([`${K}XYZ`]);
        });
      });

      it("excluir um usuário que tem a chave funciona (DELETE explícito do servidor + cascata do users e do auth.users)", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          await criaUsuario(c, Y);
          await concedePeloSuper(c, Y, K, true, true);
          await criaUsuario(c, X);
          await concedePeloSuper(c, X, K, true, false);
          // (a) como o servidor (service_role, sem JWT de super admin): o DELETE explícito PULA a linha da chave; o DELETE do users a leva pela cascata
          await semUsuario(c);
          const sobrou = await comoRole(c, "service_role", async () => {
            await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [Y]);
            const n = (await c.query(`SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1`, [Y])).rows[0].n;
            await c.query(`DELETE FROM public.user_roles WHERE user_id = $1`, [Y]);
            await c.query(`DELETE FROM public.users WHERE id = $1`, [Y]);
            return n;
          });
          expect(sobrou).toBe(1);
          await c.query(`DELETE FROM auth.users WHERE id = $1`, [Y]);
          expect((await um(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1`, [Y])).n).toBe(0);
          // (b) apagar direto o auth.users com JWT de admin da loja (cascata auth.users → users → user_permissions)
          await criaUsuario(c, TA, { tenantAdmin: true });
          await como(c, TA);
          await c.query(`DELETE FROM auth.users WHERE id = $1`, [X]);
          expect((await um(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1`, [X])).n).toBe(0);
          expect((await um(c, `SELECT count(*)::int AS n FROM public.users WHERE id = $1`, [X])).n).toBe(0);
        });
      });

      it("excluir_loja (_wipe_tenant_core roda com session_replication_role = replica): o gatilho não dispara e a linha da chave é apagada", async () => {
        await withTx(async (c) => {
          await aplica600(c);
          const wipe = (await um<{ d: string }>(c, `SELECT pg_get_functiondef('public._wipe_tenant_core'::regproc) AS d`)).d;
          expect(wipe).toMatch(/SET LOCAL session_replication_role = replica;/);
          await criaUsuario(c, X);
          await concedePeloSuper(c, X, K, true, true);
          await criaUsuario(c, TA, { tenantAdmin: true });
          await como(c, TA);
          expect((await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [X, K])).rowCount).toBe(0); // com o gatilho, fica
          await c.query("SET LOCAL session_replication_role = replica");
          const del = await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [X, K]);
          await c.query("SET LOCAL session_replication_role = origin");
          expect(del.rowCount).toBe(1);
        });
      });
    });
  }

  // ───────────────────────── _auditoria_pode() ─────────────────────────
  describe("_auditoria_pode()", () => {
    it("super admin e admin da loja passam; comum só com a linha `auditoria` (ver) dada pelo super admin; sem JWT não passa", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        const pode = async (uid: string | null): Promise<boolean> => {
          if (uid) await como(c, uid);
          else await semUsuario(c);
          return (await um<{ p: boolean }>(c, `SELECT public._auditoria_pode() AS p`)).p;
        };
        await criaUsuario(c, TA, { tenantAdmin: true });
        await criaUsuario(c, X); // sem linha
        await criaUsuario(c, Y); // auditoria ver
        await criaUsuario(c, Z); // auditoria só editar + auditoria:sub ver
        await concedePeloSuper(c, Y, "auditoria", true, false);
        await concedePeloSuper(c, Z, "auditoria", false, true);
        await concedePeloSuper(c, Z, "auditoria:sub", true, false);
        expect(await pode(U)).toBe(true); // super admin
        expect(await pode(TA)).toBe(true); // admin da loja (como a política de leitura de audit_log)
        expect(await pode(X)).toBe(false); // comum sem linha
        expect(await pode(Y)).toBe(true); // linha `auditoria` com ver
        expect(await pode(Z)).toBe(false); // só editar, e `auditoria:sub` não é a chave
        expect(await pode(null)).toBe(false); // sem JWT (auth.uid() nulo)
        // a linha só dá o direito de VER: `ver = false` desliga
        await comoUsuario(c, U);
        await c.query(`UPDATE public.user_permissions SET pode_ver = false, pode_editar = true WHERE user_id = $1 AND pagina = 'auditoria'`, [Y]);
        expect(await pode(Y)).toBe(false);
      });
    });

    it("segue a permissão EFETIVA de _perm_efetiva (usuário vence papel): papel com a chave (por fora do gatilho) vale; a exceção do usuário a derruba", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        await criaUsuario(c, TA, { tenantAdmin: true });
        await como(c, TA);
        const p = await salvaPapel(c, "Papel AUDG efetiva", ["criacao_planejamento"]);
        // o papel não pode carregar a chave pelo caminho normal; aqui entra por fora do gatilho (replica) só para provar a regra de herança
        await c.query("SET LOCAL session_replication_role = replica");
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [p, T]);
        await c.query("SET LOCAL session_replication_role = origin");
        await criaUsuario(c, X, { papel: p });
        await como(c, X);
        expect((await um<{ p: boolean }>(c, `SELECT public._auditoria_pode() AS p`)).p).toBe(true); // herda do papel
        await concedePeloSuper(c, X, "auditoria", false, false); // exceção negativa do usuário
        await como(c, X);
        expect((await um<{ p: boolean }>(c, `SELECT public._auditoria_pode() AS p`)).p).toBe(false);
        // e é a MESMA conta de _perm_efetiva
        const ef = await um<{ ver: boolean }>(c, `SELECT coalesce(bool_or(pode_ver), false) AS ver FROM public._perm_efetiva($1) WHERE pagina = 'auditoria'`, [X]);
        expect(ef.ver).toBe(false);
      });
    });

    it("ACL: as 3 funções fechadas para PUBLIC/anon/authenticated; `_auditoria_pode` aberta só para service_role (dono postgres); 1 assinatura por nome", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        for (const sig of [SIG_USER, SIG_PAPEL, SIG_PODE]) {
          const r = await um<{ p: boolean; a: boolean; u: boolean }>(c,
            `SELECT has_function_privilege('public', $1, 'EXECUTE') AS p, has_function_privilege('anon', $1, 'EXECUTE') AS a,
                    has_function_privilege('authenticated', $1, 'EXECUTE') AS u`, [sig]);
          expect(r, sig).toEqual({ p: false, a: false, u: false });
        }
        expect((await um<{ s: boolean }>(c, `SELECT has_function_privilege('service_role', '${SIG_PODE}', 'EXECUTE') AS s`)).s).toBe(true);
        const n = await um<{ n: string }>(c,
          `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace
              AND proname IN ('fn_integracao_perm_user', 'fn_integracao_perm_papel', '_auditoria_pode')`);
        expect(n.n).toBe("3");
        // chamada direta pela API recusada
        await como(c, U);
        expect((await comoRole(c, "authenticated", () => erro(c, `SELECT public._auditoria_pode()`))).code).toBe("42501");
      });
    });
  });

  // ───────────────────────── o que a migration muda (e só isso) ─────────────────────────
  describe("troca exata, guarda md5 e volta", () => {
    it("registro: os 4 md5 do plano estão no cabeçalho da ida e do _down, e o texto dos arquivos tem exatamente esses md5", () => {
      const mig = readFileSync(`${ROOT}${MIG}`, "utf8");
      const down = readFileSync(`${ROOT}${DOWN}`, "utf8");
      for (const m of [MD5.user.antes, MD5.user.depois, MD5.papel.antes, MD5.papel.depois]) {
        expect(mig, m).toContain(m);
        expect(down, m).toContain(m);
      }
      expect(md5Texto(textoDoArquivo(MIG, "fn_integracao_perm_user"))).toBe(MD5.user.depois);
      expect(md5Texto(textoDoArquivo(MIG, "fn_integracao_perm_papel"))).toBe(MD5.papel.depois);
      expect(md5Texto(textoDoArquivo(DOWN, "fn_integracao_perm_user"))).toBe(MD5.user.antes);
      expect(md5Texto(textoDoArquivo(DOWN, "fn_integracao_perm_papel"))).toBe(MD5.papel.antes);
      // regra da casa: RAISE e comentários só ASCII; 1 BEGIN e 1 COMMIT; lock_timeout de 1500 ms
      for (const t of [mig, down]) {
        expect(/^[\x00-\x7F]*$/.test(t)).toBe(true);
        expect(t).toContain("SET client_encoding = 'UTF8';");
        expect(t).toContain("SET LOCAL lock_timeout = '1500ms';");
      }
      // D2: a volta do deploy NÃO desfaz a 600000 — e o cabeçalho diz isso
      expect(mig).toMatch(/NAO e desfeita na volta do deploy/);
      expect(down).toMatch(/NAO roda na volta do deploy/);
    });

    it("o vivo DEPOIS da ida é o texto do arquivo; difere do ANTES SÓ nas linhas da chave nova (3 na _user, 2 na _papel); tirando o acréscimo volta ao ANTES byte a byte", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        const dU = await defVivo(c, SIG_USER);
        const dP = await defVivo(c, SIG_PAPEL);
        expect(md5Texto(dU)).toBe(MD5.user.depois);
        expect(md5Texto(dP)).toBe(MD5.papel.depois);
        expect(dU).toBe(textoDoArquivo(MIG, "fn_integracao_perm_user"));
        expect(dP).toBe(textoDoArquivo(MIG, "fn_integracao_perm_papel"));
        const tira = (s: string): string => s.replace(/ OR (OLD|NEW)\.pagina = 'auditoria' OR \1\.pagina LIKE 'auditoria:%'/g, "");
        const aU = textoDoArquivo(DOWN, "fn_integracao_perm_user");
        const aP = textoDoArquivo(DOWN, "fn_integracao_perm_papel");
        expect(tira(dU)).toBe(aU);
        expect(tira(dP)).toBe(aP);
        for (const [d, a, n] of [[dU, aU, 3], [dP, aP, 2]] as const) {
          const ld = d.split("\n");
          const la = a.split("\n");
          expect(ld.length).toBe(la.length);
          const mudou = ld.map((x, i) => [la[i], x] as const).filter(([x, y]) => x !== y);
          expect(mudou.length).toBe(n);
          for (const [x, y] of mudou) expect(x).toMatch(/pagina LIKE 'integracao:%'/);
        }
        expect((dU.match(/'auditoria'/g) ?? []).length).toBe(3);
        expect((dP.match(/'auditoria'/g) ?? []).length).toBe(2);
      });
    });

    it("só 3 funções mudam (as 2 trocadas + `_auditoria_pode` nova); os gatilhos, as linhas de permissão e as outras funções ficam iguais", async (ctx) => {
      await withTx(async (c) => {
        const snap = async () => {
          const f = new Map((await c.query(
            `SELECT p.oid::regprocedure::text AS sig, md5(pg_get_functiondef(p.oid)) AS m FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'`,
          )).rows.map((r) => [r.sig as string, r.m as string]));
          const tg = (await um<{ t: string }>(c,
            `SELECT string_agg(md5(pg_get_triggerdef(t.oid)) || ':' || t.tgenabled::text, '|' ORDER BY t.tgname, k.relname) AS t FROM pg_trigger t
               JOIN pg_class k ON k.oid = t.tgrelid WHERE k.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal`)).t;
          const linhas = await um<{ u: string; p: string }>(c,
            `SELECT (SELECT count(*) FROM public.user_permissions) AS u, (SELECT count(*) FROM public.papel_permissoes) AS p`);
          return { f, tg, linhas };
        };
        if (!(await garanteAntes(c))) ctx.skip(); // o _down recusaria (algo já depende de _auditoria_pode)
        const a = await snap();
        await aplica600(c);
        const d = await snap();
        const mudou = [...d.f].filter(([sig, m]) => a.f.has(sig) && a.f.get(sig) !== m).map(([sig]) => sig).sort();
        const novas = [...d.f.keys()].filter((sig) => !a.f.has(sig)).sort();
        const sumiu = [...a.f.keys()].filter((sig) => !d.f.has(sig));
        expect(mudou).toEqual(["fn_integracao_perm_papel()", "fn_integracao_perm_user()"]);
        expect(novas).toEqual(["_auditoria_pode()"]);
        expect(sumiu).toEqual([]);
        expect(d.tg).toBe(a.tg);
        expect(d.linhas).toEqual(a.linhas);
      });
    });

    it("guarda: recusa se já houver linha `auditoria%` em user_permissions (audg_perm_preexistente) — nada muda", async (ctx) => {
      await withTx(async (c) => {
        await antesOuPula(c, () => ctx.skip());
        await criaUsuario(c, X);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [X, T]);
        const e = await aplicaEErro(c, MIG);
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg_perm_preexistente: 1 /);
        expect(await estado(c)).toBe("antes");
        expect(await temPode(c)).toBe(false);
        // `auditoria:x` e `auditoriaXYZ` contam também (a conta é `auditoria%`)
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoriaXYZ', true, false)`, [X, T]);
        expect((await aplicaEErro(c, MIG)).message).toMatch(/^audg_perm_preexistente: 2 /);
      });
    });

    it("guarda: recusa se já houver linha `auditoria%` em papel_permissoes — nada muda", async (ctx) => {
      await withTx(async (c) => {
        await antesOuPula(c, () => ctx.skip());
        await criaUsuario(c, TA, { tenantAdmin: true });
        await como(c, TA);
        const p = await salvaPapel(c, "Papel AUDG antigo", ["auditoria", "criacao_planejamento"]); // no ANTES o papel ainda carrega a chave
        expect(await paginasDoPapel(c, p)).toEqual(["auditoria", "criacao_planejamento"]);
        const e = await aplicaEErro(c, MIG);
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg_perm_preexistente: 1 /);
        expect(await estado(c)).toBe("antes");
      });
    });

    it("guarda: reaplicar com a 600000 já viva é no-op mesmo com linhas `auditoria` (o super admin já concedeu) — a recusa só vale quando há o que trocar", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        await criaUsuario(c, X);
        await concedePeloSuper(c, X, "auditoria", true, false);
        const antesDeNovo = await retrato(c);
        await aplicarArquivo(c, MIG);
        await zeraTravas(c);
        expect(await retrato(c)).toEqual(antesDeNovo);
        expect(await permsDe(c, X)).toEqual({ auditoria: [true, false] });
      });
    });

    it("guarda: texto desconhecido numa das duas funções (audg_perm_texto), gatilho desligado (audg_perm_gatilho) e função ausente (audg_perm_dep) recusam — nada muda", async (ctx) => {
      await withTx(async (c) => {
        await antesOuPula(c, () => ctx.skip());
        const base = await retrato(c);
        // texto desconhecido: a função de papel com um comentário a mais
        const d = await defVivo(c, SIG_PAPEL);
        await c.query(d.replace("BEGIN\n", "BEGIN\n  -- alterada por fora\n"));
        const e1 = await aplicaEErro(c, MIG);
        expect([e1.code, e1.message]).toEqual(["P0001", expect.stringMatching(/^audg_perm_texto: /)]);
        await c.query(d); // devolve
        expect(await retrato(c)).toEqual(base);
        // gatilho desligado
        await c.query(`ALTER TABLE public.user_permissions DISABLE TRIGGER trg_integracao_perm_user`);
        const e2 = await aplicaEErro(c, MIG);
        expect([e2.code, e2.message]).toEqual(["P0001", expect.stringMatching(/^audg_perm_gatilho: /)]);
        await c.query(`ALTER TABLE public.user_permissions ENABLE TRIGGER trg_integracao_perm_user`);
        // função ausente (gatilho e função caem na txn)
        await c.query(`DROP TRIGGER trg_integracao_perm_user ON public.user_permissions`);
        await c.query(`DROP FUNCTION public.fn_integracao_perm_user()`);
        const e3 = await aplicaEErro(c, MIG);
        expect([e3.code, e3.message]).toEqual(["P0001", expect.stringMatching(/^audg_perm_dep: /)]);
        expect(await temPode(c)).toBe(false);
      });
    });

    it("ida 2×, volta 2×, ida de novo: retrato idêntico a cada ponto; as linhas `auditoria` ficam depois da volta (inertes)", async (ctx) => {
      await withTx(async (c) => {
        await antesOuPula(c, () => ctx.skip());
        const r0 = await retrato(c);
        await aplicarArquivo(c, MIG);
        await zeraTravas(c);
        const r1 = await retrato(c);
        expect(r1.u).toBe(MD5.user.depois);
        expect(r1.p).toBe(MD5.papel.depois);
        expect(r1.pode).toBe(true);
        expect(Number(r1.f) - Number(r0.f)).toBe(1);
        expect(r1.tg).toBe(r0.tg);
        await aplicarArquivo(c, MIG); // 2ª ida: idempotente
        await zeraTravas(c);
        expect(await retrato(c)).toEqual(r1);
        await criaUsuario(c, X);
        await concedePeloSuper(c, X, "auditoria", true, false);
        await aplicarArquivo(c, DOWN);
        await zeraTravas(c);
        expect(await retrato(c)).toEqual(r0);
        expect(await permsDe(c, X)).toEqual({ auditoria: [true, false] }); // a linha FICA (inerte)
        await aplicarArquivo(c, DOWN); // 2ª volta: idempotente
        await zeraTravas(c);
        expect(await retrato(c)).toEqual(r0);
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [X]); // a ida recusaria com a linha viva (guarda do `auditoria%`)
        await aplicarArquivo(c, MIG);
        await zeraTravas(c);
        expect(await retrato(c)).toEqual(r1);
      });
    });

    it("_down recusa enquanto outra função de `public` citar `_auditoria_pode` (a auditoria_listar da Task 4): nada muda; sem a dependência, volta", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        await c.query(`CREATE FUNCTION public._audg_t1_dependente() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT public._auditoria_pode() $f$`);
        const antes = await retrato(c);
        const e = await aplicaEErro(c, DOWN);
        expect([e.code, e.message]).toEqual(["P0001", expect.stringMatching(/^audg_perm_down: /)]);
        expect(await retrato(c)).toEqual(antes);
        expect(await estado(c)).toBe("depois");
        await c.query(`DROP FUNCTION public._audg_t1_dependente()`);
        if (await podeVoltar(c)) {
          // sem a dependência de teste (e sem a RPC da Task 4 viva) o _down volta; com a Task 4 viva ele segue recusando e este trecho não vale
          await aplicarArquivo(c, DOWN);
          await zeraTravas(c);
          expect(await estado(c)).toBe("antes");
          expect(await temPode(c)).toBe(false);
        }
      });
    });

    it("_down com texto desconhecido numa das funções recusa (audg_perm_down) — nada muda", async () => {
      await withTx(async (c) => {
        await aplica600(c);
        const d = await defVivo(c, SIG_USER);
        await c.query(d.replace("BEGIN\n", "BEGIN\n  -- alterada por fora\n"));
        const e = await aplicaEErro(c, DOWN);
        expect([e.code, e.message]).toEqual(["P0001", expect.stringMatching(/^audg_perm_down: /)]);
        expect(await temPode(c)).toBe(true);
      });
    });
  });
});
