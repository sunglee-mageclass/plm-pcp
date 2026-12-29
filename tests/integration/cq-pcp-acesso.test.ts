/**
 * CQ do PCP (Deploy F, Tarefa 4) - acesso, portao da Expedicao (PP/PA/PI) e versao: o que a revisao provou a mao, agora como teste.
 *
 * Cobre as 2 RPCs (`salvar_cq_pcp` / `reabrir_cq_pcp`) e a tabela `producao_cq_pcp` por FORA da validacao das medidas (cq-pcp-validacao), do ciclo das
 * migrations e do portao unico (cq-pcp-ciclo) e da Auditoria (cq-pcp-auditoria): quem pode ver / editar, a loja, o modulo, o portao da Expedicao, a versao (P0409),
 * o ciclo salvar/confirmar/reabrir, a unicidade 1:1 por modelo, o interruptor que so oculta, o reset da loja e a FK de loja.
 *
 * Os 5 papeis do palco (`palcoCqPcp`): `editor` (Ver + Editar), `leitor` (so Ver), `semPermissao`, `outraLoja` (comum de OUTRA loja, Ver + Editar la) e, aqui, um
 * admin da outra loja criado no teste. Toda leitura "vazia" so vale depois de provar, como dono do banco, que a linha EXISTE (senao 0 linhas provaria nada).
 *
 * Cada `it` roda em `withTx` (BEGIN...ROLLBACK): nada fica gravado. A frente e aplicada DENTRO da transacao quando ainda nao esta viva (`aplicaCqPcp`).
 * Erro esperado FORA de `comoUsuario` (dono do banco, papel anon) aborta a transacao do teste: cada um vai dentro do seu SAVEPOINT (`tenta`, `comoAnon`).
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-acesso.test.ts --no-file-parallelism
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um, semJwt, semUsuario, comoUsuario as comoUsuarioDb, USER_TESTE as SUPER, TENANT_TESTE as T } from "./db";
import { LINHA_OK, aplicaCqPcp, comoUsuario, palcoCqPcp, type PalcoCqPcp } from "./cq-pcp-helpers";
import { UID, comoLogin, criaUsuario } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 90_000;
/** a loja que nenhum teste usa */
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";

/** Casa o codigo E a mensagem INTEIRA: 42501 e o mesmo para permissao de pagina, modulo desligado, 'Nao autenticado' e 'permission denied'. */
const SEM_PERMISSAO = { code: "42501", message: "sem_permissao_pagina: producao_cq_pcp" };
const MODULO_OFF = { code: "42501", message: "modulo_desligado: producao" };
const NAO_ACHEI_MODELO = { code: "P0002", message: "nao_encontrado: modelo" };
const EXPEDICAO_PENDENTE = { code: "P0001", message: "cq_pcp_expedicao_pendente" };
const CONFLITO = { code: "P0409", message: "conflito_versao: cq_pcp" };
const JA_CONFIRMADO = { code: "P0001", message: "cq_pcp_ja_confirmado" };
const NAO_CONFIRMADO = { code: "P0001", message: "cq_pcp_nao_confirmado" };
const SEM_TABELA = { code: "42501", message: "permission denied for table producao_cq_pcp" };

const GOLA = (cm: number) => ({ chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm }] });

interface Linha {
  status: string;
  rev: number;
  linhas: unknown;
  tenant_id: string;
  confirmado_em: string | null;
  confirmado_por: string | null;
  confirmado_por_nome: string | null;
  reaberto_em: string | null;
  reaberto_por: string | null;
  reaberto_por_nome: string | null;
}

interface Cena {
  c: Client;
  p: PalcoCqPcp;
  /** salva COMO `quem` (papel `authenticated`, RLS vale); `o.modeloId` troca o modelo do palco. Devolve o jsonb da RPC. */
  salvar: (quem: string, linhas: unknown, o?: { confirmar?: boolean; rev?: number | null; modeloId?: string }) => Promise<any>;
  reabrir: (quem: string, rev: number | null, modeloId?: string) => Promise<any>;
  /** quantas linhas `quem` ENXERGA do CQ do PCP deste modelo (pela RLS) */
  le: (quem: string, modeloId?: string) => Promise<number>;
  /** a linha como DONO do banco (sem RLS); `null` se nao existe */
  gravada: (modeloId?: string) => Promise<Linha | null>;
}

