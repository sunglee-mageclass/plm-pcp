/**
 * MURAL em Estilo & Engenharia (Parte 2, Tarefa 11, BANCO) — material de apoio dos testes da migration 20261231950000_mural_adesivos_referencias
 * (adesivos, fotos de referencia e aparencia): `mural-adesivos`, `mural-referencias`, `mural-aparencia` e as 2 corridas.
 * Tudo em `withTx` (BEGIN…ROLLBACK) SO na copia local; a migration entra DENTRO da txn pelo harness (`aplicaMural`: mig-txn, sem BEGIN/COMMIT, nunca `\i`).
 * Contagens sempre pelos ids da CENA (nunca `count(*)` da tabela inteira): a copia pode ter dados reais da previa.
 */
import type { Client } from "pg";
import { withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicaMural, voltaMuralSePreciso, semeiaMural, chama, type CenaMural, type Res } from "./mural-helpers";

export const T = TENANT_TESTE;

export const SIG = {
  adesivo: "public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)",
  excluir: "public.mural_excluir_adesivo(uuid)",
  referencias: "public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)",
  aparencia: "public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)",
  limpar: "public.mural_limpar_aparencia(uuid,uuid,text,integer)",
} as const;
export const CORES = {
  adesivo: "public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)",
  excluir: "public._mural_excluir_adesivo_core(uuid,uuid)",
  referencias: "public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)",
  aparencia: "public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)",
  limpar: "public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)",
} as const;
export const GATILHOS = {
  arranjo: "public._mural_referencias_arranjo_unico()",
  aparencia: "public._mural_aparencia_unica()",
} as const;
export const TABELAS = ["mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia"] as const;
export const FONTES = ["outfit", "figtree", "playfair", "cormorant", "dm_serif", "bodoni", "bebas", "caveat"] as const;
export const TAMANHOS = ["P", "M", "G", "GG"] as const;

/**
 * Cada caso: txn nova, as migrations do Mural vivas ATE a 950000 NESTA txn e a cena semeada.
 * LIFO: a 990000 (tamanho do adesivo), se ja esta viva (na copia ou com MURAL_TXN=1), sai ANTES: o _core dela usa `mural_adesivos` e o `_down_drop` da 950000 RECUSA com ela viva (a suite da 990000 prova isso:
 * mural-adesivo-tamanho.test.ts). A 960000/970000/980000 nao tocam nas tabelas da 950000 e ficam como estao. No-op se a 990000 nao esta viva.
 */
export async function cena950(fn: (c: Client, k: CenaMural) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "950000");
    await voltaMuralSePreciso(c, "990000");
    const k = await semeiaMural(c);
    await fn(c, k);
  });
}

export const msgDe = (r: Res): string => (r.ok ? "" : r.msg);
export const codeDe = (r: Res): string => (r.ok ? "" : r.code);

/** Chama como `user` a MESMA coisa que `chama`, mas devolvendo so o jsonb `j` da 1a linha (lanca se falhou). */
export function jDe<T = any>(r: Res): T {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows[0].j as T;
}

/**
 * Escreve DIRETO (sem passar pelas RPCs) como SUPERUSUARIO da txn, mas com o JWT de `user` (o gatilho de auditoria acha o autor). Erro devolve `{ ok:false, code, msg }` e volta ao savepoint.
 * Serve a: provar CHECK/gatilho de unicidade, apagar subcolecao/colecao como o OTB, inserir linha direta para ver o registro do gatilho.
 */
export async function direto(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT mural_direto");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT mural_direto");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT mural_direto");
    await c.query("RELEASE SAVEPOINT mural_direto");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}

/** Liga/desliga um modulo da Loja Teste NESTA txn (sem JWT: com JWT so o super admin muda `modules`). */
export const modulo = (c: Client, chave: string, ligado: boolean) =>
  semJwt(c, () => c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, $3::boolean) WHERE tenant_id = $1`, [T, chave, ligado]));

// ───────────────────────────────────────────── as 5 RPCs ─────────────────────────────────────────────
export type AdesivoArgs = { id?: string | null; colecao?: string | null; sub?: string | null; x?: number | string | null; y?: number | string | null; texto?: string | null; cor?: string | null; rev?: number | null };
export const adesivo = (c: Client, user: string | null, k: CenaMural, o: AdesivoArgs = {}, manter = true): Promise<Res> =>
  chama(
    c,
    user,
    `SELECT public.mural_salvar_adesivo($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::numeric,$6::text,$7::text,$8::integer) AS j`,
    [
      o.id ?? null,
      o.colecao === undefined ? k.colecao : o.colecao,
      o.sub === undefined ? k.subA : o.sub,
      o.x === undefined ? 10.5 : o.x,
      o.y === undefined ? 20 : o.y,
      o.texto === undefined ? "Lembrar do botao" : o.texto,
      o.cor === undefined ? "amarelo" : o.cor,
      o.rev === undefined ? null : o.rev,
    ],
    manter,
  );
/** Cria o adesivo como `user` e devolve `{ id, rev }` (lanca se falhar). */
export async function criaAdesivo(c: Client, user: string, k: CenaMural, o: AdesivoArgs = {}): Promise<{ id: string; rev: number }> {
  return jDe(await adesivo(c, user, k, { ...o, id: null }));
}
export const excluiAdesivo = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_excluir_adesivo($1::uuid) AS j`, [id]);

