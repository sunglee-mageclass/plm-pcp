/**
 * Segurança do Deploy E, parte (b) — ferramentas pequenas e genéricas dos testes de integração `seg-b-*.test.ts`
 * (as tarefas seguintes acrescentam o resto do palco aqui). SÓ na cópia local: a conexão é a do `withTx` (db.ts),
 * que roda tudo em BEGIN…ROLLBACK e recusa banco que não seja a cópia (fail-closed, Ruling 58).
 */
import type { Client } from "pg";
import { hasDb, ehBancoLocal } from "./db";
import { aplicarArquivo } from "./mig-txn";

export { withTx, um } from "./db";

/** Gate dos testes seg-b: só com a cópia local liberada. */
export const RODA_SEGB = hasDb && ehBancoLocal();

/**
 * Roda `fn` como o papel `authenticated` do PostgREST, com o JWT de `userId` (RLS vale, `auth.uid()` = userId).
 * Dentro de um SAVEPOINT: se `fn` lançar (ex.: 42501), a txn do teste continua usável e papel e claims voltam ao que eram.
 * (O `comoUsuario` de db.ts só põe o JWT e segue como `postgres`, onde a RLS não vale; este é o da parte (b): nome do plano, importe só um dos dois sem alias.)
 */
export async function comoUsuario<R>(c: Client, userId: string, fn: () => Promise<R>): Promise<R> {
  const antes = (await c.query("SELECT coalesce(current_setting('request.jwt.claims', true), '') AS v")).rows[0].v as string;
  await c.query("SAVEPOINT segb_como");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await fn();
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [antes]);
    await c.query("RELEASE SAVEPOINT segb_como");
    return r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT segb_como"); // desfaz papel e claims (SET LOCAL) e limpa a txn abortada
    await c.query("RELEASE SAVEPOINT segb_como");
    throw e;
  }
}

export type UsuarioComum = { id: string; tenant_id: string; loja: string };

/**
 * Um usuário COMUM (sem `tenant_admin`/`super_admin` em `user_roles`, que é o que `is_super_admin()`/`is_tenant_admin()` leem)
 * de cada uma de duas lojas ATIVAS diferentes. Ordem fixa (nome da loja, id do usuário) para o teste ser repetível.
 * Lança se a cópia não tiver duas lojas com usuário comum (nunca decide "sem usuário" por lista vazia).
 */
export async function usuariosComunsDeDuasLojas(c: Client): Promise<[UsuarioComum, UsuarioComum]> {
  const r = await c.query(
    `SELECT DISTINCT ON (u.tenant_id) u.id, u.tenant_id, t.nome AS loja
       FROM public.users u
       JOIN public.tenants t ON t.id = u.tenant_id AND coalesce(t.ativo, true)
      WHERE u.role = 'user' AND coalesce(u.ativo, true)
        AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role IN ('tenant_admin', 'super_admin'))
      ORDER BY u.tenant_id, u.id`,
  );
  const lojas = [...r.rows].sort((a, b) => String(a.loja).localeCompare(String(b.loja)) || String(a.id).localeCompare(String(b.id)));
  if (lojas.length < 2) {
    throw new Error(`seg-b: preciso de usuario comum de 2 lojas ativas diferentes na copia local (achei ${lojas.length})`);
  }
  return [lojas[0] as UsuarioComum, lojas[1] as UsuarioComum];
}

/**
 * `realtime.messages` é PARTICIONADA POR DIA (partição `messages_AAAA_MM_DD`, criada pelo servidor de Realtime): com o Realtime da cópia parado, o INSERT de hoje
 * falha com "no partition". Confere em `pg_inherits` + `pg_get_expr(relpartbound)` que existe partição (ou a DEFAULT) para `now()`; se não, FALHA com a instrução. NUNCA cria a partição.
 */
export async function exigeParticaoRealtimeHoje(c: Client): Promise<void> {
  const r = await c.query(
    `SELECT count(*)::int AS n
       FROM pg_inherits i
       JOIN pg_class f ON f.oid = i.inhrelid
      CROSS JOIN LATERAL (SELECT pg_get_expr(f.relpartbound, f.oid) AS e) x
      WHERE i.inhparent = 'realtime.messages'::regclass
        AND ( x.e = 'DEFAULT'
              OR ( substring(x.e FROM $$FROM \\('([^']+)'\\)$$)::timestamp <= now()::timestamp
                   AND now()::timestamp < substring(x.e FROM $$TO \\('([^']+)'\\)$$)::timestamp ) )`,
  );
  if (r.rows[0].n < 1) {
    throw new Error("PARE: Realtime local parado, sem partição de realtime.messages para hoje; suba o Realtime da cópia (banco-local) e repita");
  }
}