async function cena(fn: (x: Cena) => Promise<void>, palco: Parameters<typeof palcoCqPcp>[1] = {}): Promise<void> {
  await withTx(async (c) => {
    await aplicaCqPcp(c);
    const p = await palcoCqPcp(c, palco);
    const salvar: Cena["salvar"] = (quem, linhas, o = {}) =>
      comoUsuario(c, quem, async () => (await c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, $3, $4) AS r", [o.modeloId ?? p.modeloId, JSON.stringify(linhas), o.confirmar ?? false, o.rev ?? null])).rows[0].r);
    const reabrir: Cena["reabrir"] = (quem, rev, modeloId) =>
      comoUsuario(c, quem, async () => (await c.query("SELECT public.reabrir_cq_pcp($1, $2) AS r", [modeloId ?? p.modeloId, rev])).rows[0].r);
    const le: Cena["le"] = (quem, modeloId) =>
      comoUsuario(c, quem, async () => Number((await c.query("SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [modeloId ?? p.modeloId])).rows[0].n));
    const gravada: Cena["gravada"] = async (modeloId) =>
      (
        await c.query(
          `SELECT status, rev, linhas, tenant_id, confirmado_em, confirmado_por, confirmado_por_nome, reaberto_em, reaberto_por, reaberto_por_nome
             FROM public.producao_cq_pcp WHERE modelo_id = $1`,
          [modeloId ?? p.modeloId],
        )
      ).rows[0] ?? null;
    await fn({ c, p, salvar, reabrir, le, gravada });
  });
}

/** Um comando como DONO do banco que PODE falhar: dentro de um SAVEPOINT, para a transacao do teste continuar usavel. */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ erro: null | { code: string; message: string }; rowCount: number | null }> {
  await c.query("SAVEPOINT cq_acesso");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT cq_acesso");
    return { erro: null, rowCount: r.rowCount };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT cq_acesso");
    await c.query("RELEASE SAVEPOINT cq_acesso");
    return { erro: { code: e.code, message: String(e.message) }, rowCount: null };
  }
}

/** Roda `fn` como o papel `anon` do PostgREST (sem JWT). O que `fn` fizer e desfeito ao sair, com erro ou sem. */
async function comoAnon<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  await c.query("SAVEPOINT cq_anon");
  try {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("SET LOCAL ROLE anon");
    return await fn();
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT cq_anon");
    await c.query("RELEASE SAVEPOINT cq_anon");
  }
}

/** Escrita de PREPARACAO na config da loja (como migration, sem JWT: com JWT so o super admin muda `modules`). Confere que a linha existe e que o valor gravou. */
async function configLoja(c: Client, set: string, params: unknown[] = []): Promise<void> {
  await semJwt(c, async () => {
    const r = await c.query(`UPDATE public.tenant_config SET ${set} WHERE tenant_id = $1`, [T, ...params]);
    expect(r.rowCount, "a Loja Teste precisa de 1 linha em tenant_config").toBe(1);
  });
}

/** A Expedicao (o CQ) do CAD passa a confirmada, como o CQ deixa na tabela. */
const confirmaExpedicao = (c: Client, cadId: string) => c.query("UPDATE public.controle_qualidade SET status = 'confirmado', confirmado_at = now() WHERE cad_id = $1", [cadId]);

/** Um servico ATIVO do CAD na etapa dada (nome unico: UNIQUE por loja + nome). */
async function servico(c: Client, cadId: string, etapa: "pos_costura" | "ate_costura", ativo = true): Promise<void> {
  const cat = await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, ativo, etapa) VALUES ($1, $2, true, $3) RETURNING id", [T, `ITEST CQ PCP ${randomUUID().slice(0, 8)}`, etapa]);
  await c.query("INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, $4)", [cadId, T, cat.id, ativo]);
}

/** Um modelo de uma loja (sem CAD, sem CQ): o produto comprado que ainda nao foi recebido, ou o modelo de OUTRA loja. */
async function modeloDe(c: Client, tenant: string, origem: "interno" | "revenda" | "importado" = "interno"): Promise<string> {
  return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $3, $2) RETURNING id", [tenant, origem, `ITEST CQ PCP ${randomUUID().slice(0, 8)}`])).id;
}

/** A outra loja do palco: a de `p.outraLoja` (nunca a Loja Teste nem a Ave Rara). */
async function outraLojaDe(c: Client, p: PalcoCqPcp): Promise<string> {
  const t = (await um<{ t: string }>(c, "SELECT tenant_id AS t FROM public.users WHERE id = $1", [p.outraLoja])).t;
  expect(t).not.toBe(T);
  expect(t).not.toBe(AVE_RARA);
  return t;
}

