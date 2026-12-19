// Fechamento de custo/preco — Task 11.5 (SENSIVEL), I2: delegacao de papel e escrita DIRETA nas permissoes.
//  - 160000 (catalogo): _perm_efetiva_com_papel (NOVA), definir_papel_usuario (chama _exige_delegacao_preco), fn_preco_perm_so_rpc e
//    fn_papel_so_por_rpc (funcoes de gatilho, INVOKER).
//  - 161000 (gatilhos, sem BEGIN/COMMIT: um DO por tabela): trg_aab_preco_perm_so_rpc (user_permissions, papel_permissoes; tgtype 31) e
//    trg_aab_papel_so_rpc (users; BEFORE INSERT OR UPDATE OF papel_id; tgtype 23). Modelo B (current_user): authenticated/anon recusados;
//    RPC DEFINER (postgres), service_role e CASCADE de FK passam; super admin passa.
// Roda so na copia local (DDL na txn). NUNCA \i dentro de BEGIN...ROLLBACK: aplicarArquivo tira o BEGIN/COMMIT do arquivo.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo, aplicarSql } from "./mig-txn";
import { md5LacradoSucessor } from "./lacrado-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261221160000_fechamento_delegacao_papel.sql";
const DOWN = "supabase/rollback/20261221160000_fechamento_delegacao_papel_down.sql";
const TRG = "supabase/migrations/20261221161000_fechamento_delegacao_papel_gatilhos.sql";
const TRG_DROP = "supabase/rollback/20261221161000_fechamento_delegacao_papel_gatilhos_down_drop.sql";

const DEF = "public.definir_papel_usuario(uuid,uuid,uuid)";
const EFC = "public._perm_efetiva_com_papel(uuid,uuid)";
const FPP = "public.fn_preco_perm_so_rpc()";
const FPA = "public.fn_papel_so_por_rpc()";
const TG_PRECO = "trg_aab_preco_perm_so_rpc";
const TG_PAPEL = "trg_aab_papel_so_rpc";
// md5 (pg_get_functiondef) de definir_papel_usuario ANTES e DEPOIS da 160000; das funcoes novas e dos corpos NEUTROS do _down.
const DEF_ANTES = "3c666bd2a9783ee7791829773db515b0";
const DEF_DEPOIS = "2e4b11d236311737acff6e3731bc4180";
const NOVAS: Record<string, string> = {
  [EFC]: "ff4a08df3dbebdabbb94719bc96b8deb",
  [FPP]: "9ed7aa996496d92b3d6d7b92965bc1c1",
  [FPA]: "40df1353fa5a85a6ace28bc1ba48f3ca",
};
const NEUTRAS: Record<string, string> = {
  [FPP]: "ae2dd01e7f15a7889f0bf9ee1e076324",
  [FPA]: "e6dc32e7c0ed9f9b50da2235c0aacdd9",
};
const K_VENDA = "criacao_planejamento:preco_venda";
const K_ATAC = "criacao_planejamento:preco_atacado";
const K_CUSTO = "criacao_planejamento:fechar_custo";
const K_PRECO = "criacao_planejamento:fechar_preco";
const CHAVES = [K_VENDA, K_ATAC, K_CUSTO, K_PRECO];
const OUTRA = "criacao_planejamento:custos"; // pagina que NAO e uma das 4 chaves

// tenant_admin SEM chave / tenant_admin COM fechar_custo / usuario alvo / usuario comum
const TADM = "0c0c0c0c-0000-4000-8000-0000000f0151";
const TADMC = "0c0c0c0c-0000-4000-8000-0000000f0152";
const ALVO = "0c0c0c0c-0000-4000-8000-0000000f0153";

