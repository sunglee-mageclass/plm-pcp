// Lacrado (Task 3, BANCO) — migration 20261231469000_lacrado_permissao (+ _down): a chave `criacao_planejamento:fechar_lacrado` entra na DELEGAÇÃO
// ("não dá o que não tem": `_exige_delegacao_preco`) e na trava de escrita DIRETA (`fn_preco_perm_so_rpc`). Sem backfill. ENTRA ANTES da 470000 (as RPCs):
// a 470000 recusa sem ela, o `_down` da 469000 recusa enquanto `fechar_lacrado` existir e a ida recusa se já houver linha com a chave.
// Roda SÓ na cópia local, tudo em `withTx` (BEGIN…ROLLBACK); as migrations entram DENTRO da txn pelo harness (mig-txn, sem BEGIN/COMMIT, NUNCA \i).
// Usuário COMUM (tenant_admin sem a chave) onde o plano pede; super admin só no "super admin passa".
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LACRADO_ARQ, LACRADO_MD5, CHAVE_FECHAR_LACRADO, lacradoViva, aplicaLacrado, voltaLacradoSePreciso, voltaLacradoDepoisDe, desfazE2_740DoLacradoSePreciso } from "./lacrado-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = LACRADO_ARQ["469000"].mig;
const DOWN = LACRADO_ARQ["469000"].down;
const DOWN_470 = LACRADO_ARQ["470000"].down;
const MIG_470 = LACRADO_ARQ["470000"].mig;

const EXIGE = "public._exige_delegacao_preco(jsonb,jsonb)";
const PERMSO = "public.fn_preco_perm_so_rpc()";
const ANTES_EXIGE = LACRADO_MD5[EXIGE].antes;
const DEPOIS_EXIGE = LACRADO_MD5[EXIGE].depois;
const ANTES_PERMSO = LACRADO_MD5[PERMSO].antes;
const DEPOIS_PERMSO = LACRADO_MD5[PERMSO].depois;
const K = CHAVE_FECHAR_LACRADO;
const K_VENDA = "criacao_planejamento:preco_venda";
const K_CUSTO = "criacao_planejamento:fechar_custo";
const OUTRA = "criacao_planejamento:custos"; // página que NÃO é uma das chaves

const U = {
  tadmSem: "0c0c0c0c-0000-4000-8000-0000000f0201", // tenant_admin SEM a chave
  tadmCom: "0c0c0c0c-0000-4000-8000-0000000f0202", // tenant_admin COM a chave (editar)
  tadmVer: "0c0c0c0c-0000-4000-8000-0000000f0203", // tenant_admin só com VER da chave (não edita = não delega)
  alvo: "0c0c0c0c-0000-4000-8000-0000000f0204", // usuário comum que recebe permissões
  superAdm: "0c0c0c0c-0000-4000-8000-0000000f0205", // super admin SEM a chave
} as const;

/**
 * Estado "ANTES da frente" = a chave `criacao_planejamento:fechar_lacrado` AINDA NAO EXISTIA: nenhuma linha dela em user_permissions/papel_permissoes. A cópia local já tem a delegação viva (64º) E linhas
 * concedidas depois pelo dono na prévia (9 em 20/dez): a guarda `lacrado469_dep` da ida RECUSA qualquer linha da chave e a contagem "SEM backfill" parte de 0. Classe X (dado da cópia, não regra): o teste
 * limpa as linhas da chave DENTRO da própria txn (ROLLBACK ao fim, a cópia não muda), sem JWT como migration/psql. Não afrouxa a guarda: o caso 6 segue semeando 1 linha e exigindo a recusa.
 */