describe.skipIf(!RODA)("cq-pcp-acesso: quem acessa, portao da Expedicao, versao, ciclo e integridade", () => {
  it(
    "sem_permissao: salvar e reabrir -> 42501 'sem_permissao_pagina: producao_cq_pcp'; a SELECT le 0 linhas (com a linha existindo)",
    () =>
      cena(async ({ p, salvar, reabrir, le, gravada }) => {
        const r = await salvar(p.editor, [LINHA_OK], { confirmar: true });
        const antes = await gravada();
        expect(antes).toMatchObject({ status: "confirmado", rev: r.rev });
        expect(await le(p.editor), "a linha existe e quem tem permissao a ve").toBe(1);

        await expect(salvar(p.semPermissao, [LINHA_OK], { rev: r.rev })).rejects.toMatchObject(SEM_PERMISSAO);
        await expect(salvar(p.semPermissao, [LINHA_OK], { confirmar: true, rev: r.rev })).rejects.toMatchObject(SEM_PERMISSAO);
        await expect(reabrir(p.semPermissao, r.rev)).rejects.toMatchObject(SEM_PERMISSAO);
        expect(await le(p.semPermissao)).toBe(0);
        expect(await gravada(), "nada mudou").toEqual(antes);
      }),
    T_MAX,
  );

  it(
    "so_ver: le a linha (1); salvar, confirmar e reabrir -> 42501 'sem_permissao_pagina: producao_cq_pcp' e o estado fica como estava",
    () =>
      cena(async ({ p, salvar, reabrir, le, gravada }) => {
        const r1 = await salvar(p.editor, [LINHA_OK]);
        expect(await le(p.leitor)).toBe(1);
        await expect(salvar(p.leitor, [LINHA_OK, GOLA(10)], { rev: r1.rev })).rejects.toMatchObject(SEM_PERMISSAO);
        await expect(salvar(p.leitor, [LINHA_OK], { confirmar: true, rev: r1.rev })).rejects.toMatchObject(SEM_PERMISSAO);
        expect(await gravada()).toMatchObject({ status: "pendente", rev: r1.rev, linhas: [LINHA_OK] });

        // reabrir sobre uma linha CONFIRMADA: a recusa e a de permissao, nao a de estado
        const r2 = await salvar(p.editor, [LINHA_OK], { confirmar: true, rev: r1.rev });
        await expect(reabrir(p.leitor, r2.rev)).rejects.toMatchObject(SEM_PERMISSAO);
        const antes = await gravada();
        expect(antes).toMatchObject({ status: "confirmado", rev: r2.rev });
        expect(await le(p.leitor)).toBe(1);
      }),
    T_MAX,
  );

  it(
    "editar: salva (rascunho), confirma e reabre, e a linha mostra quem fez cada passo",
    () =>
      cena(async ({ p, salvar, reabrir, le, gravada }) => {
        const r1 = await salvar(p.editor, [LINHA_OK]);
        expect(r1).toMatchObject({ status: "pendente", rev: 1, confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null });
        expect(r1.linhas).toEqual([LINHA_OK]);

        const r2 = await salvar(p.editor, [LINHA_OK], { confirmar: true, rev: r1.rev });
        expect(r2).toMatchObject({ status: "confirmado", rev: 2, confirmado_por_nome: "cq editor" });
        expect(r2.confirmado_em).not.toBeNull();

        const r3 = await reabrir(p.editor, r2.rev);
        expect(r3).toMatchObject({ status: "pendente", rev: 3, confirmado_em: null, confirmado_por_nome: null, reaberto_por_nome: "cq editor" });
        expect(r3.reaberto_em).not.toBeNull();
        expect(r3.linhas).toEqual([LINHA_OK]);

        expect(await le(p.editor)).toBe(1);
        expect(await gravada()).toMatchObject({ status: "pendente", rev: 3, tenant_id: T });
      }),
    T_MAX,
  );

  it(
    "outra_loja: admin e usuario comum de OUTRA loja -> P0002 'nao_encontrado: modelo' (salvar e reabrir); o usuario de outra loja le 0 linhas",
    () =>
      cena(async ({ c, p, salvar, reabrir, le, gravada }) => {
        const outra = await outraLojaDe(c, p);
        // um ADMIN da outra loja (passa em toda permissao de pagina: so a loja o barra)
        const admin = randomUUID();
        await semJwt(c, async () => {
          await criaUsuario(c, admin, outra, "cq admin outra loja");
          await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')", [admin]);
        });
        const r = await salvar(p.editor, [LINHA_OK], { confirmar: true });
        const antes = await gravada();
        expect(antes).toMatchObject({ status: "confirmado", tenant_id: T });
        expect(await le(p.editor)).toBe(1);

        for (const quem of [admin, p.outraLoja]) {
          await expect(salvar(quem, [LINHA_OK], { rev: r.rev }), "salvar").rejects.toMatchObject(NAO_ACHEI_MODELO);
          await expect(salvar(quem, [LINHA_OK], { confirmar: true, rev: null }), "confirmar").rejects.toMatchObject(NAO_ACHEI_MODELO);
          await expect(reabrir(quem, r.rev), "reabrir").rejects.toMatchObject(NAO_ACHEI_MODELO);
        }
        expect(await le(p.outraLoja)).toBe(0);
        expect(await le(admin)).toBe(0);
        expect(await gravada(), "nada mudou").toEqual(antes);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE tenant_id = $1", [outra])).n), "nada nasceu na outra loja").toBe(0);
      }),
    T_MAX,
  );

  it(
    "direto_negado: INSERT/UPDATE/DELETE na tabela, as 2 _core e o anon nos wrappers -> permission denied (a RLS nem entra)",
    () =>
      cena(async ({ c, p, salvar, gravada }) => {
        const r = await salvar(p.editor, [LINHA_OK], { confirmar: true });
        const antes = await gravada();

        const dml: Array<[string, string, unknown[]]> = [
          ["INSERT", "INSERT INTO public.producao_cq_pcp (tenant_id, modelo_id) VALUES ($1, $2)", [T, p.modeloId]],
          ["UPDATE", "UPDATE public.producao_cq_pcp SET status = 'pendente' WHERE modelo_id = $1", [p.modeloId]],
          ["DELETE", "DELETE FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId]],
        ];
        // o editor E o super admin (o papel `authenticated` e o mesmo: o privilegio de tabela vale antes de qualquer permissao de pagina)
        for (const quem of [p.editor, SUPER]) {
          for (const [nome, sql, params] of dml) {
            await expect(comoUsuario(c, quem, () => c.query(sql, params)), `${nome} como ${quem === SUPER ? "super admin" : "editor"}`).rejects.toMatchObject(SEM_TABELA);
          }
          await expect(
            comoUsuario(c, quem, () => c.query("SELECT public._salvar_cq_pcp_core($1, $2, '[]'::jsonb, false, NULL)", [T, p.modeloId])),
            "_salvar_cq_pcp_core",
          ).rejects.toMatchObject({ code: "42501", message: "permission denied for function _salvar_cq_pcp_core" });
          await expect(
            comoUsuario(c, quem, () => c.query("SELECT public._reabrir_cq_pcp_core($1, $2, $3)", [T, p.modeloId, r.rev])),
            "_reabrir_cq_pcp_core",
          ).rejects.toMatchObject({ code: "42501", message: "permission denied for function _reabrir_cq_pcp_core" });
        }

        // anon: nem os wrappers nem a tabela
        await expect(comoAnon(c, () => c.query("SELECT public.salvar_cq_pcp($1, '[]'::jsonb, false, NULL)", [p.modeloId]))).rejects.toMatchObject({ code: "42501", message: "permission denied for function salvar_cq_pcp" });
        await expect(comoAnon(c, () => c.query("SELECT public.reabrir_cq_pcp($1, NULL)", [p.modeloId]))).rejects.toMatchObject({ code: "42501", message: "permission denied for function reabrir_cq_pcp" });
        // (a leitura do anon cai no privilegio da tabela OU no da funcao da policy, o que o planejador checar primeiro; as duas sao 42501 "permission denied")
        await expect(comoAnon(c, () => c.query("SELECT count(*) FROM public.producao_cq_pcp"))).rejects.toMatchObject({ code: "42501", message: expect.stringMatching(/^permission denied for (table producao_cq_pcp|function get_user_tenant_id)$/) });

        // o catalogo diz o mesmo (ACL): a tabela so leitura para `authenticated`, nada para `anon`; wrappers so para quem loga; as `_core` fechadas
        const priv = async (sql: string) => (await um<{ ok: boolean }>(c, sql)).ok;
        for (const op of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
          expect(await priv(`SELECT has_table_privilege('authenticated', 'public.producao_cq_pcp', '${op}') AS ok`), `authenticated ${op}`).toBe(false);
        }
        expect(await priv("SELECT has_table_privilege('authenticated', 'public.producao_cq_pcp', 'SELECT') AS ok")).toBe(true);
        for (const op of ["SELECT", "INSERT", "UPDATE", "DELETE"]) expect(await priv(`SELECT has_table_privilege('anon', 'public.producao_cq_pcp', '${op}') AS ok`), `anon ${op}`).toBe(false);
        for (const w of ["salvar_cq_pcp(uuid,jsonb,boolean,integer)", "reabrir_cq_pcp(uuid,integer)"]) {
          expect(await priv(`SELECT has_function_privilege('anon', 'public.${w}', 'EXECUTE') AS ok`), `anon ${w}`).toBe(false);
          expect(await priv(`SELECT has_function_privilege('authenticated', 'public.${w}', 'EXECUTE') AS ok`), `authenticated ${w}`).toBe(true);
          expect(await priv(`SELECT NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public.${w}') AND a.grantee = 0) AS ok`), `PUBLIC ${w}`).toBe(true);
        }
        for (const f of ["_salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)", "_reabrir_cq_pcp_core(uuid,uuid,integer)"]) {
          for (const papel of ["anon", "authenticated"]) expect(await priv(`SELECT has_function_privilege('${papel}', 'public.${f}', 'EXECUTE') AS ok`), `${papel} ${f}`).toBe(false);
        }
        expect(await gravada(), "nada mudou").toEqual(antes);
      }),
    T_MAX,
  );

  it(
    "modulo_desligado: producao off -> 42501 'modulo_desligado: producao' em salvar e reabrir (antes da permissao de pagina); religado, volta a gravar",
    () =>
      cena(async ({ c, p, salvar, reabrir, gravada }) => {
        const r = await salvar(p.editor, [LINHA_OK], { confirmar: true });
        const antes = await gravada();
        await configLoja(c, "modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('producao'::text, false)");
        expect((await um<{ m: string }>(c, "SELECT modules ->> 'producao' AS m FROM public.tenant_config WHERE tenant_id = $1", [T])).m).toBe("false");

        // o modulo e a 1a porta: vale ate para quem nem tem a permissao de pagina
        for (const quem of [p.editor, p.leitor, p.semPermissao]) {
          await expect(salvar(quem, [LINHA_OK], { rev: r.rev })).rejects.toMatchObject(MODULO_OFF);
          await expect(reabrir(quem, r.rev)).rejects.toMatchObject(MODULO_OFF);
        }
        expect(await gravada(), "nada mudou").toEqual(antes);

        await configLoja(c, "modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('producao'::text, true)");
        const r3 = await reabrir(p.editor, r.rev);
        expect(r3.status).toBe("pendente");
      }),
    T_MAX,
  );

  it(
    "gate_expedicao: Expedicao pendente -> 'cq_pcp_expedicao_pendente'; confirmada -> grava",
    () =>
      cena(
        async ({ c, p, salvar, gravada }) => {
          await expect(salvar(p.editor, [LINHA_OK])).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          await expect(salvar(p.editor, [LINHA_OK], { confirmar: true })).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          expect(await gravada()).toBeNull();
          await confirmaExpedicao(c, p.cadId);
          expect((await salvar(p.editor, [LINHA_OK])).status).toBe("pendente");
        },
        { expedicao: "pendente" },
      ),
    T_MAX,
  );

  it(
    "gate_expedicao_pos_costura: com servico pos-costura ativo, o Pre confirmado nao basta: Pos pendente -> 'cq_pcp_expedicao_pendente'; Pos confirmado -> grava",
    () =>
      cena(async ({ c, p, salvar, gravada }) => {
        await servico(c, p.cadId, "pos_costura");
        expect((await um<{ s: string; sp: string }>(c, "SELECT status AS s, status_pos AS sp FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId]))).toEqual({ s: "confirmado", sp: "pendente" });
        await expect(salvar(p.editor, [LINHA_OK])).rejects.toMatchObject(EXPEDICAO_PENDENTE);
        await expect(salvar(p.editor, [LINHA_OK], { confirmar: true })).rejects.toMatchObject(EXPEDICAO_PENDENTE);
        expect(await gravada()).toBeNull();

        await c.query("UPDATE public.controle_qualidade SET status_pos = 'confirmado', confirmado_pos_at = now() WHERE cad_id = $1", [p.cadId]);
        const r = await salvar(p.editor, [LINHA_OK]);
        expect(r).toMatchObject({ status: "pendente", rev: 1 });
      }),
    T_MAX,
  );

  it(
    "gate_expedicao_so_pos_costura_ativo_segura: servico ate-costura ativo ou pos-costura INATIVO nao seguram; o Pre pendente segura sempre",
    () =>
      cena(
        async ({ c, p, salvar, gravada }) => {
          // (Deploy F, 71o) o palco nasce com a Expedicao PENDENTE: o INTERNO nao aceita servico ate a costura novo com ela confirmada (trava das etapas anteriores).
          // Os servicos nascem primeiro e a Expedicao e confirmada depois, como a Expedicao deixa.
          await servico(c, p.cadId, "ate_costura");
          await servico(c, p.cadId, "pos_costura", false);
          await confirmaExpedicao(c, p.cadId);
          expect((await salvar(p.editor, [LINHA_OK])).status).toBe("pendente");
          // Pre desfeito: o portao volta a segurar, mesmo com o Pos "confirmado"
          await c.query("UPDATE public.controle_qualidade SET status = 'pendente', status_pos = 'confirmado' WHERE cad_id = $1", [p.cadId]);
          const g = await gravada();
          await expect(salvar(p.editor, [LINHA_OK, GOLA(1)], { rev: g!.rev })).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          expect(await gravada()).toEqual(g);
        },
        { expedicao: "pendente" },
      ),
    T_MAX,
  );

  it.each(["revenda", "importado"] as const)(
    "gate_pa_pi (%s): sem recebimento confirmado -> 'cq_pcp_expedicao_pendente' (sem CAD e com CAD + CQ pendente); com o CQ confirmado -> grava",
    (origem) =>
      cena(
        async ({ c, p, salvar, reabrir, gravada }) => {
          // 1) comprado que ainda nao foi recebido: nao ha CAD (o recebimento e que o materializa, com o CQ pendente)
          const semCad = await modeloDe(c, T, origem);
          await expect(salvar(p.editor, [LINHA_OK], { modeloId: semCad })).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          expect(await gravada(semCad)).toBeNull();
          // 2) recebido (CAD + CQ pendente): ainda nao libera
          expect((await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [p.modeloId])).o).toBe(origem);
          await expect(salvar(p.editor, [LINHA_OK])).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          await expect(salvar(p.editor, [LINHA_OK], { confirmar: true })).rejects.toMatchObject(EXPEDICAO_PENDENTE);
          expect(await gravada()).toBeNull();
          // 3) o CQ confirmado libera: rascunho, confirmar e reabrir
          await confirmaExpedicao(c, p.cadId);
          const r1 = await salvar(p.editor, [LINHA_OK]);
          expect(r1.status).toBe("pendente");
          const r2 = await salvar(p.editor, [LINHA_OK], { confirmar: true, rev: r1.rev });
          expect(r2.status).toBe("confirmado");
          expect((await reabrir(p.editor, r2.rev)).status).toBe("pendente");
        },
        { origem, expedicao: "pendente" },
      ),
    T_MAX,
  );

  it(
    "versao: rev velho ou NULL com linha existente -> P0409 'conflito_versao: cq_pcp' (salvar e reabrir); o 1o gravar aceita NULL e 0",
    () =>
      cena(async ({ c, p, salvar, reabrir, gravada }) => {
        // 1o gravar: NULL e 0 passam (um modelo para cada); um numero qualquer sem linha e conflito
        const a = await salvar(p.editor, [LINHA_OK], { rev: null });
        expect(a.rev).toBe(1);
        const m2 = await palcoCqPcp(c);
        expect((await salvar(p.editor, [LINHA_OK], { rev: 0, modeloId: m2.modeloId })).rev).toBe(1);
        const m3 = await palcoCqPcp(c);
        await expect(salvar(p.editor, [LINHA_OK], { rev: 3, modeloId: m3.modeloId })).rejects.toMatchObject(CONFLITO);
        expect(await gravada(m3.modeloId)).toBeNull();

        // com a linha existente (rev 1): NULL, 0 e um numero errado sao conflito; o certo grava e sobe o rev
        const nova = [{ ...LINHA_OK, medidas: [{ tam: "38", cm: 93 }] }];
        for (const rev of [null, 0, 99]) await expect(salvar(p.editor, nova, { rev }), `salvar com rev ${rev}`).rejects.toMatchObject(CONFLITO);
        expect(await gravada()).toMatchObject({ rev: 1, linhas: [LINHA_OK] });
        const b = await salvar(p.editor, nova, { rev: 1 });
        expect(b.rev).toBe(2);
        // o rev de antes (1) agora e velho: conflito, e o que a outra pessoa gravou fica
        await expect(salvar(p.editor, [LINHA_OK], { rev: 1 })).rejects.toMatchObject(CONFLITO);
        expect(await gravada()).toMatchObject({ rev: 2, linhas: nova });

        // reabrir: mesma regra
        const conf = await salvar(p.editor, nova, { confirmar: true, rev: b.rev });
        expect(conf.rev).toBe(3);
        for (const rev of [null, 0, b.rev]) await expect(reabrir(p.editor, rev), `reabrir com rev ${rev}`).rejects.toMatchObject(CONFLITO);
        expect(await gravada()).toMatchObject({ status: "confirmado", rev: 3 });
        expect((await reabrir(p.editor, conf.rev)).rev).toBe(4);
        // sem linha nenhuma, um numero qualquer e conflito (NULL/0 dao 'nao esta confirmado': ver o teste `ciclo`)
        await expect(reabrir(p.editor, 5, m3.modeloId)).rejects.toMatchObject(CONFLITO);
      }),
    T_MAX,
  );

  it(
    "ciclo: salvar em confirmado -> 'cq_pcp_ja_confirmado'; reabrir pendente (ou sem linha) -> 'cq_pcp_nao_confirmado'; reabrir mantem as medidas e carimba quem reabriu",
    () =>
      cena(async ({ c, p, salvar, reabrir, gravada }) => {
        const sem = await palcoCqPcp(c);
        await expect(reabrir(p.editor, null, sem.modeloId), "sem linha").rejects.toMatchObject(NAO_CONFIRMADO);

        const medidas = [LINHA_OK, { chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm: 10.5 }, { tam: "40", cm: 11 }] }];
        const r1 = await salvar(p.editor, medidas);
        await expect(reabrir(p.editor, r1.rev), "pendente").rejects.toMatchObject(NAO_CONFIRMADO);

        const r2 = await salvar(p.editor, medidas, { confirmar: true, rev: r1.rev });
        // com o rev CERTO a recusa e a de estado (o rev errado daria P0409 antes)
        await expect(salvar(p.editor, medidas, { rev: r2.rev })).rejects.toMatchObject(JA_CONFIRMADO);
        await expect(salvar(p.editor, medidas, { confirmar: true, rev: r2.rev })).rejects.toMatchObject(JA_CONFIRMADO);
        await expect(salvar(p.editor, [LINHA_OK], { rev: r2.rev })).rejects.toMatchObject(JA_CONFIRMADO);
        expect(await gravada(), "as medidas confirmadas nao mudam").toMatchObject({ status: "confirmado", rev: r2.rev, linhas: r2.linhas });

        // reabre OUTRA pessoa (com nome proprio): carimba ela, nao quem confirmou, e guarda as medidas
        const outro = await palcoCqPcp(c);
        await c.query("UPDATE public.users SET nome = 'Maria Reabriu' WHERE id = $1", [outro.editor]);
        const r3 = await reabrir(outro.editor, r2.rev);
        expect(r3).toMatchObject({ status: "pendente", rev: r2.rev + 1, confirmado_em: null, confirmado_por_nome: null, reaberto_por_nome: "Maria Reabriu" });
        expect(r3.linhas).toEqual(r2.linhas);
        expect(await gravada()).toMatchObject({
          status: "pendente",
          rev: r2.rev + 1,
          linhas: r2.linhas,
          confirmado_em: null,
          confirmado_por: null,
          confirmado_por_nome: null,
          reaberto_por: outro.editor,
          reaberto_por_nome: "Maria Reabriu",
        });
        expect((await gravada())!.reaberto_em).not.toBeNull();
        // aberto de novo: grava e confirma outra vez; reabrir de novo sobre o pendente recusa
        await expect(reabrir(p.editor, r3.rev)).rejects.toMatchObject(NAO_CONFIRMADO);
        const r4 = await salvar(p.editor, medidas, { confirmar: true, rev: r3.rev });
        expect(r4).toMatchObject({ status: "confirmado", rev: r3.rev + 1, confirmado_por_nome: "cq editor" });
      }),
    T_MAX,
  );

  it(
    "um_por_modelo: 2o INSERT do mesmo modelo (como dono da tabela) -> 'cq_pcp_duplicado'; outro modelo pode; sem UNIQUE (o embed do PostgREST segue lista)",
    () =>
      cena(async ({ c, p, salvar, gravada }) => {
        await salvar(p.editor, [LINHA_OK]);
        const antes = await gravada();
        const dup = await tenta(c, "INSERT INTO public.producao_cq_pcp (tenant_id, modelo_id) VALUES ($1, $2)", [T, p.modeloId]);
        expect(dup.erro).toEqual({ code: "P0001", message: "cq_pcp_duplicado" });
        expect(await gravada()).toEqual(antes);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).n)).toBe(1);

        const outro = await palcoCqPcp(c);
        const ok = await tenta(c, "INSERT INTO public.producao_cq_pcp (tenant_id, modelo_id) VALUES ($1, $2)", [T, outro.modeloId]);
        expect(ok.erro).toBeNull();

        // 1:1 por gatilho, nunca por constraint: nenhuma UNIQUE e nenhum indice unico alem da chave primaria
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_constraint WHERE conrelid = 'public.producao_cq_pcp'::regclass AND contype = 'u'")).n)).toBe(0);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_index WHERE indrelid = 'public.producao_cq_pcp'::regclass AND indisunique AND NOT indisprimary")).n)).toBe(0);
      }),
    T_MAX,
  );

  it(
    "um_por_modelo_update: UPDATE de modelo_id (como dono da tabela) para um modelo que JA tem linha -> 'cq_pcp_duplicado' e as 2 linhas ficam; para o MESMO valor ou para um modelo livre da mesma loja passa; o gatilho cobre INSERT e UPDATE OF modelo_id",
    () =>
      cena(async ({ c, p, salvar, gravada }) => {
        await salvar(p.editor, [LINHA_OK]);
        const outro = await palcoCqPcp(c);
        await salvar(p.editor, [LINHA_OK], { modeloId: outro.modeloId });
        const antesA = await gravada();
        const antesB = await gravada(outro.modeloId);
        expect(antesA).not.toBeNull();
        expect(antesB).not.toBeNull();
        const conta = async (modeloId: string) => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [modeloId])).n);

        // mover a linha do 2o modelo para o 1o (que ja tem a sua): recusa, e as 2 linhas ficam exatamente como estavam
        const dup = await tenta(c, "UPDATE public.producao_cq_pcp SET modelo_id = $1 WHERE modelo_id = $2", [p.modeloId, outro.modeloId]);
        expect(dup.erro).toEqual({ code: "P0001", message: "cq_pcp_duplicado" });
        expect(await gravada()).toEqual(antesA);
        expect(await gravada(outro.modeloId)).toEqual(antesB);
        expect(await conta(p.modeloId), "o 1o modelo segue com 1 linha").toBe(1);
        expect(await conta(outro.modeloId), "o 2o modelo segue com 1 linha").toBe(1);

        // o MESMO valor passa (a propria linha nao conta como duplicada)
        const igual = await tenta(c, "UPDATE public.producao_cq_pcp SET modelo_id = modelo_id WHERE modelo_id = $1", [p.modeloId]);
        expect(igual.erro).toBeNull();
        expect(igual.rowCount).toBe(1);
        expect(await conta(p.modeloId)).toBe(1);

        // um modelo LIVRE da mesma loja passa: a linha muda de modelo, nada fica para tras
        const livre = await modeloDe(c, T);
        const mover = await tenta(c, "UPDATE public.producao_cq_pcp SET modelo_id = $2 WHERE modelo_id = $1", [outro.modeloId, livre]);
        expect(mover.erro).toBeNull();
        expect(mover.rowCount).toBe(1);
        expect(await conta(livre)).toBe(1);
        expect(await conta(outro.modeloId), "o modelo de onde a linha saiu ficou sem linha").toBe(0);

        // a definicao do gatilho (a regra da casa: 1:1 por GATILHO, no INSERT e no UPDATE da coluna da FK, nunca UNIQUE) e um indice PLANO em modelo_id
        const def = (await um<{ d: string }>(c, "SELECT pg_get_triggerdef(oid) AS d FROM pg_trigger WHERE tgrelid = 'public.producao_cq_pcp'::regclass AND tgname = 'trg_producao_cq_pcp_unico' AND NOT tgisinternal")).d;
        expect(def).toMatch(/BEFORE INSERT OR UPDATE OF modelo_id ON public\.producao_cq_pcp FOR EACH ROW/);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'producao_cq_pcp' AND indexdef ~ '^CREATE INDEX .* \\(modelo_id\\)$'")).n)).toBe(1);
      }),
    T_MAX,
  );

  it(
    "interruptor_so_oculta: com cq_pcp_pp/pa/pi (e acessorios) = false o Editar ainda salva, confirma e reabre (decisao da spec: o interruptor so oculta da lista)",
    () =>
      cena(async ({ c, p, salvar, reabrir }) => {
        await configLoja(c, "cq_pcp_pp = false, cq_pcp_pa = false, cq_pcp_pi = false, cq_pcp_acessorios = false");
        expect(await um(c, "SELECT cq_pcp_pp AS pp, cq_pcp_pa AS pa, cq_pcp_pi AS pi, cq_pcp_acessorios AS ac FROM public.tenant_config WHERE tenant_id = $1", [T])).toEqual({ pp: false, pa: false, pi: false, ac: false });
        const palcos = [p, await palcoCqPcp(c, { origem: "revenda" }), await palcoCqPcp(c, { origem: "importado" })];
        for (const x of palcos) {
          const origem = (await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [x.modeloId])).o;
          const r1 = await salvar(p.editor, [LINHA_OK], { modeloId: x.modeloId });
          const r2 = await salvar(p.editor, [LINHA_OK], { confirmar: true, rev: r1.rev, modeloId: x.modeloId });
          expect(r2.status, origem).toBe("confirmado");
          expect((await reabrir(p.editor, r2.rev, x.modeloId)).status, origem).toBe("pendente");
        }
      }),
    T_MAX,
  );

  it.each([false, true])(
    "wipe (_full=%s): _wipe_tenant_core limpa producao_cq_pcp da loja e deixa a de outra loja",
    (full) =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const p = await palcoCqPcp(c);
        const outra = await outraLojaDe(c, p);
        const modeloOutra = await modeloDe(c, outra);
        await c.query("INSERT INTO public.producao_cq_pcp (tenant_id, modelo_id) VALUES ($1, $2)", [outra, modeloOutra]);
        await comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, true, NULL)", [p.modeloId, JSON.stringify([LINHA_OK])]));
        const conta = async (tenant: string) => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE tenant_id = $1", [tenant])).n);
        expect(await conta(T)).toBe(1);
        expect(await conta(outra)).toBe(1);

        await semUsuario(c);
        await c.query("SELECT public._wipe_tenant_core($1, $2)", [T, full]);
        expect(await conta(T), "a loja apagada ficou sem CQ do PCP").toBe(0);
        expect(await conta(outra), "a outra loja segue igual").toBe(1);
      }),
    180_000,
  );

  it(
    "dono_do_modulo: o texto de salvar_cq_pcp e de reabrir_cq_pcp chama _exige_modulos('producao') uma vez, ANTES da permissao de pagina, e nenhum outro modulo",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        for (const nome of ["salvar_cq_pcp", "reabrir_cq_pcp"]) {
          const fns = (await c.query("SELECT prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1", [nome])).rows;
          expect(fns, `${nome}: uma so assinatura`).toHaveLength(1);
          const src = String(fns[0].prosrc);
          const portoes = [...src.matchAll(/_exige_modulos\(([^)]*)\)/g)].map((m) => m[1].trim());
          expect(portoes, nome).toEqual(["'producao'"]);
          expect(src, `${nome}: so o portao padrao de modulo`).not.toMatch(/tenant_module_enabled|_tenant_modulo_ligado/);
          expect(src.indexOf("_exige_modulos"), `${nome}: modulo antes da pagina`).toBeLessThan(src.indexOf("user_can_view"));
        }
      }),
    T_MAX,
  );

  it(
    "fk_de_loja: trocar modelo_id para um modelo de OUTRA loja (e INSERT com ele), como dono, -> 'loja_diferente: modelo_id' (fn_seg_loja_fk); a linha fica",
    () =>
      cena(async ({ c, p, salvar, gravada }) => {
        await salvar(p.editor, [LINHA_OK]);
        const antes = await gravada();
        const outra = await outraLojaDe(c, p);
        const modeloOutra = await modeloDe(c, outra);
        const upd = await tenta(c, "UPDATE public.producao_cq_pcp SET modelo_id = $2 WHERE modelo_id = $1", [p.modeloId, modeloOutra]);
        expect(upd.erro).toEqual({ code: "P0001", message: "loja_diferente: modelo_id" });
        const ins = await tenta(c, "INSERT INTO public.producao_cq_pcp (tenant_id, modelo_id) VALUES ($1, $2)", [T, modeloOutra]);
        expect(ins.erro).toEqual({ code: "P0001", message: "loja_diferente: modelo_id" });
        expect(await gravada()).toEqual(antes);
        expect(await gravada(modeloOutra), "nada nasceu para o modelo de fora").toBeNull();
        // e um modelo da MESMA loja passa (o gatilho so barra a loja errada)
        const mesmoTenant = await modeloDe(c, T);
        const ok = await tenta(c, "UPDATE public.producao_cq_pcp SET modelo_id = $2 WHERE modelo_id = $1", [p.modeloId, mesmoTenant]);
        expect(ok.erro).toBeNull();
        expect(ok.rowCount).toBe(1);
      }),
    T_MAX,
  );

  it(
    "area_e_mascara_de_e_para: quem NAO ve custo le os cm de dados.linhas.de E dados.linhas.para (2 rascunhos seguidos; nenhum valor oculto)",
    () =>
      cena(async ({ c, p, salvar }) => {
        const r1 = await salvar(p.editor, [LINHA_OK, GOLA(10.5)]);
        const r2 = await salvar(p.editor, [{ ...LINHA_OK, medidas: [{ tam: "38", cm: 93.25 }] }, GOLA(11)], { rev: r1.rev });
        expect(r2.rev).toBe(r1.rev + 1);

        // so a permissao `auditoria` (concedida como o super admin, a unica forma de a chave entrar): nao e admin e nao ve custo
        const VER = UID(7302);
        await criaUsuario(c, VER, T, "Vera Leitora");
        await comoUsuarioDb(c, SUPER);
        await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)", [VER, T]);
        await semUsuario(c);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.user_roles WHERE user_id = $1", [VER])).n), "sem papel de admin").toBe(0);
        await comoLogin(c, VER);
        let salvou: any[];
        let mascarado: unknown;
        try {
          const r = await c.query("SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j", [JSON.stringify({ modelo_id: p.modeloId })]);
          mascarado = r.rows[0].j.mascarado;
          salvou = (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas).filter((l: any) => l.descricao === "Salvou CQ do PCP");
        } finally {
          await semUsuario(c);
        }
        expect(mascarado, "quem nao ve custo recebe a Auditoria MASCARADA (e ainda assim le os cm)").toBe(true);
        expect(salvou, "as 2 acoes chegam a quem so ve a Auditoria").toHaveLength(2);
        const primeiro = salvou.find((l) => l.dados.linhas.de === null);
        const segundo = salvou.find((l) => l.dados.linhas.de !== null);
        expect(primeiro, "1o rascunho: de = null").toBeDefined();
        expect(segundo, "2o rascunho: de = as medidas do 1o").toBeDefined();
        expect(primeiro.dados.linhas.para).toEqual(r1.linhas);
        // as DUAS pontas, inteiras e com o numero (cm nao e custo)
        expect(segundo.dados.linhas.de).toEqual(r1.linhas);
        expect(segundo.dados.linhas.para).toEqual(r2.linhas);
        expect(segundo.dados.linhas.de[0].medidas[0].cm).toBe(92.5);
        expect(segundo.dados.linhas.de[1].medidas[0].cm).toBe(10.5);
        expect(segundo.dados.linhas.para[0].medidas[0].cm).toBe(93.25);
        expect(segundo.dados.linhas.para[1].medidas[0].cm).toBe(11);
        for (const l of salvou) expect(JSON.stringify(l.dados), "nenhum valor oculto").not.toContain("oculto");
      }),
    T_MAX,
  );
});
