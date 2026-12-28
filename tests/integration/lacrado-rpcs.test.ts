// Lacrado (Task 1, BANCO) — migration 20261231470000_lacrado_colunas_rpcs (+ _down, _down_drop): colunas `lacrado_em`/`lacrado_por_nome`, RPCs
// `fechar_lacrado(uuid, integer)` / `reabrir_lacrado(uuid)` (wrapper DEFINER + `_core` DEFINER, molde de `fechar_custo`) e a coluna `lacrado` só pela RPC
// (gatilho `trg_aab_lacrado_so_rpc`). Plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md (Task 1 + D5/D6/D7/D8).
// A migration é aplicada DENTRO da txn do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local; as chamadas rodam como o PAPEL `authenticated`
// com JWT de USUÁRIO COMUM (SET LOCAL ROLE, como os testes seg-*/fechamento-*) — nunca super admin, que fura a permissão, salvo o caso "super passa". Tudo revertido.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, dbUrl, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LACRADO_MIG, LACRADO_DOWN, LACRADO_DOWN_DROP, LACRADO_ARQ, LACRADO_MD5, CHAVE_FECHAR_LACRADO, lacradoViva, aplicaLacrado, voltaLacradoSePreciso, voltaLacradoDepoisDe, dropLacradoDepoisDe, desfazE2_740DoLacradoSePreciso } from "./lacrado-helpers";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const FECHAR_CUSTO = "criacao_planejamento:fechar_custo";
const NOME_COM_CHAVE = "Lacrador Teste";

const U = {
  comChave: "0c0c0c0c-0000-4000-8000-0000000f0001", // página Planejamento + fechar_lacrado + fechar_custo (usuário COMUM)
  semChave: "0c0c0c0c-0000-4000-8000-0000000f0002", // página Planejamento, SEM a chave
  soVe: "0c0c0c0c-0000-4000-8000-0000000f0003", // página + chave só com pode_ver (sem editar)
  semPagina: "0c0c0c0c-0000-4000-8000-0000000f0004", // a chave, mas SEM a página Planejamento
  admin: "0c0c0c0c-0000-4000-8000-0000000f0005", // tenant_admin sem linha da chave (admin NÃO fura)
  superAdm: "0c0c0c0c-0000-4000-8000-0000000f0006", // super admin sem a chave (fura)
  outraLoja: "0c0c0c0c-0000-4000-8000-0000000f0007", // tem tudo, mas em OUTRA loja
};

async function semeia(c: PgClient, outraLoja: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
        [id, k === "outraLoja" ? outraLoja : T, `${id}@teste`, k === "comChave" ? NOME_COM_CHAVE : `LR ${k}`],
      );
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'::app_role) ON CONFLICT DO NOTHING`, [U.admin]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin'::app_role) ON CONFLICT DO NOTHING`, [U.superAdm]);
    const perm = async (u: string, tenant: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = excluded.pode_ver, pode_editar = excluded.pode_editar`,
        [u, tenant, pagina, ver, edt],
      );
    for (const u of [U.comChave, U.semChave, U.soVe, U.admin, U.superAdm]) await perm(u, T, "criacao_planejamento", true, true);
    await perm(U.outraLoja, outraLoja, "criacao_planejamento", true, true);
    await perm(U.comChave, T, CHAVE_FECHAR_LACRADO, true, true);
    await perm(U.comChave, T, FECHAR_CUSTO, true, true);
    await perm(U.semPagina, T, CHAVE_FECHAR_LACRADO, true, true);
    await perm(U.soVe, T, CHAVE_FECHAR_LACRADO, true, false);
    await perm(U.outraLoja, outraLoja, CHAVE_FECHAR_LACRADO, true, true);
  });
}

/** Aplica a 469000 (permissão) e a 470000 NESTA txn (no-op se vivas — ex.: gancho LACRADO_TXN=1) e semeia os usuários. Devolve o id de outra loja. */
async function aplica(c: PgClient): Promise<string> {
  await aplicaLacrado(c, "470000");
  await c.query("SET LOCAL lock_timeout = '3s'");
  const outra = (
    await um<{ id: string }>(
      c,
      `SELECT t.id FROM public.tenants t JOIN public.tenant_config tc ON tc.tenant_id = t.id
        WHERE t.id <> $1 AND coalesce((tc.modules->>'criacao')::boolean, true) ORDER BY t.id LIMIT 1`,
      [T],
    )
  ).id;
  await semeia(c, outra);
  return outra;
}

/**
 * Como `aplica`, mas no estado EXATO "só até a 470000": o que veio por cima (510000, 500000, 480000) sai antes, em LIFO. Os casos que aplicam o `_down`/`_down_drop` da PRÓPRIA 470000 precisam
 * disso — com o 64º inteiro vivo (ou o gancho `LACRADO_TXN=1`) a guarda dela recusa enquanto a trava da grade/da pedida da OC viver. No banco do 63º, sem gancho, a volta é no-op.
 */
async function aplicaSo470(c: PgClient): Promise<string> {
  await voltaLacradoDepoisDe(c, "470000");
  await desfazE2_740DoLacradoSePreciso(c); // T4-p3: com a 999740 viva `_reabrir_lacrado_core` esta no texto dela e a guarda da 470000 (ida e `_down`) o recusa; estado "so ate a 470000" = texto da 470000
  return aplica(c);
}

type CardOpts = { grade?: boolean | "zerada" | "texto"; tenant?: string; sp?: string | null; sd?: string | null };
/** Card interno novo (como postgres, sem JWT). `grade` = uma linha de modelo_grades P=10, M=20 (total 30); "zerada" = tudo 0; "texto" = os mesmos 30 em TEXTO numérico (a leitura de célula do CAD). (Total > 0 sem tamanhos não existe: o gatilho fn_modelo_grade_fecha recusa grade_nao_fecha.) */
async function cardNovo(c: PgClient, o: CardOpts = {}): Promise<string> {
  const { grade = true, tenant = T, sp = "planejado", sd = null } = o;
  return semJwt(c, async () => {
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento, status_desenvolvimento) VALUES ($1, 'LR card', 'interno', $2, $3) RETURNING id`,
        [tenant, sp, sd],
      )
    ).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    if (grade === true) await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"P":10,"M":20}', 30)`, [id]);
    if (grade === "zerada") await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"P":0,"M":0}', 0)`, [id]);
    if (grade === "texto") await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"P":"10","M":" 20 "}', 30)`, [id]);
    return id;
  });
}