/**
 * Tarefa 3 (20261231999802): as 3 funções que leem cadastro por id passam a filtrar a loja. `antes` = o texto que 7 lugares do projeto fixam por md5
 * (guardas de migrations antigas, 3 testes e o Passo 0 do Regerar REF); `depois` = o texto da 999802 (lido pelo gerador numa transação revertida).
 * Regra para quem fixa o md5 de uma dessas funções: o pino que só LÊ o estado vivo aceita `antes` OU `depois`; quem APLICA migration ou `_down`
 * antiga que confere o texto de `antes` chama `desfazSegB802SePreciso(c)` primeiro (a txn do teste é revertida).
 */
export const SEGB802_MD5 = {
  markup: { sig: "public.fn_modelo_markup_congela()", antes: "0bff70c5a8911ebf0cc9dc3ce829d3ad", depois: "c76e5c546b805e0c7cca08da184874cf" },
  refAuto: { sig: "public.fn_modelo_ref_auto()", antes: "6d68b20b0e5086a9a9dc0c87a8b42c69", depois: "665defd8df5243442ea1ec8e37dec0c7" },
  sigla: { sig: "public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)", antes: "8b6ec6bb734dffef19bdc7dd5b5622be", depois: "60ef45d20768e4bad1e06a91244bbe1e" },
} as const;
export const SEGB802_DOWN = "supabase/rollback/20261231999802_seg_b_loja_leituras_down.sql";

/** md5(pg_get_functiondef) vivo de uma das 3 funções (nulo se não existe). */
export async function md5Segb802(c: Client, sig: string): Promise<string | null> {
  return (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0].m as string | null;
}

/** A 999802 está viva? (qualquer uma das 3 funções no texto DEPOIS.) */
export async function segB802Viva(c: Client): Promise<boolean> {
  for (const f of Object.values(SEGB802_MD5)) {
    if ((await md5Segb802(c, f.sig)) === f.depois) return true;
  }
  return false;
}

/**
 * Desfaz a 999802 DENTRO da transação do teste (aplica o `_down` dela; o `_down` aceita cada função no ANTES ou no DEPOIS). Sem efeito se a 802 não está viva.
 * Chamar ANTES de reaplicar ou voltar migration antiga que confere o texto de ANTES de `fn_modelo_ref_auto`, `fn_modelo_markup_congela` ou `_ref_montar_sigla`.
 */
export async function desfazSegB802SePreciso(c: Client): Promise<void> {
  if (!(await segB802Viva(c))) return;
  if (!ehBancoLocal()) throw new Error("seg-b: desfazSegB802SePreciso so na copia local");
  await aplicarArquivo(c, SEGB802_DOWN);
}

/**
 * Dado LEGADO de outra loja (Tarefa 2, 999801): linha antiga com cadastro de OUTRA loja, que a trava de loja agora impede de nascer.
 * Para o teste que PROVA o que o sistema faz com esse dado antigo (backfill, vazamento, exportação), desliga SÓ os 2 gatilhos de loja
 * (`trg_aab_loja_fk_ins` e `trg_aab_loja_fk_upd`) da tabela, DENTRO da transação do teste (o ROLLBACK os devolve). Sem efeito se a 999801 não está viva.
 * Chamar ANTES de montar a linha cruzada, sem mudar a asserção. `esvaziaAdiados`: o teste usa constraint DEFERRABLE e o ALTER TABLE
 * recusa com evento de gatilho pendente ("pending trigger events"); então esvazia os adiados antes e volta ao modo adiado depois.
 */
export async function legadoSemTravaDeLoja(c: Client, tabela: string, opts: { esvaziaAdiados?: boolean } = {}): Promise<void> {
  if (!/^[a-z_][a-z0-9_]*$/.test(tabela)) throw new Error(`legadoSemTravaDeLoja: nome de tabela invalido: ${tabela}`);
  if (!ehBancoLocal()) throw new Error("seg-b: legadoSemTravaDeLoja so na copia local");
  if (opts.esvaziaAdiados) await c.query("SET CONSTRAINTS ALL IMMEDIATE");
  await c.query(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.${tabela}'::regclass AND tgname = 'trg_aab_loja_fk_ins' AND NOT tgisinternal) THEN
      EXECUTE 'ALTER TABLE public.${tabela} DISABLE TRIGGER trg_aab_loja_fk_ins';
      EXECUTE 'ALTER TABLE public.${tabela} DISABLE TRIGGER trg_aab_loja_fk_upd';
    END IF; END $$`);
  if (opts.esvaziaAdiados) await c.query("SET CONSTRAINTS ALL DEFERRED");
}