export type RefArgs = { colecao?: string | null; sub?: string | null; ordem?: string[] | null; escondidas?: string[] | null; adicionar?: string[] | null; remover?: string[] | null; rev?: number | null };
export const salvaRef = (c: Client, user: string | null, k: CenaMural, o: RefArgs = {}, manter = true): Promise<Res> =>
  chama(
    c,
    user,
    `SELECT public.mural_salvar_referencias($1::uuid,$2::uuid,$3::text[],$4::text[],$5::text[],$6::uuid[],$7::integer) AS j`,
    [o.colecao === undefined ? k.colecao : o.colecao, o.sub === undefined ? k.subA : o.sub, o.ordem === undefined ? [] : o.ordem, o.escondidas === undefined ? [] : o.escondidas, o.adicionar === undefined ? [] : o.adicionar, o.remover === undefined ? [] : o.remover, o.rev === undefined ? 0 : o.rev],
    manter,
  );

export type AparArgs = { colecao?: string | null; sub?: string | null; alvo?: string | null; fundo?: string | null; titulo?: string | null; fonte?: string | null; tamanho?: string | null; rev?: number | null };
export const salvaApar = (c: Client, user: string | null, k: CenaMural, o: AparArgs = {}, manter = true): Promise<Res> =>
  chama(
    c,
    user,
    `SELECT public.mural_salvar_aparencia($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::text,$7::text,$8::integer) AS j`,
    [
      o.colecao === undefined ? k.colecao : o.colecao,
      o.sub === undefined ? k.subA : o.sub,
      o.alvo === undefined ? "painel" : o.alvo,
      o.fundo === undefined ? "#112233" : o.fundo,
      o.titulo === undefined ? "#ffeedd" : o.titulo,
      o.fonte === undefined ? null : o.fonte,
      o.tamanho === undefined ? null : o.tamanho,
      o.rev === undefined ? 0 : o.rev,
    ],
    manter,
  );
export const limpaApar = (c: Client, user: string | null, k: CenaMural, o: { colecao?: string; sub?: string | null; alvo?: string | null; rev?: number | null } = {}, manter = true): Promise<Res> =>
  chama(
    c,
    user,
    `SELECT public.mural_limpar_aparencia($1::uuid,$2::uuid,$3::text,$4::integer) AS j`,
    [o.colecao ?? k.colecao, o.sub === undefined ? k.subA : o.sub, o.alvo === undefined ? "painel" : o.alvo, o.rev === undefined ? 0 : o.rev],
    manter,
  );

// ───────────────────────────────────────────── leituras (como o dono da txn; sempre pelos ids da cena) ─────────────────────────────────────────────
export const linhas = async (c: Client, sql: string, p: unknown[] = []): Promise<any[]> => (await c.query(sql, p)).rows;
export const nDe = async (c: Client, tabela: (typeof TABELAS)[number], colecoes: string[]): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabela} WHERE colecao_id = ANY($1::uuid[])`, [colecoes])).n;
export const arranjoDe = async (c: Client, colecao: string, sub: string | null): Promise<any | undefined> =>
  (await c.query(`SELECT * FROM public.mural_referencias_arranjo WHERE colecao_id = $1 AND subcolecao_id IS NOT DISTINCT FROM $2`, [colecao, sub])).rows[0];
export const aparenciaDe = async (c: Client, colecao: string, sub: string | null, alvo: string): Promise<any | undefined> =>
  (await c.query(`SELECT * FROM public.mural_aparencia WHERE colecao_id = $1 AND subcolecao_id IS NOT DISTINCT FROM $2 AND alvo = $3`, [colecao, sub, alvo])).rows[0];
/** Os registros da Auditoria de uma tabela para os ids dados, em ordem de gravacao. */
export const auditoriaDe = (c: Client, tabela: string, registros: string[]): Promise<any[]> =>
  linhas(c, `SELECT acao, verbo, entidade, tabela, registro_id, user_id, descricao, dados FROM public.audit_log WHERE tabela = $1 AND registro_id = ANY($2::uuid[]) ORDER BY created_at, id`, [tabela, registros]);
/** Os registros de TODAS as 4 tabelas do Mural para os ids dados (o gatilho e as acoes nomeadas). */
export const auditoriaDeTodas = (c: Client, registros: string[]): Promise<any[]> =>
  linhas(c, `SELECT acao, verbo, entidade, tabela, registro_id, user_id, descricao, dados FROM public.audit_log WHERE tabela = ANY($1::text[]) AND registro_id = ANY($2::uuid[]) ORDER BY created_at, id`, [[...TABELAS], registros]);

/** Os privilegios de uma funcao: prosecdef, search_path, anon, authenticated, service_role e PUBLIC. */
export async function privilegios(c: Client, sig: string): Promise<Record<string, unknown>> {
  return um(
    c,
    `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
            has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv, EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
       FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
    [sig],
  );
}