type Estado = { lacrado: boolean; em: Date | null; nome: string | null; rev: number; sp: string | null; ce: Date | null; cn: string | null; nomeCard: string };
async function estado(c: PgClient, id: string): Promise<Estado> {
  return semJwt(c, async () =>
    um<Estado>(
      c,
      `SELECT lacrado, lacrado_em AS em, lacrado_por_nome AS nome, rev, status_planejamento AS sp, custo_fechado_em AS ce, custo_fechado_por_nome AS cn, nome AS "nomeCard"
         FROM public.modelos WHERE id = $1`,
      [id],
    ),
  );
}

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
/** Chama como o PAPEL authenticated com o JWT do usuário (PostgREST real). Sempre volta ao savepoint — o estado só muda se `manter`. */
async function chama(c: PgClient, user: string | null, sql: string, params: unknown[] = [], manter = true): Promise<Res> {
  await c.query("SAVEPOINT lr_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!manter) await c.query("ROLLBACK TO SAVEPOINT lr_chama");
    await c.query("RELEASE SAVEPOINT lr_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lr_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lr_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
const fechar = (user: string | null, c: PgClient, id: string, rev: number | null) =>
  chama(c, user, `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`, [id, rev]);
const reabrir = (user: string | null, c: PgClient, id: string) => chama(c, user, `SELECT public.reabrir_lacrado($1::uuid) AS r`, [id]);
const salvaHeader = (user: string | null, c: PgClient, id: string, header: unknown) =>
  chama(c, user, `SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, null, null, null, null, null, null, null, null) AS r`, [id, JSON.stringify(header)]);

function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): any {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows[0]?.r;
}

const SIGS = [
  "public.fechar_lacrado(uuid,integer)",
  "public.reabrir_lacrado(uuid)",
  "public._fechar_lacrado_core(uuid,integer)",
  "public._reabrir_lacrado_core(uuid)",
  "public._lacrado_grade_canon(jsonb,integer)",
  "public.fn_lacrado_so_rpc()",
] as const;
async function md5s(c: PgClient): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const s of SIGS) out[s] = (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [s])).m ?? null;
  return out;
}