async function md5De(c: Client, fn: string): Promise<string> {
  return (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
}

/** Aplica a 161000 (ou o _down_drop) DENTRO da txn: o arquivo nao tem BEGIN/COMMIT (um DO por tabela); o harness exige 1 par. */
async function aplicaArq(c: Client, rel: string): Promise<void> {
  await aplicarSql(c, `BEGIN;\n${readFileSync(ROOT + rel, "utf8")}\nCOMMIT;`, rel);
}
/** Garante 160000 + 161000 aplicadas (a copia pode ja ter, persistidas; senao aplica DENTRO da txn). Idempotente. */
async function aplica(c: Client): Promise<void> {
  if ((await md5De(c, DEF)) !== DEF_DEPOIS) await aplicarArquivo(c, MIG);
  await aplicaArq(c, TRG);
}
async function md5Safe(c: Client, fn: string): Promise<string | null> {
  const r = await um<{ m: string | null }>(c, `SELECT CASE WHEN to_regprocedure($1) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure($1))) END m`, [fn]);
  return r.m;
}

async function seed(c: Client): Promise<{ pc: string; pc2: string; pn: string }> {
  return semJwt(c, async () => {
    for (const [id, nome] of [[TADM, "TA sem chave"], [TADMC, "TA com chave"], [ALVO, "Alvo 11.5"]] as const) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,$4,'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, papel_id = NULL`,
        [id, T, `${id}@teste`, nome],
      );
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
    }
    for (const id of [TADM, TADMC]) {
      await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1,'tenant_admin') ON CONFLICT DO NOTHING`, [id]);
    }
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [TADMC, T, K_CUSTO]);
    const suf = randomUUID().slice(0, 8);
    const mk = async (nome: string, paginas: string[]) => {
      const id = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1,$2) RETURNING id`, [T, `${nome} ${suf}`])).id;
      for (const p of paginas) {
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [id, T, p]);
      }
      return id;
    };
    return { pc: await mk("PC", [K_CUSTO, K_VENDA, OUTRA]), pc2: await mk("PC2", [K_CUSTO]), pn: await mk("PN", [OUTRA]) };
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o PAPEL `role` (authenticated por padrao) com o JWT de `user` (ou sem JWT se null) e DESFAZ o efeito (savepoint). */
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = [], role = "authenticated"): Promise<Res> {
  await c.query("SAVEPOINT t115_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role }) : ""]);
    await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT t115_chama");
    await c.query("RELEASE SAVEPOINT t115_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT t115_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT t115_chama");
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
const DELEG = (k?: string) => (k ? new RegExp(`^preco_sem_delegacao: ${k}$`) : /^preco_sem_delegacao: /);
const DIRETO = /^preco_sem_delegacao: so pelas telas de permissao$/;
const DEFINIR = `SELECT public.definir_papel_usuario($1,$2,$3)`;
const UP_INS = `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`;
const PP_INS = `INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`;

async function trg(c: Client): Promise<{ t: string; n: string; tgtype: number; en: string; fn: string; attr: string }[]> {
  return (
    await c.query(
      `SELECT cl.relname t, tg.tgname n, tg.tgtype::int tgtype, tg.tgenabled en, p.proname fn, tg.tgattr::text attr
         FROM pg_trigger tg JOIN pg_class cl ON cl.oid = tg.tgrelid JOIN pg_proc p ON p.oid = tg.tgfoid
        WHERE tg.tgname IN ($1,$2) AND NOT tg.tgisinternal ORDER BY cl.relname`,
      [TG_PRECO, TG_PAPEL],
    )
  ).rows;
}

describe.skipIf(!RODA)("fechamento 11.5 — (a) forma dos arquivos", () => {
  const mig = readFileSync(ROOT + MIG, "utf8");
  const trgSql = readFileSync(ROOT + TRG, "utf8");
  const down = readFileSync(ROOT + DOWN, "utf8");
  const drop = readFileSync(ROOT + TRG_DROP, "utf8");
  const semComent = (s: string) => s.replace(/--[^\n]*/g, "");

  it("160000 e catalogo puro (1 BEGIN/COMMIT, nenhum CREATE TRIGGER/DROP/ALTER TABLE/LOCK); 161000 sem BEGIN/COMMIT e SEM DROP na ida", () => {
    const m = semComent(mig);
    expect((m.match(/^[ \t]*BEGIN[ \t]*;/gim) ?? []).length).toBe(1);
    expect((m.match(/^[ \t]*COMMIT[ \t]*;/gim) ?? []).length).toBe(1);
    expect(m).not.toMatch(/CREATE\s+TRIGGER|DROP\s+(TRIGGER|FUNCTION|TABLE)|ALTER\s+TABLE|LOCK\s+TABLE|CREATE\s+POLICY/i);
    const g = semComent(trgSql);
    expect(g).not.toMatch(/^[ \t]*(BEGIN|COMMIT)[ \t]*;/im);
    expect(g).not.toMatch(/DROP\s+TRIGGER|ALTER\s+TABLE|LOCK\s+TABLE|CREATE\s+POLICY|CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    expect((g.match(/CREATE\s+TRIGGER/gi) ?? []).length).toBe(3);
  });

  it("cada CREATE TRIGGER em DO PROPRIO com guard def-aware (tgenabled/tgfoid/tgtype), lock_timeout 1500ms e 3 tentativas", () => {
    const blocos = trgSql.split(/\n(?=-- (?:user_permissions|papel_permissoes|users)\n)/).filter((b) => /^-- (user_permissions|papel_permissoes|users)\n/.test(b));
    expect(blocos.length).toBe(3);
    for (const b of blocos) {
      expect((b.match(/CREATE\s+TRIGGER/gi) ?? []).length).toBe(1);
      expect(b).toMatch(/tgenabled = 'O'/);
      expect(b).toMatch(/tgfoid = 'public\.fn_[a-z_]+\(\)'::regprocedure/);
      expect(b).toMatch(/tgtype = (31|23)/);
      expect(b).toMatch(/'1500ms'/);
      expect(b).toMatch(/v_tent >= 3/);
      expect(b).toMatch(/lock_not_available/);
    }
    expect(blocos.find((b) => /^-- users/.test(b))!).toMatch(/BEFORE INSERT OR UPDATE OF papel_id ON public\.users/);
    expect(blocos.find((b) => /^-- users/.test(b))!).toMatch(/tgattr::text/);
  });

  it("RAISE so ASCII (RAISE 5xx) nos 4 arquivos; _down_drop com lock_timeout + 3 tentativas e guard em pg_trigger", () => {
    for (const s of [mig, trgSql, down, drop]) {
      // (as 2 RAISE P0001 do corpo ORIGINAL de definir_papel_usuario, com acento, vem de antes e sao 400 — nao 5xx — por isso ficam como estavam)
      for (const l of s.split("\n").filter((x) => /RAISE EXCEPTION/.test(x) && !/^\s*--/.test(x) && !/pertence à loja/.test(x))) expect(l, l).toMatch(/^[\x20-\x7e]*$/);
    }
    // as 2 funcoes de gatilho (corpo) tambem: ASCII
    const corpo = mig.slice(mig.indexOf("CREATE OR REPLACE FUNCTION public.fn_preco_perm_so_rpc"), mig.indexOf("REVOKE EXECUTE ON FUNCTION public.fn_preco_perm_so_rpc"));
    for (const l of corpo.split("\n").filter((x) => /RAISE EXCEPTION/.test(x))) expect(l, l).toMatch(/^[\x20-\x7e]*$/);
    expect((semComent(drop).match(/DROP\s+TRIGGER/g) ?? []).length).toBe(3);
    expect((drop.match(/IF NOT EXISTS \(SELECT 1 FROM pg_trigger/g) ?? []).length).toBe(3);
    expect((drop.match(/v_tent >= 3/g) ?? []).length).toBe(3);
    expect(drop).not.toMatch(/^[ \t]*(BEGIN|COMMIT)[ \t]*;/im);
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (b) catalogo: funcoes, ACL, md5, gatilhos (tgtype medido)", () => {
  it("funcoes novas: DEFINER so a de efetivo (STABLE), as 2 de gatilho INVOKER; EXECUTE revogado de PUBLIC/anon/authenticated nas 3; md5 pinado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const f of [EFC, FPP, FPA]) {
        const r = await um<{ sec: boolean; vol: string; aut: boolean; anon: boolean; pub: boolean; svc: boolean }>(
          c,
          `SELECT p.prosecdef sec, p.provolatile vol, has_function_privilege('authenticated', p.oid, 'EXECUTE') aut, has_function_privilege('anon', p.oid, 'EXECUTE') anon,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') pub,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') svc
             FROM pg_proc p WHERE p.oid = $1::regprocedure`,
          [f],
        );
        expect(r.aut, `${f} authenticated`).toBe(false);
        expect(r.anon, `${f} anon`).toBe(false);
        expect(r.pub, `${f} PUBLIC`).toBe(false);
        expect(r.sec, `${f} definer`).toBe(f === EFC);
        if (f === EFC) expect(r.vol).toBe("s");
        expect(md5LacradoSucessor(f, NOVAS[f]), f).toContain(await md5De(c, f)); // aceita o DEPOIS da frente Lacrado (469000: 5ª chave)
      }
      expect(await md5De(c, DEF)).toBe(DEF_DEPOIS);
      expect((await um<{ s: boolean }>(c, `SELECT prosecdef s FROM pg_proc WHERE oid = $1::regprocedure`, [DEF])).s).toBe(true);
      // definir_papel_usuario segue executavel pelo authenticated (a tela chama)
      expect((await um<{ a: boolean }>(c, `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') a`, [DEF])).a).toBe(true);
    });
  });

  it("3 gatilhos: tgtype MEDIDO (31 / 31 / 23), ativos, funcao certa; users so UPDATE OF papel_id (tgattr = attnum de papel_id)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const attPapel = (await um<{ n: string }>(c, `SELECT attnum::text n FROM pg_attribute WHERE attrelid = 'public.users'::regclass AND attname = 'papel_id'`)).n;
      expect(await trg(c)).toEqual([
        { t: "papel_permissoes", n: TG_PRECO, tgtype: 31, en: "O", fn: "fn_preco_perm_so_rpc", attr: "" },
        { t: "user_permissions", n: TG_PRECO, tgtype: 31, en: "O", fn: "fn_preco_perm_so_rpc", attr: "" },
        { t: "users", n: TG_PAPEL, tgtype: 23, en: "O", fn: "fn_papel_so_por_rpc", attr: attPapel },
      ]);
    });
  });

  it("ordem de disparo (nome, collation C): trg_aab_* depois de set_tenant_id_trg e antes dos demais gatilhos BEFORE de negocio", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const [t, n] of [["user_permissions", TG_PRECO], ["papel_permissoes", TG_PRECO], ["users", TG_PAPEL]] as const) {
        const nomes = (
          await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal AND (tgtype & 1) = 1 AND (tgtype & 2) = 2 ORDER BY tgname COLLATE "C"`, [`public.${t}`])
        ).rows.map((x: { tgname: string }) => x.tgname);
        const i = nomes.indexOf(n);
        expect(i, `${t}: ${nomes}`).toBeGreaterThanOrEqual(0);
        for (const x of nomes.slice(0, i)) expect(x, `${t}: ${nomes}`).toMatch(/^(set_tenant_id_trg|trg_aaa_.*)$/);
      }
    });
  });

  it("meta: toda funcao de public que ESCREVE em papel_permissoes/user_permissions/users.papel_id e SECURITY DEFINER (conjunto congelado)", async () => {
    await withTx(async (c) => {
      const r = await c.query(
        `SELECT p.oid::regprocedure::text f, p.prosecdef def
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND (p.prosrc ~* '(insert\\s+into|update|delete\\s+from)\\s+(public\\.)?(papel_permissoes|user_permissions)'
                 OR p.prosrc ~* 'update\\s+(public\\.)?users\\s+set[^;]*papel_id'
                 OR p.prosrc ~* 'insert\\s+into\\s+(public\\.)?users\\b')
          ORDER BY 1`,
      );
      // funcao nova que grave essas tabelas = classificar: INVOKER seria barrada pelo gatilho para o authenticated (use DEFINER + checagem da delegacao).
      expect(r.rows.map((x) => x.f)).toEqual([
        "_wipe_tenant_core(uuid,boolean)",
        "definir_papel_usuario(uuid,uuid,uuid)",
        "salvar_papel(uuid,uuid,text,text,jsonb)",
        "set_user_permissions(uuid,uuid,jsonb)",
      ]);
      for (const x of r.rows) expect(x.def, x.f).toBe(true);
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (c) _perm_efetiva_com_papel espelha _perm_efetiva", () => {
  const efetiva = async (c: Client, sql: string, p: unknown[]) =>
    (await c.query(sql, p)).rows.map((r: { pagina: string; pode_ver: boolean; pode_editar: boolean }) => `${r.pagina}|${r.pode_ver}|${r.pode_editar}`).sort();

  it("com o papel ATUAL do usuario = _perm_efetiva; com outro papel herda DELE; excecao do usuario vence; papel NULL = so as excecoes", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pn } = await seed(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]);
        await c.query(UP_INS, [ALVO, T, "criacao_desenvolvimento"]);
        // excecao NEGATIVA: o papel PC da (OUTRA) mas o usuario tem linha ver=false/editar=false -> vence
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,false,false)`, [ALVO, T, OUTRA]);
      });
      const a = await efetiva(c, `SELECT * FROM public._perm_efetiva($1)`, [ALVO]);
      expect(await efetiva(c, `SELECT * FROM public._perm_efetiva_com_papel($1,$2)`, [ALVO, pn])).toEqual(a);
      // outro papel (PC): chaves do PC aparecem, a excecao negativa em OUTRA continua vencendo, a excecao positiva em desenvolvimento fica
      const comPc = await efetiva(c, `SELECT * FROM public._perm_efetiva_com_papel($1,$2)`, [ALVO, pc]);
      expect(comPc).toEqual([`${K_CUSTO}|true|true`, `${K_VENDA}|true|true`, "criacao_desenvolvimento|true|true"].sort());
      // papel NULL: so a excecao positiva
      expect(await efetiva(c, `SELECT * FROM public._perm_efetiva_com_papel($1,NULL)`, [ALVO])).toEqual(["criacao_desenvolvimento|true|true"]);
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (d) definir_papel_usuario exige delegacao (caminho (a): RPC)", () => {
  it("tenant_admin SEM a chave: atribuir papel que a carrega = 42501 preco_sem_delegacao; papel sem chave passa; desvincular quem a tem pelo papel = 42501", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pc2, pn } = await seed(c);
      const e = erro(await chama(c, TADM, DEFINIR, [ALVO, pc2, T]));
      expect(e.code).toBe("42501");
      expect(e.msg).toMatch(DELEG(K_CUSTO));
      expect(erro(await chama(c, TADM, DEFINIR, [ALVO, pc, T])).msg).toMatch(DELEG()); // PC carrega venda E custo: barra na 1a do laco
      sucesso(await chama(c, TADM, DEFINIR, [ALVO, pn, T])); // papel sem as 4 chaves
      // alvo que JA tem fechar_custo pelo papel: tirar o papel retira a chave -> tambem exige a delegacao
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc2, ALVO]));
      expect(erro(await chama(c, TADM, DEFINIR, [ALVO, null, T])).msg).toMatch(DELEG(K_CUSTO));
      expect(erro(await chama(c, TADM, DEFINIR, [ALVO, pn, T])).msg).toMatch(DELEG(K_CUSTO));
    });
  });

  it("o EFETIVO decide: trocar entre 2 papeis que dao a MESMA chave passa; excecao do usuario que ja cobre a chave neutraliza o papel novo", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pc2 } = await seed(c);
      // alvo ja tem fechar_custo pelo papel pc2; trocar para pc (que tambem da fechar_custo, mas ADICIONA preco_venda) = muda o efetivo -> barra
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc2, ALVO]));
      expect(erro(await chama(c, TADM, DEFINIR, [ALVO, pc, T])).msg).toMatch(DELEG(K_VENDA));
      // excecao do usuario que cobre as 2 chaves de pc: o efetivo nao muda com o papel novo -> passa mesmo sem delegacao
      await semJwt(c, async () => {
        await c.query(UP_INS, [ALVO, T, K_VENDA]);
        await c.query(`UPDATE public.users SET papel_id = NULL WHERE id = $1`, [ALVO]);
        await c.query(UP_INS, [ALVO, T, K_CUSTO]);
      });
      sucesso(await chama(c, TADM, DEFINIR, [ALVO, pc, T]));
      sucesso(await chama(c, TADM, DEFINIR, [ALVO, pc2, T]));
    });
  });

  it("tenant_admin COM a chave (fechar_custo editar) concede/retira essa chave; mas NAO concede a que nao tem (venda) — super admin passa sempre", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pc2, pn } = await seed(c);
      sucesso(await chama(c, TADMC, DEFINIR, [ALVO, pc2, T]));
      expect(erro(await chama(c, TADMC, DEFINIR, [ALVO, pc, T])).msg).toMatch(DELEG(K_VENDA)); // pc tambem da preco_venda, que TADMC nao tem
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc2, ALVO]));
      sucesso(await chama(c, TADMC, DEFINIR, [ALVO, pn, T])); // retirar fechar_custo: TADMC tem
      // super admin (USER_TESTE) passa com qualquer papel
      sucesso(await chama(c, USER_TESTE, DEFINIR, [ALVO, pc, T]));
      sucesso(await chama(c, USER_TESTE, DEFINIR, [ALVO, null, T]));
    });
  });

  it("o UPDATE de verdade acontece (papel_id muda) e validacoes de loja/papel seguem: papel de outra loja = P0001", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = NULL WHERE id = $1`, [ALVO]));
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: TADM, role: "authenticated" })]);
      await c.query(`SET LOCAL ROLE authenticated`);
      await c.query(DEFINIR, [ALVO, pn, T]);
      await c.query(`RESET ROLE`);
      await c.query("SELECT set_config('request.jwt.claims', '', true)");
      expect((await um<{ p: string }>(c, `SELECT papel_id p FROM public.users WHERE id = $1`, [ALVO])).p).toBe(pn);
      expect(erro(await chama(c, TADM, DEFINIR, [ALVO, randomUUID(), T])).msg).toMatch(/Papel n/);
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (e) escrita DIRETA pela API nas 4 chaves (caminho (b)) e em users.papel_id", () => {
  it("PROVA do furo: sem os gatilhos o tenant_admin SEM a chave insere fechar_custo direto em papel_permissoes/user_permissions e muda users.papel_id", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      await aplicaArq(c, TRG_DROP);
      expect(await trg(c)).toEqual([]);
      sucesso(await chama(c, TADM, PP_INS, [pn, T, K_CUSTO]));
      sucesso(await chama(c, TADM, UP_INS, [ALVO, T, K_CUSTO]));
      sucesso(await chama(c, TADM, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]));
    });
  });

  it("com os gatilhos: INSERT das 4 chaves em papel_permissoes e user_permissions = 42501 'so pelas telas de permissao' (tenant_admin, COM ou SEM a chave)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      for (const quem of [TADM, TADMC]) {
        for (const k of CHAVES) {
          const a = erro(await chama(c, quem, PP_INS, [pn, T, k]));
          expect(a.code, `pp ${k}`).toBe("42501");
          expect(a.msg, `pp ${k}`).toMatch(DIRETO);
          const b = erro(await chama(c, quem, UP_INS, [ALVO, T, k]));
          expect(b.code, `up ${k}`).toBe("42501");
          expect(b.msg, `up ${k}`).toMatch(DIRETO);
        }
      }
    });
  });

  it("UPDATE (pode_editar/pode_ver), RENOMEAR outra pagina para a chave, RENOMEAR a chave para outra e DELETE da linha da chave = 42501; outras paginas seguem livres", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pn } = await seed(c); // pc tem K_CUSTO e K_VENDA e OUTRA; pn tem OUTRA
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,false),($1,$2,$4,true,false)`, [ALVO, T, K_PRECO, OUTRA]));
      for (const sql of [
        [`UPDATE public.papel_permissoes SET pode_editar = false WHERE papel_id = $1 AND pagina = '${K_CUSTO}'`, [pc]],
        [`UPDATE public.papel_permissoes SET pagina = '${K_ATAC}' WHERE papel_id = $1 AND pagina = '${OUTRA}'`, [pc]], // rename OUTRA -> chave
        [`UPDATE public.papel_permissoes SET pagina = 'criacao_planejamento:custos2' WHERE papel_id = $1 AND pagina = '${K_VENDA}'`, [pc]], // rename chave -> outra
        [`DELETE FROM public.papel_permissoes WHERE papel_id = $1 AND pagina = '${K_CUSTO}'`, [pc]],
        [`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = '${K_PRECO}'`, [ALVO]],
        [`UPDATE public.user_permissions SET pagina = '${K_CUSTO}' WHERE user_id = $1 AND pagina = '${OUTRA}'`, [ALVO]],
        [`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = '${K_PRECO}'`, [ALVO]],
      ] as [string, unknown[]][]) {
        const e = erro(await chama(c, TADM, sql[0], sql[1]));
        expect(e.code, sql[0]).toBe("42501");
        expect(e.msg, sql[0]).toMatch(DIRETO);
      }
      // paginas que NAO sao as 4 chaves: escrita direta segue passando (nao e o escopo)
      sucesso(await chama(c, TADM, `UPDATE public.papel_permissoes SET pode_editar = false WHERE papel_id = $1 AND pagina = '${OUTRA}'`, [pn]));
      sucesso(await chama(c, TADM, `DELETE FROM public.papel_permissoes WHERE papel_id = $1 AND pagina = '${OUTRA}'`, [pn]));
      sucesso(await chama(c, TADM, PP_INS, [pn, T, "criacao_desenvolvimento"]));
      sucesso(await chama(c, TADM, UP_INS, [ALVO, T, "criacao_desenvolvimento"]));
      sucesso(await chama(c, TADM, `UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = '${OUTRA}'`, [ALVO]));
    });
  });

  it("super admin escreve direto; postgres (migration/RPC DEFINER) e service_role passam", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      sucesso(await chama(c, USER_TESTE, PP_INS, [pn, T, K_CUSTO]));
      sucesso(await chama(c, USER_TESTE, UP_INS, [ALVO, T, K_PRECO]));
      sucesso(await chama(c, USER_TESTE, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]));
      // service_role (supabaseAdmin: backfill, server functions)
      sucesso(await chama(c, null, PP_INS, [pn, T, K_ATAC], "service_role"));
      sucesso(await chama(c, null, UP_INS, [ALVO, T, K_ATAC], "service_role"));
      sucesso(await chama(c, null, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO], "service_role"));
      // postgres sem JWT (migration/psql): as preparacoes do seed ja passaram; confere direto
      await semJwt(c, async () => {
        await c.query(PP_INS, [pn, T, K_PRECO]);
        await c.query(UP_INS, [ALVO, T, K_PRECO]);
      });
    });
  });

  it("users.papel_id: PATCH direto do tenant_admin (definir/trocar/limpar) e INSERT com papel = 42501 papel_so_por_rpc; sem mudar o papel (mesmo valor, outra coluna) passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc, pn } = await seed(c);
      for (const [sql, p] of [
        [`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]],
        [`UPDATE public.users SET papel_id = $1, nome = 'x' WHERE id = $2`, [pc, ALVO]],
      ] as [string, unknown[]][]) {
        const e = erro(await chama(c, TADM, sql, p));
        expect(e.code).toBe("42501");
        expect(e.msg).toBe("papel_so_por_rpc");
      }
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc, ALVO]));
      expect(erro(await chama(c, TADM, `UPDATE public.users SET papel_id = NULL WHERE id = $1`, [ALVO])).msg).toBe("papel_so_por_rpc");
      // o PROPRIO usuario tambem nao muda o proprio papel (alem da regra S1, o gatilho novo cobre)
      expect(erro(await chama(c, ALVO, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO])).code).toBe("42501");
      // sem mudar o papel: nome livre e papel_id com o MESMO valor nao e escalada
      sucesso(await chama(c, TADM, `UPDATE public.users SET nome = 'Novo nome' WHERE id = $1`, [ALVO]));
      sucesso(await chama(c, TADM, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc, ALVO]));
      // INSERT de usuario ja com papel (tenant_admin): barrado pelo gatilho (BEFORE roda antes da RLS/unicidade)
      const novo = randomUUID();
      await semJwt(c, () => c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [novo, `${novo}@teste`]));
      const ins = erro(await chama(c, TADM, `INSERT INTO public.users (id, tenant_id, email, nome, role, papel_id) VALUES ($1,$2,$3,'n','user',$4)`, [novo, T, `${novo}@teste`, pc]));
      expect(ins.code).toBe("42501");
      expect(ins.msg).toBe("papel_so_por_rpc");
      // super admin e postgres passam
      sucesso(await chama(c, USER_TESTE, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]));
    });
  });

  it("UPSERT (INSERT ... ON CONFLICT DO UPDATE) nao contorna: o ramo UPDATE que seta papel_id tambem dispara o gatilho; idem upsert das chaves", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      const e = erro(await chama(c, TADM, `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,'u@x','n','user') ON CONFLICT (id) DO UPDATE SET papel_id = $3`, [ALVO, T, pn]));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("papel_so_por_rpc");
      const u = erro(await chama(c, TADM, `${UP_INS} ON CONFLICT (user_id, pagina) DO UPDATE SET pode_editar = true`, [ALVO, T, K_PRECO]));
      expect(u.msg).toMatch(DIRETO);
      const p = erro(await chama(c, TADM, `${PP_INS} ON CONFLICT (papel_id, pagina) DO UPDATE SET pode_editar = true`, [pn, T, K_ATAC]));
      expect(p.msg).toMatch(DIRETO);
    });
  });

  it("users e hot path: UPDATE de OUTRA coluna nao dispara o gatilho (UPDATE OF papel_id), e o UPDATE normal do tenant_admin segue passando", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await seed(c);
      // o gatilho so e disparado quando papel_id esta na lista SET: com um papel_id estranho (CHECK) nada o acordaria; prova por catalogo
      const t = (await trg(c)).find((x) => x.t === "users")!;
      expect(t.tgtype & 16).toBe(16); // UPDATE
      expect(t.attr).not.toBe(""); // UPDATE OF <coluna>: tgattr preenchido
      sucesso(await chama(c, TADM, `UPDATE public.users SET nome = 'so nome' WHERE id = $1`, [ALVO]));
      sucesso(await chama(c, ALVO, `UPDATE public.users SET nome = 'meu nome' WHERE id = $1`, [ALVO]));
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (f) RPCs DEFINER legitimas, CASCADE de FK e o resto do sistema seguem passando", () => {
  it("salvar_papel e set_user_permissions (DEFINER, current_user=postgres): passam para quem tem a delegacao; barram quem nao tem; outras paginas passam", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      const perms = (p: string[]) => JSON.stringify(p.map((x) => ({ pagina: x, pode_ver: true, pode_editar: true })));
      // set_user_permissions
      sucesso(await chama(c, TADMC, `SELECT public.set_user_permissions($1,$2,$3::jsonb)`, [ALVO, T, perms([K_CUSTO, OUTRA])]));
      expect(erro(await chama(c, TADM, `SELECT public.set_user_permissions($1,$2,$3::jsonb)`, [ALVO, T, perms([K_CUSTO])])).msg).toMatch(DELEG(K_CUSTO));
      sucesso(await chama(c, TADM, `SELECT public.set_user_permissions($1,$2,$3::jsonb)`, [ALVO, T, perms([OUTRA, "criacao_desenvolvimento"])]));
      // e o efeito gravado pela RPC existe (a RPC escreve apesar do gatilho)
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: TADMC, role: "authenticated" })]);
      await c.query("SET LOCAL ROLE authenticated");
      await c.query(`SELECT public.set_user_permissions($1,$2,$3::jsonb)`, [ALVO, T, perms([K_CUSTO])]);
      await c.query("RESET ROLE");
      await c.query("SELECT set_config('request.jwt.claims', '', true)");
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [ALVO, K_CUSTO])).n).toBe(1);
      // salvar_papel
      sucesso(await chama(c, TADMC, `SELECT public.salvar_papel($1,$2,'PP salvar',NULL,$3::jsonb)`, [pn, T, perms([K_CUSTO])]));
      expect(erro(await chama(c, TADM, `SELECT public.salvar_papel($1,$2,'PP salvar',NULL,$3::jsonb)`, [pn, T, perms([K_CUSTO])])).msg).toMatch(DELEG(K_CUSTO));
      sucesso(await chama(c, TADM, `SELECT public.salvar_papel($1,$2,'PP salvar',NULL,$3::jsonb)`, [pn, T, perms([OUTRA, "criacao_desenvolvimento"])]));
      sucesso(await chama(c, USER_TESTE, `SELECT public.salvar_papel($1,$2,'PP salvar',NULL,$3::jsonb)`, [pn, T, perms([K_CUSTO, K_PRECO])]));
    });
  });

  it("CASCADE de FK passa: excluir papel que carrega a chave apaga papel_permissoes e zera users.papel_id (RI roda como o dono); e o wipe/replica", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pc } = await seed(c);
      await semJwt(c, () => c.query(`UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pc, ALVO]));
      // tenant_admin exclui o papel direto (policy papeis_admin_tenant): a cascata mexe nas linhas da chave e em users.papel_id
      sucesso(await chama(c, TADM, `DELETE FROM public.papeis WHERE id = $1`, [pc]));
      await semJwt(c, () => c.query(`DELETE FROM public.papeis WHERE id = $1`, [pc]));
      const r = await um<{ a: number; b: string | null }>(
        c,
        `SELECT (SELECT count(*)::int FROM public.papel_permissoes WHERE papel_id = $1) a, (SELECT papel_id::text FROM public.users WHERE id = $2) b`,
        [pc, ALVO],
      );
      expect(r.a).toBe(0);
      expect(r.b).toBeNull();
    });
  });

  it("super admin troca de loja/papel normalmente: users.tenant_id e demais colunas nao sao tocadas (gatilho so em papel_id)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await seed(c);
      sucesso(await chama(c, USER_TESTE, `UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, USER_TESTE]));
    });
  });
});

describe.skipIf(!RODA)("fechamento 11.5 — (g) ida/_down/ida, idempotencia, guard def-aware, pre-condicao, ensaio de trava, _down_drop", () => {
  it("ida idempotente: a 161000 reaplicada nao recria gatilho (mesmos OIDs); a 160000 reaplicada e RECUSADA pela guarda md5 (nada muda)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const oids = async () => (await c.query(`SELECT oid::int o FROM pg_trigger WHERE tgname IN ($1,$2) AND NOT tgisinternal ORDER BY oid`, [TG_PRECO, TG_PAPEL])).rows.map((r) => r.o);
      const antes = await oids();
      expect(antes.length).toBe(3);
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente para definir_papel_usuario/) });
      await aplicaArq(c, TRG);
      expect(await oids()).toEqual(antes);
      for (const f of [EFC, FPP, FPA]) expect(md5LacradoSucessor(f, NOVAS[f]), f).toContain(await md5De(c, f));
      expect(await md5De(c, DEF)).toBe(DEF_DEPOIS);
    });
  });

  it("_down (neutraliza): definir_papel_usuario volta ao md5 de antes, _perm_efetiva_com_papel sai, funcoes de gatilho viram no-op; a escrita direta volta a passar; repetir o _down nao falha", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { pn } = await seed(c);
      erro(await chama(c, TADM, PP_INS, [pn, T, K_CUSTO]));
      await aplicarArquivo(c, DOWN);
      expect(await md5De(c, DEF)).toBe(DEF_ANTES);
      expect(await md5Safe(c, EFC)).toBeNull();
      for (const f of [FPP, FPA]) expect(await md5De(c, f), f).toBe(NEUTRAS[f]);
      expect((await trg(c)).length).toBe(3); // gatilhos ficam (inertes): o DROP e do _down_drop
      sucesso(await chama(c, TADM, PP_INS, [pn, T, K_CUSTO]));
      sucesso(await chama(c, TADM, `UPDATE public.users SET papel_id = $1 WHERE id = $2`, [pn, ALVO]));
      // definir_papel_usuario de antes: sem delegacao (o furo (a) volta, esperado no freio)
      const { pc2 } = await seed(c);
      sucesso(await chama(c, TADM, DEFINIR, [ALVO, pc2, T]));
      await aplicarArquivo(c, DOWN); // idempotente
      expect(await md5De(c, DEF)).toBe(DEF_ANTES);
      // ... e a ida de novo restaura tudo (CREATE OR REPLACE reativa as funcoes; o guard def-aware nao recria os gatilhos)
      await aplicarArquivo(c, MIG);
      await aplicaArq(c, TRG);
      for (const f of [EFC, FPP, FPA]) expect(md5LacradoSucessor(f, NOVAS[f]), f).toContain(await md5De(c, f));
      expect(await md5De(c, DEF)).toBe(DEF_DEPOIS);
      erro(await chama(c, TADM, PP_INS, [pn, T, K_ATAC]));
    });
  });

  it("_down recusa se alguem mexeu depois (md5 divergente de definir_papel_usuario) e se outra funcao ainda cita _perm_efetiva_com_papel", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await c.query(`CREATE OR REPLACE FUNCTION public.definir_papel_usuario(_user_id uuid, _papel_id uuid, _tenant_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN NULL; END; $f$`);
      await expect(aplicarArquivo(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente/) });
    });
    await withTx(async (c) => {
      await aplica(c);
      await c.query(`CREATE FUNCTION public._t115_cita() RETURNS int LANGUAGE sql AS $f$ SELECT count(*)::int FROM public._perm_efetiva_com_papel(NULL, NULL) $f$`);
      await expect(aplicarArquivo(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/ainda e citada/) });
    });
  });

  it("guard definition-aware: gatilho existente DIVERGENTE (desabilitado / outra lista de colunas) = RAISE ruidoso P0001, sem recriar", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await c.query(`ALTER TABLE public.papel_permissoes DISABLE TRIGGER ${TG_PRECO}`);
      await expect(aplicaArq(c, TRG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/papel_permissoes existe divergente/) });
      expect((await trg(c)).find((x) => x.t === "papel_permissoes")!.en).toBe("D");
    });
    await withTx(async (c) => {
      await aplica(c);
      // users: troca por um gatilho em TODO UPDATE (sem OF) -> divergente (hot path)
      await c.query(`DROP TRIGGER ${TG_PAPEL} ON public.users`);
      await c.query(`CREATE TRIGGER ${TG_PAPEL} BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.fn_papel_so_por_rpc()`);
      await expect(aplicaArq(c, TRG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/users existe divergente/) });
    });
    await withTx(async (c) => {
      await aplica(c);
      // user_permissions: so INSERT OR UPDATE (sem DELETE) -> divergente
      await c.query(`DROP TRIGGER ${TG_PRECO} ON public.user_permissions`);
      await c.query(`CREATE TRIGGER ${TG_PRECO} BEFORE INSERT OR UPDATE ON public.user_permissions FOR EACH ROW EXECUTE FUNCTION public.fn_preco_perm_so_rpc()`);
      await expect(aplicaArq(c, TRG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/user_permissions existe divergente/) });
    });
  });

  it("pre-condicao da 161000: funcao inexistente ou NEUTRALIZADA (o _down da 160000 rodou) = recusa clara", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await aplicarArquivo(c, DOWN);
      await expect(aplicaArq(c, TRG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/neutralizada/) });
      await aplicarArquivo(c, MIG);
      await c.query(`ALTER FUNCTION public.fn_papel_so_por_rpc() RENAME TO fn_papel_so_por_rpc_x`);
      await expect(aplicaArq(c, TRG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/nao existe/) });
    });
  });

  it("ensaio de trava: CREATE TRIGGER nas 3 tabelas pega SO ShareRowExclusive na propria tabela e nada em auth/storage/realtime (sonda com nome diferente, diferenca de pg_locks)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const locks = async (): Promise<string[]> =>
        (
          await c.query(
            `SELECT n.nspname || '.' || cl.relname || '|' || l.mode k
               FROM pg_locks l JOIN pg_class cl ON cl.oid = l.relation JOIN pg_namespace n ON n.oid = cl.relnamespace
              WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND cl.relkind IN ('r','p') AND l.granted ORDER BY 1`,
          )
        ).rows.map((r) => r.k);
      const antes = new Set(await locks());
      await c.query(`CREATE TRIGGER trg_zz_sonda115 BEFORE INSERT OR UPDATE OR DELETE ON public.user_permissions FOR EACH ROW EXECUTE FUNCTION public.fn_preco_perm_so_rpc()`);
      await c.query(`CREATE TRIGGER trg_zz_sonda115 BEFORE INSERT OR UPDATE OR DELETE ON public.papel_permissoes FOR EACH ROW EXECUTE FUNCTION public.fn_preco_perm_so_rpc()`);
      await c.query(`CREATE TRIGGER trg_zz_sonda115 BEFORE INSERT OR UPDATE OF papel_id ON public.users FOR EACH ROW EXECUTE FUNCTION public.fn_papel_so_por_rpc()`);
      const novas = (await locks()).filter((k) => !antes.has(k));
      expect(novas.filter((k) => /^(auth|storage|realtime)\./.test(k)), "auth/storage/realtime").toEqual([]);
      const alvo = new Set(["public.user_permissions", "public.papel_permissoes", "public.users"]);
      for (const t of alvo) expect(novas, t).toContain(`${t}|ShareRowExclusiveLock`);
      const fortes = novas.filter((k) => !k.endsWith("|AccessShareLock") && !k.endsWith("|RowShareLock") && !k.endsWith("|RowExclusiveLock"));
      expect(fortes.sort()).toEqual([...alvo].map((t) => `${t}|ShareRowExclusiveLock`).sort());
    });
  });

  it("_down_drop: derruba os 3 gatilhos E (11.8 / Minor 5) as 2 funcoes de gatilho, idempotente; 160000+161000 reaplicam", async () => {
    await withTx(async (c) => {
      await aplica(c);
      expect((await trg(c)).length).toBe(3);
      await aplicaArq(c, TRG_DROP);
      expect(await trg(c)).toEqual([]);
      // 11.8 / Minor 5: depois dos gatilhos, as 2 funcoes de gatilho tambem saem (nada mais as cita)
      for (const f of [FPP, FPA]) expect(await md5Safe(c, f), f).toBeNull();
      await aplicaArq(c, TRG_DROP); // idempotente: sem gatilho nem funcao nao toma trava
      expect(await trg(c)).toEqual([]);
      // reaplicar: a 161000 so cria gatilho (as funcoes sao da 160000) -> volta a 160000 (o _down tolera a ausencia) e reaplica as 2
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, MIG);
      await aplicaArq(c, TRG);
      expect((await trg(c)).length).toBe(3);
      for (const f of [FPP, FPA]) expect(md5LacradoSucessor(f, NOVAS[f]), f).toContain(await md5De(c, f));
    });
  });
});