async function semLinhasDaChave(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.user_permissions WHERE pagina = $1`, [K]);
    await c.query(`DELETE FROM public.papel_permissoes WHERE pagina = $1`, [K]);
  });
}
/** `withTx` que parte do estado "a chave ainda não existia" (ver `semLinhasDaChave`). */
const txSemLinhasDaChave = <T,>(fn: (c: Client) => Promise<T>): Promise<T> =>
  withTx(async (c) => {
    await semLinhasDaChave(c);
    return fn(c);
  });

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m ?? null;
const defDe = async (c: Client, sig: string): Promise<string> => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;

/** Estado "ANTES" da frente: desfaz (nesta txn) o que estiver vivo da 500000 até a 469000. */
const paraAntes = (c: Client) => voltaLacradoSePreciso(c);
/** Estado "DEPOIS" só da permissão (469000), sem as RPCs. */
async function soPermissao(c: Client): Promise<void> {
  await paraAntes(c);
  await aplicaLacrado(c, "469000");
}

async function semeia(c: Client): Promise<void> {
  await semJwt(c, async () => {
    for (const [id, nome] of [
      [U.tadmSem, "TA sem chave"],
      [U.tadmCom, "TA com chave"],
      [U.tadmVer, "TA so ver"],
      [U.alvo, "Alvo lacrado"],
      [U.superAdm, "Super sem chave"],
    ] as const) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,$4,'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, papel_id = NULL`,
        [id, T, `${id}@teste`, nome],
      );
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
      await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [id]);
    }
    for (const id of [U.tadmSem, U.tadmCom, U.tadmVer]) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1,'tenant_admin'::app_role) ON CONFLICT DO NOTHING`, [id]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1,'super_admin'::app_role) ON CONFLICT DO NOTHING`, [U.superAdm]);
  });
}
/** As linhas da chave de quem a tem: criadas SEM JWT (como migration/psql), DEPOIS da ida (antes dela a 469000 recusa linha existente). */
async function daAChave(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U.tadmCom, T, K]);
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,false)`, [U.tadmVer, T, K]);
  });
}
async function papel(c: Client, nome: string, paginas: string[]): Promise<string> {
  return semJwt(c, async () => {
    const id = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1,$2) RETURNING id`, [T, `${nome} ${Math.random().toString(36).slice(2, 8)}`])).id;
    for (const p of paginas) await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [id, T, p]);
    return id;
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o PAPEL authenticated com o JWT de `user` e DESFAZ o efeito (savepoint). */
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT lp_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT lp_chama");
    await c.query("RELEASE SAVEPOINT lp_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lp_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lp_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}

type Recusa = { code: string; msg: string };
/** Aplica um arquivo de migration num SAVEPOINT: devolve a recusa (e volta ao savepoint) ou null se aplicou. */
async function tenta(c: Client, arq: string): Promise<Recusa | null> {
  await c.query("SAVEPOINT lp_tenta");
  try {
    await aplicarArquivo(c, arq);
    await c.query("RELEASE SAVEPOINT lp_tenta");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lp_tenta");
    await c.query("RELEASE SAVEPOINT lp_tenta");
    return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  }
}

const SET_PERMS = `SELECT public.set_user_permissions($1::uuid, $2::uuid, $3::jsonb)`;
const SALVAR_PAPEL = `SELECT public.salvar_papel(NULL::uuid, $1::uuid, 'LP papel deleg', NULL, $2::jsonb)`;
const DEFINIR = `SELECT public.definir_papel_usuario($1::uuid, $2::uuid, $3::uuid)`;
const linhas = (...pg: string[]) => JSON.stringify(pg.map((pagina) => ({ pagina, pode_ver: true, pode_editar: true })));
const DELEG = (k: string) => new RegExp(`^preco_sem_delegacao: ${k}$`);
const DIRETO = /^preco_sem_delegacao: so pelas telas de permissao$/;

describe.skipIf(!RODA)("Lacrado — permissão com delegação (469000) - banco", () => {
  it("1) registro: o ANTES é o texto vivo da cópia e a ida troca SÓ a lista (5ª chave no fim) + o comentário '4 chaves'; md5 DEPOIS pinado; ACL; 1 assinatura", async () => {
    await txSemLinhasDaChave(async (c) => {
      await paraAntes(c);
      expect(await md5De(c, EXIGE)).toBe(ANTES_EXIGE);
      expect(await md5De(c, PERMSO)).toBe(ANTES_PERMSO);
      expect(await lacradoViva(c, "469000")).toBe(false);
      const antesE = await defDe(c, EXIGE);
      const antesP = await defDe(c, PERMSO);
      expect(antesE).not.toContain(K);
      expect(antesP).not.toContain(K);
      await aplicaLacrado(c, "469000");
      expect(await lacradoViva(c, "469000")).toBe(true);
      expect(await md5De(c, EXIGE)).toBe(DEPOIS_EXIGE);
      expect(await md5De(c, PERMSO)).toBe(DEPOIS_PERMSO);
      const depoisE = await defDe(c, EXIGE);
      const depoisP = await defDe(c, PERMSO);
      // diff exato: tirando a inserção da 5ª chave (e a troca do comentário) volta o texto de antes, byte a byte
      expect(depoisE.split(`, '${K}'`).join("")).toBe(antesE);
      expect(depoisE.split(K).length - 1).toBe(1);
      expect(depoisP.split(`, '${K}'`).join("").replace("nas 5 chaves de preco/fechamento/lacrado so passa", "nas 4 chaves de preco/fechamento so passa")).toBe(antesP);
      // ACL: as 2 sem EXECUTE para PUBLIC/anon/authenticated; 1 assinatura por nome
      for (const sig of [EXIGE, PERMSO]) {
        const r = await um<{ aut: boolean; anon: boolean; pub: boolean; n: number }>(
          c,
          `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') aut, has_function_privilege('anon', $1::regprocedure, 'EXECUTE') anon,
                  EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = $1::regprocedure AND a.grantee = 0) pub,
                  (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $2) n`,
          [sig, sig.split(".")[1].split("(")[0]],
        );
        expect(r, sig).toEqual({ aut: false, anon: false, pub: false, n: 1 });
      }
      // o cabeçalho da migration cita os md5 (registro: regerou a migration, atualize lacrado-helpers e rode isto)
      const texto = readFileSync(ROOT + MIG, "utf8");
      for (const m of [ANTES_EXIGE, DEPOIS_EXIGE, ANTES_PERMSO, DEPOIS_PERMSO]) expect(texto, m).toContain(m);
      expect(readFileSync(ROOT + DOWN, "utf8")).toContain(ANTES_EXIGE);
    });
  });

  it("2) delegação (set_user_permissions, salvar_papel, definir_papel_usuario): sem a chave = 42501 preco_sem_delegacao: <chave> (inclusive tenant_admin e só-VER); com a chave grava; super admin grava", async () => {
    await txSemLinhasDaChave(async (c) => {
      await soPermissao(c);
      await semeia(c);
      await daAChave(c);
      const comChave = await papel(c, "LP com chave", [K]);
      const semChave = await papel(c, "LP sem chave", [OUTRA]);
      for (const quem of [U.tadmSem, U.tadmVer]) {
        const e1 = erro(await chama(c, quem, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento", K)]));
        expect([e1.code, e1.msg]).toEqual(["42501", expect.stringMatching(DELEG(K))]);
        const e2 = erro(await chama(c, quem, SALVAR_PAPEL, [T, linhas(K)]));
        expect([e2.code, e2.msg]).toEqual(["42501", expect.stringMatching(DELEG(K))]);
        const e3 = erro(await chama(c, quem, DEFINIR, [U.alvo, comChave, T]));
        expect([e3.code, e3.msg]).toEqual(["42501", expect.stringMatching(DELEG(K))]);
        // papel sem a chave e outra página passam: só a chave nova é barrada
        sucesso(await chama(c, quem, DEFINIR, [U.alvo, semChave, T]));
        sucesso(await chama(c, quem, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento")]));
      }
      // quem TEM editar da chave concede e usa o papel que a carrega
      sucesso(await chama(c, U.tadmCom, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento", K)]));
      sucesso(await chama(c, U.tadmCom, SALVAR_PAPEL, [T, linhas(K)]));
      sucesso(await chama(c, U.tadmCom, DEFINIR, [U.alvo, comChave, T]));
      // ...mas não concede o que NÃO tem (a chave vizinha)
      expect(erro(await chama(c, U.tadmCom, SET_PERMS, [U.alvo, T, linhas(K, K_CUSTO)])).msg).toMatch(DELEG(K_CUSTO));
      // super admin SEM a chave grava (e o admin da loja não fura: o do 1º loop foi barrado)
      sucesso(await chama(c, U.superAdm, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento", K)]));
      sucesso(await chama(c, U.superAdm, SALVAR_PAPEL, [T, linhas(K)]));
      sucesso(await chama(c, U.superAdm, DEFINIR, [U.alvo, comChave, T]));
    });
  });

  it("3) retirar também exige a chave: alvo que já a tem — admin sem ela não retira (42501), reenviar inalterada passa; com a chave retira", async () => {
    await txSemLinhasDaChave(async (c) => {
      await soPermissao(c);
      await semeia(c);
      await daAChave(c);
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U.alvo, T, K]));
      sucesso(await chama(c, U.tadmSem, SET_PERMS, [U.alvo, T, linhas(K)])); // inalterada
      expect(erro(await chama(c, U.tadmSem, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento")])).msg).toMatch(DELEG(K));
      sucesso(await chama(c, U.tadmCom, SET_PERMS, [U.alvo, T, linhas("criacao_planejamento")]));
    });
  });

  it("4) escrita DIRETA da chave em user_permissions/papel_permissoes como authenticated = 42501 (INSERT, UPDATE que a cria e DELETE); sem JWT passa (migration/psql); as 4 chaves antigas seguem iguais", async () => {
    await txSemLinhasDaChave(async (c) => {
      await soPermissao(c);
      await semeia(c);
      const pCom = await papel(c, "LP direto", [K]);
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U.alvo, T, K]));
      const UP_INS = `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`;
      const PP_INS = `INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`;
      for (const quem of [U.tadmSem, U.tadmCom]) {
        expect(erro(await chama(c, quem, UP_INS, [U.tadmSem, T, K])).msg, "INSERT user_permissions").toMatch(DIRETO);
        expect(erro(await chama(c, quem, PP_INS, [pCom, T, K])).msg, "INSERT papel_permissoes").toMatch(DIRETO);
        expect(erro(await chama(c, quem, `UPDATE public.user_permissions SET pagina = $3 WHERE user_id = $1 AND pagina = $2`, [U.alvo, K, OUTRA])).msg, "UPDATE (OLD)").toMatch(DIRETO);
        expect(erro(await chama(c, quem, `DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [U.alvo, K])).msg, "DELETE").toMatch(DIRETO);
        expect(erro(await chama(c, quem, `UPDATE public.papel_permissoes SET pagina = $3 WHERE papel_id = $1 AND pagina = $2`, [pCom, K, OUTRA])).msg, "UPDATE papel (OLD)").toMatch(DIRETO);
      }
      // outra página (não é chave) segue como antes: o gatilho não olha
      const outra = await chama(c, U.tadmSem, UP_INS, [U.tadmSem, T, OUTRA]);
      if (!outra.ok) expect(outra.msg).not.toMatch(DIRETO);
      // as 4 chaves antigas continuam barradas, cada uma com a mensagem da sua chave
      for (const k of [K_VENDA, "criacao_planejamento:preco_atacado", K_CUSTO, "criacao_planejamento:fechar_preco"]) {
        expect(erro(await chama(c, U.tadmSem, SET_PERMS, [U.alvo, T, linhas(k)])).msg, k).toMatch(DELEG(k));
        expect(erro(await chama(c, U.tadmSem, UP_INS, [U.tadmSem, T, k])).msg, `direto ${k}`).toMatch(DIRETO);
      }
      // sem JWT (migration/backfill/service) passa, como antes
      await semJwt(c, () => c.query(UP_INS, [U.tadmSem, T, K]));
    });
  });

  it("5) SEM backfill: a ida não cria nenhuma linha com a chave (nem para admin); idempotente (2ª vez = mesmo md5)", async () => {
    await txSemLinhasDaChave(async (c) => {
      await paraAntes(c);
      const conta = async () =>
        Number(
          (await um<{ n: string }>(c, `SELECT ((SELECT count(*) FROM public.user_permissions WHERE pagina = $1) + (SELECT count(*) FROM public.papel_permissoes WHERE pagina = $1)) AS n`, [K])).n,
        );
      const antes = await conta();
      expect(antes).toBe(0);
      await aplicaLacrado(c, "469000");
      expect(await conta()).toBe(0);
      const m = [await md5De(c, EXIGE), await md5De(c, PERMSO)];
      await aplicarArquivo(c, MIG);
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual(m);
    });
  });

  it("6) a ida RECUSA se já houver linha com a chave em user_permissions ou papel_permissoes (P0001 lacrado469_dep, NADA muda); com tudo no DEPOIS a reaplicação é no-op e não olha as linhas", async () => {
    await txSemLinhasDaChave(async (c) => {
      await paraAntes(c);
      await semeia(c);
      for (const onde of ["user_permissions", "papel_permissoes"] as const) {
        const id = onde === "papel_permissoes" ? await papel(c, "LP pre", []) : null;
        await semJwt(c, () =>
          onde === "user_permissions"
            ? c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U.alvo, T, K])
            : c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [id, T, K]),
        );
        const e = await tenta(c, MIG);
        expect(e, onde).not.toBeNull();
        expect(e!.code).toBe("P0001");
        expect(e!.msg).toMatch(/^lacrado469_dep: ja ha 1 linha\(s\) com a chave criacao_planejamento:fechar_lacrado em user_permissions\/papel_permissoes/);
        expect(await md5De(c, EXIGE)).toBe(ANTES_EXIGE);
        expect(await md5De(c, PERMSO)).toBe(ANTES_PERMSO);
        await semJwt(c, () => c.query(`DELETE FROM public.${onde} WHERE pagina = $1`, [K]));
      }
      // sem linha: aplica
      expect(await tenta(c, MIG)).toBeNull();
      expect(await md5De(c, EXIGE)).toBe(DEPOIS_EXIGE);
      // depois da ida, a chave concedida LEGITIMAMENTE existe; reaplicar é no-op (não recusa)
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U.alvo, T, K]));
      expect(await tenta(c, MIG)).toBeNull();
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual([DEPOIS_EXIGE, DEPOIS_PERMSO]);
    });
  });

  it("7) a 470000 RECUSA sem a 469000 (P0001 lacrado470_dep; nada nasce) e recusa também com UMA das 2 funções fora do DEPOIS", async () => {
    await txSemLinhasDaChave(async (c) => {
      await paraAntes(c);
      const objetos = async () =>
        um<{ f: number; col: number; trg: number }>(
          c,
          `SELECT (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fechar_lacrado','reabrir_lacrado','_fechar_lacrado_core','_reabrir_lacrado_core','_lacrado_grade_canon','fn_lacrado_so_rpc')) AS f,
                  (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lacrado_em','lacrado_por_nome')) AS col,
                  (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc') AS trg`,
        );
      const base = await objetos();
      // (a) as 2 no ANTES
      const e = await tenta(c, MIG_470);
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.msg).toMatch(/^lacrado470_dep: aplique a 20261231469000_lacrado_permissao antes/);
      expect(await objetos()).toEqual(base);
      // (b) só `fn_preco_perm_so_rpc` fora do DEPOIS (texto estranho): recusa
      await aplicaLacrado(c, "469000");
      const def = await defDe(c, PERMSO);
      await c.query("SAVEPOINT lp_t7");
      await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST: 1 linha de comentario a mais\n"));
      const e2 = await tenta(c, MIG_470);
      expect(e2).not.toBeNull();
      expect(e2!.code).toBe("P0001");
      expect(e2!.msg).toMatch(/^lacrado470_dep: aplique a 20261231469000_lacrado_permissao antes/);
      expect(await objetos()).toEqual(base);
      await c.query("ROLLBACK TO SAVEPOINT lp_t7");
      await c.query("RELEASE SAVEPOINT lp_t7");
      // (c) com a 469000 inteira, aplica
      expect(await tenta(c, MIG_470)).toBeNull();
      expect(await lacradoViva(c, "470000")).toBe(true);
    });
  });

  it("8) o _down da 469000 RECUSA enquanto fechar_lacrado/reabrir_lacrado existirem (nada muda); depois do _down da 470000 volta; 2ª vez = no-op; ida de novo = mesmos md5", async () => {
    await txSemLinhasDaChave(async (c) => {
      await voltaLacradoDepoisDe(c, "470000"); // estado "SÓ até a 470000": com o 64º inteiro vivo (480000/500000/510000 por cima) o `_down` da 470000 que este caso aplica recusa (LIFO); no 63º é no-op
      // Deploy E (parte d, 999740): `_reabrir_lacrado_core` esta no texto da 999740 e a guarda do `_down` da 470000 recusa ESSE texto. Ordem de volta do Deploy E
      // (docs/regras/deploys-e-volta.md): 999740_down antes da 470000_down. Este caso testa a ordem 470000 x 469000, nao a da 999740: tira a 999740 daqui (como `aplicaSo470` do `lacrado-rpcs`).
      await desfazE2_740DoLacradoSePreciso(c);
      await aplicaLacrado(c, "470000");
      expect(await lacradoViva(c, "470000")).toBe(true);
      expect(await lacradoViva(c, "480000")).toBe(false);
      expect(await lacradoViva(c, "510000")).toBe(false);
      const e = await tenta(c, DOWN);
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.msg).toMatch(/^lacrado469_down: rode o 20261231470000_lacrado_colunas_rpcs_down antes/);
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual([DEPOIS_EXIGE, DEPOIS_PERMSO]);
      // basta UMA das 2 RPCs de pé para recusar
      await c.query("DROP FUNCTION public.fechar_lacrado(uuid, integer)");
      const e1 = await tenta(c, DOWN);
      expect(e1?.msg).toMatch(/^lacrado469_down: /);
      await c.query("SAVEPOINT lp_t8");
      await c.query("ROLLBACK TO SAVEPOINT lp_t8"); // (o DROP acima fica: a seguir o _down da 470000 aceita fechar_lacrado ausente)
      await c.query("RELEASE SAVEPOINT lp_t8");
      await aplicarArquivo(c, DOWN_470);
      expect(await tenta(c, DOWN)).toBeNull();
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual([ANTES_EXIGE, ANTES_PERMSO]);
      expect(await lacradoViva(c, "469000")).toBe(false);
      expect(await tenta(c, DOWN)).toBeNull(); // 2ª vez = no-op
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual([ANTES_EXIGE, ANTES_PERMSO]);
      // ida de novo
      await aplicaLacrado(c, "469000");
      expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual([DEPOIS_EXIGE, DEPOIS_PERMSO]);
      // ida da 470000 de novo (o _down dela deixou colunas/gatilho neutro: texto neutro é aceito)
      expect(await tenta(c, MIG_470)).toBeNull();
    });
  });

  it("9) guardas de texto: função com texto desconhecido recusa a ida e o _down (P0001, nada muda)", async () => {
    await txSemLinhasDaChave(async (c) => {
      await soPermissao(c);
      for (const sig of [EXIGE, PERMSO]) {
        const base = [await md5De(c, EXIGE), await md5De(c, PERMSO)];
        const def = await defDe(c, sig);
        await c.query("SAVEPOINT lp_t9");
        await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST: 1 linha de comentario a mais\n"));
        const adulterado = [await md5De(c, EXIGE), await md5De(c, PERMSO)];
        expect(adulterado).not.toEqual(base);
        for (const [arq, padrao] of [[MIG, /^lacrado469_dep: /], [DOWN, /^lacrado469_down: /]] as const) {
          const e = await tenta(c, arq);
          expect(e, `${arq} ${sig}`).not.toBeNull();
          expect(e!.code).toBe("P0001");
          expect(e!.msg).toMatch(padrao);
          expect([await md5De(c, EXIGE), await md5De(c, PERMSO)], `${arq} ${sig}: nada muda`).toEqual(adulterado);
        }
        await c.query("ROLLBACK TO SAVEPOINT lp_t9");
        await c.query("RELEASE SAVEPOINT lp_t9");
        expect([await md5De(c, EXIGE), await md5De(c, PERMSO)]).toEqual(base);
      }
    });
  });
});