describe.skipIf(!RODA)("Lacrado — colunas, RPCs e coluna só pela RPC (470000) - banco", () => {
  it("1) fechar grava lacrado + em + nome (users.nome), NÃO muda status_planejamento, sobe o rev 1× e deixa AUTOR e hora na Auditoria", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c, { sp: "planejado" });
      const antes = await estado(c, id);
      expect(antes).toMatchObject({ lacrado: false, em: null, nome: null, sp: "planejado" });
      const r = sucesso(await fechar(U.comChave, c, id, antes.rev));
      expect(r).toMatchObject({ lacrado: true, por_nome: NOME_COM_CHAVE, rev: antes.rev + 1 });
      expect(typeof r.em).toBe("string");
      const dep = await estado(c, id);
      expect(dep).toMatchObject({ lacrado: true, nome: NOME_COM_CHAVE, sp: "planejado", rev: antes.rev + 1 });
      expect(dep.em).toBeInstanceOf(Date);
      expect(new Date(r.em).getTime()).toBe(dep.em!.getTime());
      // Auditoria: o UPDATE das 3 colunas grava o autor (user_id = quem fechou) e o de/para
      const aud = await semJwt(c, () =>
        um<{ user_id: string; user_nome: string; dados: any }>(
          c,
          `SELECT user_id, user_nome, dados FROM public.audit_log WHERE registro_id = $1 AND tabela = 'modelos' AND acao = 'editar' AND dados ? 'lacrado' ORDER BY created_at DESC LIMIT 1`,
          [id],
        ),
      );
      expect(aud).toBeTruthy();
      expect(aud.user_id).toBe(U.comChave);
      expect(aud.user_nome).toBe(NOME_COM_CHAVE);
      expect(aud.dados.lacrado).toEqual({ de: false, para: true });
      expect(Object.keys(aud.dados)).toEqual(expect.arrayContaining(["lacrado", "lacrado_em", "lacrado_por_nome"]));
    });
  });

  it("2) fechar de novo = mesmo retorno (em não muda, rev não sobe, mesmo com _rev_base velho); reabrir zera as 3 e devolve o status de antes; reabrir de novo = no-op", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c, { sp: "aprovado" });
      const rev0 = (await estado(c, id)).rev;
      const r1 = sucesso(await fechar(U.comChave, c, id, rev0));
      const e1 = await estado(c, id);
      const r2 = sucesso(await fechar(U.comChave, c, id, r1.rev));
      expect(r2).toEqual(r1);
      const r3 = sucesso(await fechar(U.comChave, c, id, rev0)); // aba com rev velho: já está lacrado, só devolve (idempotente)
      expect(r3).toEqual(r1);
      expect(await estado(c, id)).toEqual(e1);
      // reabrir
      const ra = sucesso(await reabrir(U.comChave, c, id));
      expect(ra).toEqual({ lacrado: false, em: null, por_nome: null, rev: r1.rev + 1 });
      expect(await estado(c, id)).toMatchObject({ lacrado: false, em: null, nome: null, sp: "aprovado", rev: r1.rev + 1 });
      const rb = sucesso(await reabrir(U.comChave, c, id));
      expect(rb).toEqual(ra);
      expect((await estado(c, id)).rev).toBe(r1.rev + 1);
      // e fecha de novo (reabrir não deixa resíduo)
      const rc = sucesso(await fechar(U.comChave, c, id, ra.rev));
      expect(rc).toMatchObject({ lacrado: true, por_nome: NOME_COM_CHAVE, rev: ra.rev + 1 });
    });
  });

  it("3) permissão: sem a chave = 42501 fechar_sem_permissao: lacrado (inclusive tenant_admin e só-ver); super admin SEM a chave passa; sem página/sem login recusam", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      const rev0 = (await estado(c, id)).rev;
      for (const [nome, u] of [["semChave", U.semChave], ["admin (tenant_admin)", U.admin], ["soVe", U.soVe]] as const) {
        const e = erro(await fechar(u, c, id, rev0));
        expect(e.code, nome).toBe("42501");
        expect(e.msg, nome).toBe("fechar_sem_permissao: lacrado");
        const e2 = erro(await reabrir(u, c, id));
        expect(e2.msg, `${nome} reabrir`).toBe("fechar_sem_permissao: lacrado");
      }
      expect(await estado(c, id)).toMatchObject({ lacrado: false, rev: rev0 });
      const ep = erro(await fechar(U.semPagina, c, id, rev0));
      expect(ep.code).toBe("42501");
      expect(ep.msg).toMatch(/^sem_permissao_pagina: criacao_planejamento/);
      const el = erro(await fechar(null, c, id, rev0));
      expect(el.code).toBe("42501");
      expect(el.msg).toBe("Nao autenticado");
      // super admin passa sem ter a chave (como no fechamento de custo)
      const rs = sucesso(await fechar(U.superAdm, c, id, rev0));
      expect(rs).toMatchObject({ lacrado: true, por_nome: "LR superAdm" });
      sucesso(await reabrir(U.superAdm, c, id));
      expect((await estado(c, id)).lacrado).toBe(false);
    });
  });

  it("4) _rev_base: diferente = P0409 conflito_versao: modelo (nada muda); NULL não confere; card de outra loja/inexistente = P0002 nao_encontrado: modelo (igual p/ os dois)", async () => {
    await withTx(async (c) => {
      const outra = await aplica(c);
      const id = await cardNovo(c);
      const rev0 = (await estado(c, id)).rev;
      const e = erro(await fechar(U.comChave, c, id, rev0 + 5));
      expect(e.code).toBe("P0409");
      expect(e.msg).toBe("conflito_versao: modelo");
      expect(await estado(c, id)).toMatchObject({ lacrado: false, rev: rev0 });
      // outra pessoa salvou no meio: o rev do card sobe e a tela relê
      await semJwt(c, () => c.query(`UPDATE public.modelos SET nome = 'LR card renomeado' WHERE id = $1`, [id]));
      const rev1 = (await estado(c, id)).rev;
      expect(rev1).toBeGreaterThan(rev0);
      expect(erro(await fechar(U.comChave, c, id, rev0)).code).toBe("P0409");
      sucesso(await fechar(U.comChave, c, id, rev1));
      // NULL = sem conferência (padrão da casa; a tela sempre manda o rev)
      sucesso(await reabrir(U.comChave, c, id));
      sucesso(await fechar(U.comChave, c, id, null));
      expect((await estado(c, id)).lacrado).toBe(true);
      // outra loja / inexistente: o MESMO P0002
      const idOutra = await cardNovo(c, { tenant: outra });
      const inexistente = "11111111-1111-4111-8111-111111111111";
      for (const alvo of [idOutra, inexistente]) {
        const ef = erro(await fechar(U.comChave, c, alvo, 1));
        expect(ef.code).toBe("P0002");
        expect(ef.msg).toBe("nao_encontrado: modelo");
        expect(erro(await reabrir(U.comChave, c, alvo)).code).toBe("P0002");
      }
      // o usuário da outra loja tampouco enxerga o card desta
      expect(erro(await fechar(U.outraLoja, c, id, 1)).code).toBe("P0002");
    });
  });

  it("5) reprovado (planejamento OU desenvolvimento) = P0001 lacrado_reprovado; sem grade com peça = P0001 lacrado_sem_grade; P0409 vem antes; reabrir de reprovado funciona", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const rep1 = await cardNovo(c, { sp: "reprovado" });
      const rep2 = await cardNovo(c, { sp: "planejado", sd: "reprovado" }); // a grafia já é normalizada pelo CHECK de T4 (lower(btrim)); vale também o status do DESENVOLVIMENTO
      for (const id of [rep1, rep2]) {
        const e = erro(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
        expect(e.code).toBe("P0001");
        expect(e.msg).toBe("lacrado_reprovado");
        expect((await estado(c, id)).lacrado).toBe(false);
      }
      const semLinha = await cardNovo(c, { grade: false });
      const zerada = await cardNovo(c, { grade: "zerada" });
      for (const id of [semLinha, zerada]) {
        const e = erro(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
        expect(e.code).toBe("P0001");
        expect(e.msg).toBe("lacrado_sem_grade");
      }
      // célula em TEXTO numérico conta como peça (mesma leitura do CAD e do gatilho fn_modelo_grade_fecha)
      const texto = await cardNovo(c, { grade: "texto" });
      sucesso(await fechar(U.comChave, c, texto, (await estado(c, texto)).rev));
      // conferência de rev ANTES das outras recusas (a tela relê antes de qualquer outro motivo)
      expect(erro(await fechar(U.comChave, c, rep1, 999)).code).toBe("P0409");
      expect(erro(await fechar(U.comChave, c, semLinha, 999)).code).toBe("P0409");
      // lacrado que depois foi reprovado: o lacre permanece e REABRIR funciona (Reprovado vence só na exibição)
      const id = await cardNovo(c);
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      await semJwt(c, () => c.query(`UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1`, [id]));
      expect((await estado(c, id)).lacrado).toBe(true);
      sucesso(await reabrir(U.comChave, c, id));
      expect(await estado(c, id)).toMatchObject({ lacrado: false, sp: "reprovado" });
    });
  });

  it("6) custo fechado e lacrado são INDEPENDENTES: um não impede nem reabre o outro (spec 8)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semJwt(c, () => c.query(`UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'Antigo C' WHERE id = $1`, [id]));
      const l = sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      expect(l.lacrado).toBe(true);
      expect(await estado(c, id)).toMatchObject({ lacrado: true, cn: "Antigo C" });
      sucesso(await reabrir(U.comChave, c, id));
      expect(await estado(c, id)).toMatchObject({ lacrado: false, cn: "Antigo C" });
      expect((await estado(c, id)).ce).toBeInstanceOf(Date);
      // vice-versa: reabrir_custo (que reabre também os 2 preços) não mexe no lacrado; fechar_custo com o card lacrado passa
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      sucesso(await chama(c, U.comChave, `SELECT public.reabrir_custo($1::uuid) AS r`, [id]));
      expect(await estado(c, id)).toMatchObject({ lacrado: true, nome: NOME_COM_CHAVE, ce: null });
      sucesso(await chama(c, U.comChave, `SELECT public.fechar_custo($1::uuid) AS r`, [id]));
      expect(await estado(c, id)).toMatchObject({ lacrado: true, cn: NOME_COM_CHAVE });
    });
  });

  it("7) coluna só pela RPC: UPDATE/INSERT direto como authenticated recusa 42501 lacrado_so_por_rpc (3 colunas); sem JWT passa; a GUC da RPC não vaza", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      const outro = await cardNovo(c);
      for (const set of ["lacrado = true", "lacrado_em = now()", "lacrado_por_nome = 'Fulano'", "lacrado = true, lacrado_em = now(), lacrado_por_nome = 'Fulano'"]) {
        const e = erro(await chama(c, U.comChave, `UPDATE public.modelos SET ${set} WHERE id = $1`, [id]));
        expect(e.code, set).toBe("42501");
        expect(e.msg, set).toBe("lacrado_so_por_rpc");
      }
      expect((await estado(c, id)).lacrado).toBe(false);
      // INSERT com qualquer das 3 colunas ligadas
      for (const [cols, vals] of [["lacrado", "true"], ["lacrado_em", "now()"], ["lacrado_por_nome", "'Fulano'"]] as const) {
        const e = erro(await chama(c, U.comChave, `INSERT INTO public.modelos (tenant_id, nome, origem, ${cols}) VALUES ($1, 'LR direto', 'interno', ${vals})`, [T]));
        expect(e.code, cols).toBe("42501");
        expect(e.msg, cols).toBe("lacrado_so_por_rpc");
      }
      // INSERT normal (sem as colunas) e UPDATE que NÃO mexe nelas passam
      expect((await chama(c, U.comChave, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'LR direto ok', 'interno')`, [T], false)).ok).toBe(true);
      expect((await chama(c, U.comChave, `UPDATE public.modelos SET nome = 'LR so nome' WHERE id = $1`, [id], false)).ok).toBe(true);
      // UPDATE direto que repete o valor gravado (lacrado = false em card aberto) é neutro e passa
      expect((await chama(c, U.comChave, `UPDATE public.modelos SET lacrado = false WHERE id = $1`, [id], false)).ok).toBe(true);
      // a GUC da RPC é restaurada: depois de fechar, o direto em OUTRO card segue recusado
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      const guc = (await um<{ v: string | null }>(c, `SELECT current_setting('app.lacrado_rpc', true) AS v`)).v;
      expect(guc === null || guc === "" || guc === "off").toBe(true);
      expect(erro(await chama(c, U.comChave, `UPDATE public.modelos SET lacrado = true WHERE id = $1`, [outro])).msg).toBe("lacrado_so_por_rpc");
      // direto em card lacrado: reabrir à mão também é recusado
      expect(erro(await chama(c, U.comChave, `UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = $1`, [id])).msg).toBe("lacrado_so_por_rpc");
      expect((await estado(c, id)).lacrado).toBe(true);
      // sem JWT (migration/psql/service_role) passa; e o CHECK exige "aberto não tem autor"
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [outro]);
        await c.query("SAVEPOINT lr_chk");
        let code = "";
        try {
          await c.query(`UPDATE public.modelos SET lacrado = false, lacrado_em = now() WHERE id = $1`, [outro]);
        } catch (e) {
          code = String((e as { code?: string }).code);
        }
        await c.query("ROLLBACK TO SAVEPOINT lr_chk");
        await c.query("RELEASE SAVEPOINT lr_chk");
        expect(code).toBe("23514");
      });
      expect((await estado(c, outro)).lacrado).toBe(true);
    });
  });

  it("8) salvar_card_planejamento: cabeçalho com `lacrado` IGUAL ao gravado passa (e grava o resto); DIFERENTE = lacrado_so_por_rpc e NADA grava; a chave do Sheet novo (sem `lacrado`) não mexe", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      // card ABERTO: igual (false) passa; diferente (true) recusa e o nome do mesmo cabeçalho NÃO grava
      expect((await salvaHeader(U.semChave, c, id, { nome: "LR a", lacrado: false })).ok).toBe(true);
      expect((await estado(c, id)).nomeCard).toBe("LR a");
      const e = erro(await salvaHeader(U.semChave, c, id, { nome: "LR b", lacrado: true }));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("lacrado_so_por_rpc");
      expect(await estado(c, id)).toMatchObject({ nomeCard: "LR a", lacrado: false });
      // card LACRADO: igual (true) passa e o resto grava; diferente (false) recusa (aba velha não reabre à mão, mesmo sem a chave)
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      expect((await salvaHeader(U.semChave, c, id, { nome: "LR c", lacrado: true })).ok).toBe(true);
      expect(await estado(c, id)).toMatchObject({ nomeCard: "LR c", lacrado: true, nome: NOME_COM_CHAVE });
      const e2 = erro(await salvaHeader(U.semChave, c, id, { nome: "LR d", lacrado: false }));
      expect(e2.msg).toBe("lacrado_so_por_rpc");
      expect(await estado(c, id)).toMatchObject({ nomeCard: "LR c", lacrado: true, nome: NOME_COM_CHAVE });
      // header sem a chave (o Sheet novo): grava o resto e deixa o lacre como está
      expect((await salvaHeader(U.semChave, c, id, { nome: "LR e" })).ok).toBe(true);
      expect(await estado(c, id)).toMatchObject({ nomeCard: "LR e", lacrado: true, nome: NOME_COM_CHAVE });
      // não booleano segue lacrado_invalido (regra da frente anterior, antes de qualquer escrita)
      expect(erro(await salvaHeader(U.semChave, c, id, { lacrado: "sim" })).msg).toMatch(/^lacrado_invalido/);
    });
  });

  it("9) lacrado ANTIGO (lacrado = true gravado sem JWT, sem nome/data): fechar devolve 'Fechado' sem nome; reabrir funciona e zera tudo", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semJwt(c, () => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [id]));
      const e0 = await estado(c, id);
      expect(e0).toMatchObject({ lacrado: true, em: null, nome: null });
      const r = sucesso(await fechar(U.comChave, c, id, e0.rev));
      expect(r).toEqual({ lacrado: true, em: null, por_nome: null, rev: e0.rev });
      expect(await estado(c, id)).toEqual(e0);
      const ra = sucesso(await reabrir(U.comChave, c, id));
      expect(ra).toEqual({ lacrado: false, em: null, por_nome: null, rev: e0.rev + 1 });
    });
  });

  it("10) ACL: anon não executa nada; authenticated executa SÓ os 2 wrappers; os _core/gatilho/canon sem PUBLIC/anon/authenticated; 1 assinatura por nome; DEFINER com search_path=public", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const wrappers = new Set(["public.fechar_lacrado(uuid,integer)", "public.reabrir_lacrado(uuid)"]);
      for (const sig of SIGS) {
        const f = (
          await um<{ anon: boolean; auth: boolean; svc: boolean; publico: boolean; definer: boolean; cfg: string[] | null; n: number }>(
            c,
            `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                    has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                    EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS publico,
                    p.prosecdef AS definer, p.proconfig AS cfg,
                    (SELECT count(*)::int FROM pg_proc q WHERE q.pronamespace = p.pronamespace AND q.proname = p.proname) AS n
               FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
            [sig],
          )
        );
        expect(f, sig).toBeTruthy();
        expect(f.anon, `${sig} anon`).toBe(false);
        expect(f.publico, `${sig} PUBLIC`).toBe(false);
        expect(f.auth, `${sig} authenticated`).toBe(wrappers.has(sig));
        if (wrappers.has(sig)) expect(f.svc, `${sig} service_role`).toBe(true);
        expect(f.n, `${sig}: 1 assinatura por nome`).toBe(1);
        if (sig !== "public._lacrado_grade_canon(jsonb,integer)") {
          expect(f.definer, `${sig} DEFINER`).toBe(wrappers.has(sig) || sig.includes("_core"));
        }
        expect(f.cfg, `${sig} search_path`).toEqual(["search_path=public"]);
      }
    });
  });

  it("11) _lacrado_grade_canon: leitura de célula igual à do CAD (número/texto numérico arredondado, resto = 0), só n > 0, IMMUTABLE; total nunca negativo", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const canon = async (g: string | null, t: number | null) =>
        (await um<{ j: any }>(c, `SELECT public._lacrado_grade_canon($1::jsonb, $2::integer) AS j`, [g, t])).j;
      expect(await canon('{"P":10,"M":"20","G":" 5 ","XG":"x","GG":0,"S":-3,"U":2.5,"B":true,"N":null,"O":{"a":1}}', 37)).toEqual({ t: 37, g: { P: 10, M: 20, G: 5, U: 3 } });
      expect(await canon(null, null)).toEqual({ t: 0, g: {} });
      expect(await canon("[]", -5)).toEqual({ t: 0, g: {} });
      expect(await canon('"texto"', 4)).toEqual({ t: 4, g: {} });
      expect(await canon('{"P":10,"M":0}', 10)).toEqual(await canon('{"P":10}', 10));
      expect(await canon('{"M":20,"P":10}', 30)).toEqual(await canon('{"P":10,"M":20}', 30));
      expect(await canon('{"P":"+7","M":"1.5","G":".4"}', 0)).toEqual({ t: 0, g: { P: 7, M: 2 } });
      const imut = (await um<{ v: string }>(c, `SELECT provolatile AS v FROM pg_proc WHERE oid = to_regprocedure('public._lacrado_grade_canon(jsonb,integer)')`)).v;
      expect(imut).toBe("i");
    });
  });

  it("12) idempotência + ciclo: reaplicar não muda nada; _down apaga só as RPCs e deixa o gatilho NEUTRO (dados ficam); 2ª vez = no-op; ida de novo volta ao mesmo md5", async () => {
    await withTx(async (c) => {
      await aplicaSo470(c);
      const base = await md5s(c);
      expect(Object.values(base).every((m) => !!m)).toBe(true);
      // reaplicar: nada muda
      await aplicarArquivo(c, LACRADO_MIG);
      expect(await md5s(c)).toEqual(base);
      const objetos = async () =>
        um<{ trg: number; chk: number; col: number }>(
          c,
          `SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc' AND NOT tgisinternal AND tgenabled = 'O' AND tgtype = 23) AS trg,
                  (SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND contype = 'c' AND conname = 'modelos_lacrado_aberto_sem_autor_chk' AND convalidated) AS chk,
                  (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lacrado_em', 'lacrado_por_nome')) AS col`,
        );
      expect(await objetos()).toEqual({ trg: 1, chk: 1, col: 2 });
      const id = await cardNovo(c);
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      const id2 = await cardNovo(c); // 2º card fechado: o Salvar do Sheet (cabeçalho com lacrado:false) depois da volta
      sucesso(await fechar(U.comChave, c, id2, (await estado(c, id2)).rev));
      // _down: RPCs somem, o gatilho fica neutro, colunas e valores ficam
      await aplicarArquivo(c, LACRADO_DOWN);
      for (const s of SIGS.slice(0, 4)) expect((await md5s(c))[s], s).toBeNull();
      expect(await lacradoViva(c, "470000")).toBe(false);
      expect(await objetos()).toEqual({ trg: 1, chk: 1, col: 2 });
      expect(await estado(c, id)).toMatchObject({ lacrado: true, nome: NOME_COM_CHAVE });
      const neutro = (await md5s(c))["public.fn_lacrado_so_rpc()"];
      expect(neutro).toBeTruthy();
      expect(neutro).not.toBe(base["public.fn_lacrado_so_rpc()"]);
      // com o neutro o Sheet/aba antiga volta a poder gravar `lacrado` pelo cabeçalho e pela API (o comportamento de antes da frente)
      // (I1) reabrir pela coluna SÓ `lacrado` (sem zerar em/nome à mão): o neutro limpa o autor e a hora, senão o CHECK modelos_lacrado_aberto_sem_autor_chk dá 23514
      const r1 = await chama(c, U.semChave, `UPDATE public.modelos SET lacrado = false WHERE id = $1`, [id]);
      expect(r1.ok, r1.ok ? "" : `${(r1 as { code: string }).code}: ${(r1 as { msg: string }).msg}`).toBe(true);
      expect(await estado(c, id)).toMatchObject({ lacrado: false, em: null, nome: null });
      // (I1) o caminho do Sheet: salvar_card_planejamento com {lacrado:false} num card FECHADO passa depois da volta e deixa o card aberto e sem autor
      expect(await estado(c, id2)).toMatchObject({ lacrado: true, nome: NOME_COM_CHAVE });
      const r2 = await salvaHeader(U.semChave, c, id2, { nome: "LR volta", lacrado: false });
      expect(r2.ok, r2.ok ? "" : `${(r2 as { code: string }).code}: ${(r2 as { msg: string }).msg}`).toBe(true);
      expect(await estado(c, id2)).toMatchObject({ nomeCard: "LR volta", lacrado: false, em: null, nome: null });
      // 2ª vez = no-op
      await aplicarArquivo(c, LACRADO_DOWN);
      expect((await md5s(c))["public.fn_lacrado_so_rpc()"]).toBe(neutro);
      // ida de novo (o texto neutro é aceito pela guarda) = os mesmos md5
      await aplicarArquivo(c, LACRADO_MIG);
      expect(await md5s(c)).toEqual(base);
      expect(await objetos()).toEqual({ trg: 1, chk: 1, col: 2 });
      const e = erro(await chama(c, U.comChave, `UPDATE public.modelos SET lacrado = true WHERE id = $1`, [id]));
      expect(e.msg).toBe("lacrado_so_por_rpc");
    });
  });

  it("13) guardas: texto estranho numa das funções recusa a ida e o _down (P0001, nada muda)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const base = await md5s(c);
      for (const sig of ["public.fechar_lacrado(uuid,integer)", "public._reabrir_lacrado_core(uuid)", "public._lacrado_grade_canon(jsonb,integer)"]) {
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
        expect(def).toContain("AS $function$\n");
        await c.query("SAVEPOINT lr_tamper");
        await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST: 1 linha de comentario a mais\n"));
        const adulterado = await md5s(c);
        expect(adulterado[sig]).not.toBe(base[sig]);
        for (const [rotulo, arq, padrao] of [["ida", LACRADO_MIG, /lacrado470_dep: /], ["down", LACRADO_DOWN, /lacrado470_down: /]] as const) {
          await c.query("SAVEPOINT lr_tamper2");
          let code = "";
          let msg = "";
          try {
            await aplicarArquivo(c, arq);
          } catch (e) {
            code = String((e as { code?: string }).code);
            msg = String((e as Error).message);
          }
          await c.query("ROLLBACK TO SAVEPOINT lr_tamper2");
          await c.query("RELEASE SAVEPOINT lr_tamper2");
          if (rotulo === "down" && sig === "public._lacrado_grade_canon(jsonb,integer)") continue; // o _down não toca o canon
          expect(code, `${rotulo} ${sig}`).toBe("P0001");
          expect(msg, `${rotulo} ${sig}`).toMatch(padrao);
          expect(await md5s(c), `${rotulo} ${sig}: nada muda`).toEqual(adulterado);
        }
        await c.query("ROLLBACK TO SAVEPOINT lr_tamper");
        await c.query("RELEASE SAVEPOINT lr_tamper");
        expect(await md5s(c)).toEqual(base);
      }
    });
  });

  it("14) _down_drop: com as RPCs vivas recusa; depois do _down e com autor gravado recusa sem a GUC; com a GUC apaga gatilho, CHECK, colunas e as 2 funções", async () => {
    await withTx(async (c) => {
      await aplicaSo470(c);
      const existem = async () =>
        (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lacrado_em', 'lacrado_por_nome')")).rowCount;
      const tenta = async (arq: string) => {
        await c.query("SAVEPOINT lr_dd");
        try {
          await aplicarArquivo(c, arq);
          await c.query("RELEASE SAVEPOINT lr_dd");
          return null;
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lr_dd");
          await c.query("RELEASE SAVEPOINT lr_dd");
          return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
        }
      };
      const e1 = await tenta(LACRADO_DOWN_DROP);
      expect(e1).not.toBeNull();
      expect(e1!.code).toBe("P0001");
      expect(e1!.msg).toMatch(/rode o 20261231470000_lacrado_colunas_rpcs_down antes/);
      expect(await existem()).toBe(2);
      const id = await cardNovo(c);
      sucesso(await fechar(U.comChave, c, id, (await estado(c, id)).rev));
      await aplicarArquivo(c, LACRADO_DOWN);
      // LIFO: o `_down_drop` da 470000 só olha o autor DEPOIS de a trava da grade (480000) e a da pedida (510000) terem saído do catálogo — com o 64º aplicado elas existem: os `_down_drop` delas vêm
      // antes (no banco do 63º, sem gancho, não há objeto e isto não faz nada). O que o caso prova da 470000 não muda: recusa pelo autor sem a GUC, e com a GUC apaga tudo.
      await dropLacradoDepoisDe(c, "470000");
      await c.query("SET LOCAL lock_timeout = '3s'");
      const e2 = await tenta(LACRADO_DOWN_DROP);
      expect(e2).not.toBeNull();
      expect(e2!.code).toBe("P0001");
      expect(e2!.msg).toMatch(/app\.confirmo_apagar_lacrado_autor/);
      expect(await existem()).toBe(2);
      await c.query("SET LOCAL app.confirmo_apagar_lacrado_autor = 'sim'");
      await aplicarArquivo(c, LACRADO_DOWN_DROP);
      expect(await existem()).toBe(0);
      const sobra = await um<{ trg: number; chk: number; f: number }>(
        c,
        `SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc') AS trg,
                (SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = 'modelos_lacrado_aberto_sem_autor_chk') AS chk,
                (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fn_lacrado_so_rpc', '_lacrado_grade_canon')) AS f`,
      );
      expect(sobra).toEqual({ trg: 0, chk: 0, f: 0 });
      // a coluna `lacrado` (da frente anterior) segue existindo
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'lacrado'")).n).toBe(1);
      await c.query("SET LOCAL lock_timeout = '3s'");
    });
  });

  it("15) travas da ida (diferença de pg_locks): nada em auth/storage/realtime; AccessExclusive só em modelos (o ALTER TABLE)", async (ctx) => {
    await withTx(async (c) => {
      // O que este caso mede é o ADD COLUMN da ida (AccessExclusive em `modelos`). Com as 2 colunas já no banco (64º aplicado, ou o gancho LACRADO_TXN=1 que as pôs nesta txn) a ida não tem ALTER TABLE
      // nenhum: o cenário não existe. Também não dá para "tirar" as colunas na mesma txn (o `_down` as deixa; só os `_down_drop` as apagam): o DROP COLUMN/DROP TRIGGER seguraria AccessExclusive em
      // modelos/auth/storage/realtime até o fim da txn e entraria na conta do "antes" — o teste passaria sem provar nada. Vale no banco do 63º SEM gancho (o que o deploy encontra); lá roda como sempre.
      const jaTem = (
        await um<{ n: number }>(
          c,
          "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lacrado_em', 'lacrado_por_nome')",
        )
      ).n;
      if (jaTem === 2) return ctx.skip("as colunas lacrado_em/lacrado_por_nome já existem (470000 aplicada, ou gancho LACRADO_TXN): a ida não faz ALTER TABLE; as travas dela se medem no banco do 63º sem gancho");
      await c.query("SET LOCAL statement_timeout = '120s'");
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      let antes = new Set<string>();
      try {
        await aplicaLacrado(c, "469000"); // a permissão (só catálogo) entra antes: a 470000 recusa sem ela
        antes = new Set((await travas()).map(chave));
        if (!(await lacradoViva(c, "470000"))) await aplicarArquivo(c, LACRADO_MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
        await c.query("SET LOCAL lock_timeout = '3s'");
      }
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      const modelosAe = "public.modelos|AccessExclusiveLock";
      expect(antes.has(modelosAe) || novas.map(chave).includes(modelosAe), "modelos em AccessExclusiveLock").toBe(true);
      expect(novas.filter((t) => t.nsp === "public" && t.mode === "AccessExclusiveLock" && t.rel !== "modelos" && !/^(modelos_|pg_)/.test(t.rel ?? ""))).toEqual([]);
    });
  });
  it("16) o _down da 470000 RECUSA com a 510000 viva: a guarda enxerga `lacrado_pedido_travado` (fn_lacrado_oc_item), nao so `lacrado_grade_travada`; LIFO (510000, 500000, 480000) libera", async () => {
    await withTx(async (c) => {
      await aplicaLacrado(c); // 469000 -> 510000, tudo vivo
      // Deploy E (parte d, 999740): `_reabrir_lacrado_core` esta no texto da 999740 e a guarda do `_down` da 470000 recusa ESSE texto ANTES de olhar a 510000. Ordem de volta do Deploy E
      // (docs/regras/deploys-e-volta.md): 999740_down antes da 470000_down. O caso testa a guarda da 510000, nao a da 999740: tira a 999740 daqui (como `aplicaSo470`).
      await desfazE2_740DoLacradoSePreciso(c);
      await c.query("SET LOCAL lock_timeout = '3s'");
      const tenta = async (arq: string) => {
        await c.query("SAVEPOINT lr_510");
        try {
          await aplicarArquivo(c, arq);
          await c.query("RELEASE SAVEPOINT lr_510");
          return null;
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lr_510");
          await c.query("RELEASE SAVEPOINT lr_510");
          return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
        }
      };
      expect(await lacradoViva(c, "510000")).toBe(true);
      // tudo vivo: recusa e manda desfazer a 510000 primeiro (a ordem LIFO)
      const e0 = await tenta(LACRADO_DOWN);
      expect(e0).not.toBeNull();
      expect(e0!.code).toBe("P0001");
      expect(e0!.msg).toMatch(/^lacrado470_down: .*20261231510000_lacrado_trava_pedido_oc_down/);
      expect(await lacradoViva(c, "470000")).toBe(true);

      // DISCRIMINANTE: so a trava do PEDIDO da OC viva. FREIO da 480000 (fn_lacrado_grade passa-direto) e fn_lacrado_produto da 510000 trocada por um passa-direto
      // (era a unica funcao `trg_aab_lacrado_*` da 510000 que cita `lacrado_grade_travada`): a guarda ANTIGA (so olhava essa frase) deixaria o _down passar e
      // as RPCs de reabrir sumiriam com fn_lacrado_oc_item ainda travando o pedido de card lacrado.
      await c.query("SAVEPOINT lr_so_pedido");
      await aplicarArquivo(c, LACRADO_ARQ["480000"].down);
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_lacrado_produto() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; END; $f$`);
      // o item D da 510000 (exclusao do produto comprado lacrado) tambem cita `lacrado_card_excluir`: passa-direto tambem, senao a guarda recusaria por ELE e o caso deixaria de discriminar
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_lacrado_produto_excluir() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN OLD; END; $f$`);
      const viva = await um<{ so_pedido: boolean; sem_grade: boolean; sem_card_excluir: boolean }>(
        c,
        `SELECT (SELECT bool_or(p.prosrc LIKE '%lacrado_pedido_travado%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%') AS so_pedido,
                NOT coalesce((SELECT bool_or(p.prosrc LIKE '%lacrado_grade_travada%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                               WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%' AND t.tgname <> 'trg_aab_lacrado_so_rpc'), false) AS sem_grade,
                NOT coalesce((SELECT bool_or(p.prosrc LIKE '%lacrado_card_excluir%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                               WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%'), false) AS sem_card_excluir`,
      );
      expect(viva, "palco: so o pedido da OC segue travando").toEqual({ so_pedido: true, sem_grade: true, sem_card_excluir: true });
      const e1 = await tenta(LACRADO_DOWN);
      expect(e1, "a guarda tem de enxergar fn_lacrado_oc_item").not.toBeNull();
      expect(e1!.code).toBe("P0001");
      expect(e1!.msg).toMatch(/^lacrado470_down: .*20261231510000_lacrado_trava_pedido_oc_down/);
      expect(await lacradoViva(c, "470000"), "nada mudou").toBe(true);
      await c.query("ROLLBACK TO SAVEPOINT lr_so_pedido");
      await c.query("RELEASE SAVEPOINT lr_so_pedido");

      // LIFO de verdade: 510000_down (e 500000, 480000) e so depois o da 470000 passa
      await voltaLacradoSePreciso(c, "470000");
      expect(await lacradoViva(c, "510000")).toBe(false);
      expect(await lacradoViva(c, "480000")).toBe(false);
      expect(await lacradoViva(c, "470000")).toBe(false);
    });
  });
  it("18) o _down_drop da 480000 RECUSA com a 510000 viva (alguma outra funcao ainda cita _lacrado_card): depois do FREIO da 480000 recusa e NADA muda; so passa depois do FREIO da 510000 (LIFO)", async () => {
    await withTx(async (c) => {
      await aplicaLacrado(c); // 469000 -> 510000, tudo vivo
      await c.query("SET LOCAL lock_timeout = '3s'");
      const tenta = async (arq: string) => {
        await c.query("SAVEPOINT lr_dd480");
        try {
          await aplicarArquivo(c, arq);
          await c.query("RELEASE SAVEPOINT lr_dd480");
          return null;
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lr_dd480");
          await c.query("RELEASE SAVEPOINT lr_dd480");
          return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
        }
      };
      const existe = async (nome: string) => (await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [nome])).n === "1";
      // FREIO da 480000 (fn_lacrado_grade e a nova fn_lacrado_card_excluir viram passa-direto); a 510000 segue viva e ainda le _lacrado_card
      await aplicarArquivo(c, LACRADO_ARQ["480000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoViva(c, "510000")).toBe(true);
      const e1 = await tenta(LACRADO_ARQ["480000"].downDrop!);
      expect(e1, "a 510000 viva (fn_lacrado_produto cita _lacrado_card) tem de barrar o _down_drop da 480000").not.toBeNull();
      expect(e1!.code).toBe("P0001");
      expect(e1!.msg).toMatch(/^lacrado480_dd: .*_lacrado_card.*20261231510000_lacrado_trava_pedido_oc_down/);
      // NADA mudou: as funcoes e o gatilho da 480000 seguem la
      expect(await existe("_lacrado_card")).toBe(true);
      expect(await existe("fn_lacrado_grade")).toBe(true);
      expect(await existe("fn_lacrado_card_excluir")).toBe(true);
      expect(
        (await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_aab_lacrado_grade', 'trg_aab_lacrado_card_excluir')`)).n,
      ).toBe("2");
      // LIFO: FREIO da 510000 (fn_lacrado_produto vira passa-direto e deixa de citar _lacrado_card) e agora o _down_drop da 480000 passa
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await tenta(LACRADO_ARQ["480000"].downDrop!)).toBeNull();
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await existe("_lacrado_card")).toBe(false);
      expect(await existe("fn_lacrado_grade")).toBe(false);
      expect(await existe("fn_lacrado_card_excluir")).toBe(false);
      expect(
        (await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_aab_lacrado_grade', 'trg_aab_lacrado_card_excluir')`)).n,
      ).toBe("0");
    });
  });
  it("17) CADEIA INTEIRA: ida (469000 -> 510000) -> volta LIFO -> ida de novo = os MESMOS md5 de todas as funcoes; as guardas e as pos-condicoes dos arquivos (que conferem os md5 pinados) passam nos 2 sentidos; depois os _down_drop em ordem", async () => {
    await withTx(async (c) => {
      const funcoes = async (): Promise<Record<string, string>> =>
        Object.fromEntries(
          (
            await c.query(
              `SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS sig, md5(pg_get_functiondef(p.oid)) AS m FROM pg_proc p
                WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE '%lacrado%' OR p.proname IN ('_exportar_produtos_core', '_relatorio_dim_sql', '_exige_delegacao_preco', 'fn_preco_perm_so_rpc'))
                ORDER BY 1`,
            )
          ).rows.map((r) => [r.sig, r.m]),
        );
      const ids = ["469000", "470000", "480000", "500000", "510000"] as const;
      const vivas = async () => {
        const o: Record<string, boolean> = {};
        for (const i of ids) o[i] = await lacradoViva(c, i); // uma consulta de cada vez no mesmo client
        return o;
      };
      const md5Por = (fs: Record<string, string>, nome: string): string => fs[Object.keys(fs).find((k) => k.startsWith(nome + "("))!];
      await voltaLacradoSePreciso(c); // ponto de partida: o "antes" da frente inteira
      const antes = await funcoes();
      expect(await vivas()).toEqual({ "469000": false, "470000": false, "480000": false, "500000": false, "510000": false });
      await aplicaLacrado(c); // ida: cada arquivo confere o md5 que a anterior deixou (guarda) e o proprio (pos-condicao)
      expect(await vivas()).toEqual({ "469000": true, "470000": true, "480000": true, "500000": true, "510000": true });
      const ida1 = await funcoes();
      await voltaLacradoSePreciso(c); // volta LIFO: 510000, 500000, 480000, 470000, 469000
      expect(await vivas()).toEqual({ "469000": false, "470000": false, "480000": false, "500000": false, "510000": false });
      const volta = await funcoes();
      // as 4 funcoes que a frente TROCA voltam ao ANTES; as neutras (gatilhos) ficam com o md5 que o _down pina
      expect(md5Por(volta, "_exportar_produtos_core")).toBe(LACRADO_MD5["public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)"].antes);
      expect(md5Por(volta, "_relatorio_dim_sql")).toBe(LACRADO_MD5["public._relatorio_dim_sql(text)"].antes);
      expect(md5Por(ida1, "_exportar_produtos_core")).toBe(LACRADO_MD5["public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)"].depois);
      expect(md5Por(ida1, "_relatorio_dim_sql")).toBe(LACRADO_MD5["public._relatorio_dim_sql(text)"].depois);
      const downs470 = readFileSync(RAIZ + LACRADO_ARQ["470000"].down, "utf8");
      expect(downs470, "o neutro de fn_lacrado_so_rpc que o _down deixa e o que o arquivo pina").toContain(md5Por(volta, "fn_lacrado_so_rpc"));
      await aplicaLacrado(c); // ida de novo (a guarda aceita os neutros que a volta deixou)
      expect(await funcoes()).toEqual(ida1);
      expect(ida1).not.toEqual(antes);
      // _down_drop opcionais, DEPOIS e em ordem LIFO: 510000, 480000, 470000
      await voltaLacradoSePreciso(c);
      for (const id of ["510000", "480000", "470000"] as const) {
        await aplicarArquivo(c, LACRADO_ARQ[id].downDrop!);
        await c.query("SET LOCAL lock_timeout = '3s'");
      }
      const sobra = Object.keys(await funcoes()).filter((k) => /lacrado/.test(k));
      expect(sobra, "nenhuma funcao da frente sobra depois dos 3 _down_drop").toEqual([]);
    });
  });
});
