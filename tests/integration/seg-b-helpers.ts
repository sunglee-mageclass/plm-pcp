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
 * (O `comoUsuario` de db.ts, de outra assinatura, só põe o JWT e segue como `postgres`, onde a RLS não vale; este é o `comoUsuarioRls` da parte (b), com nome próprio para ninguém importar um no lugar do outro.)
 */
export async function comoUsuarioRls<R>(c: Client, userId: string, fn: () => Promise<R>): Promise<R> {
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
  // PRESSUPOSTO: "voltar ao modo adiado" so e igual ao estado de antes porque, hoje, TODA restricao adiavel do banco e INITIALLY DEFERRED (18 na copia de 27/dez, 0 DEFERRABLE INITIALLY IMMEDIATE em qualquer schema).
  // Se um dia nascer uma DEFERRABLE INITIALLY IMMEDIATE, este comando a deixa ADIADA no resto do teste (o ROLLBACK do fim a esconde): trocar por SET CONSTRAINTS ALL IMMEDIATE (mais rigido) ou por um SET CONSTRAINTS nominal.
  if (opts.esvaziaAdiados) await c.query("SET CONSTRAINTS ALL DEFERRED");
}

/**
 * Tarefa 8 (20261231999890, a CHAVE): `authenticated` perde o UPDATE de `produtos_acabados.modelo_id` e `produtos_importados.modelo_id`; ligar produto a card só pela RPC
 * `criar_produto_no_card`. Códigos e helpers do SQL com o prefixo `segb890_`.
 */
export const SEGB890_MIG = "supabase/migrations/20261231999890_seg_b_vinculo_so_rpc.sql";
export const SEGB890_DOWN = "supabase/rollback/20261231999890_seg_b_vinculo_so_rpc_down.sql";
const TABELAS_VINCULO = ["produtos_acabados", "produtos_importados"] as const;

/**
 * A chave está viva NESTA txn? = `criar_produto_no_card` existe E `authenticated` NÃO tem UPDATE de `modelo_id` em nenhuma das 2 tabelas (lê o privilégio, não o número da migration).
 * O pino de privilégio de coluna (seg-s3d, e2-grade-anti-drift, lacrado-pedido) tira o esperado daqui; NUNCA chame `comVinculoDireto` antes de ler o estado real.
 */
export async function segbChaveViva(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT to_regprocedure('public.criar_produto_no_card(text,uuid,jsonb)') IS NOT NULL
        AND NOT has_column_privilege('authenticated', 'public.produtos_acabados', 'modelo_id', 'UPDATE')
        AND NOT has_column_privilege('authenticated', 'public.produtos_importados', 'modelo_id', 'UPDATE') AS v`,
  );
  return r.rows[0].v === true;
}

/**
 * SÓ PARA CASOS DE GATILHO: devolve a `authenticated` o UPDATE de `modelo_id` das 2 tabelas, DENTRO da transação do teste (o ROLLBACK desfaz; só na cópia local).
 * Esse caminho NÃO EXISTE MAIS em produção depois da chave 999890 (o vínculo só nasce na RPC `criar_produto_no_card`); aqui ele serve para provar que os gatilhos
 * (vínculo com OC, loja, integração, lacrado, grade) seguem como 2ª barreira se a chave for desfeita (volta) ou antes dela entrar (ida). Chame como DONO do banco (antes de `SET ROLE`).
 * Pino de PRIVILÉGIO de coluna nunca usa este helper: ele passaria a conferir o GRANT do próprio teste, não o estado real.
 */
export async function comVinculoDireto(c: Client): Promise<void> {
  if (!ehBancoLocal()) throw new Error("seg-b: comVinculoDireto so na copia local");
  for (const t of TABELAS_VINCULO) await c.query(`GRANT UPDATE (modelo_id) ON public.${t} TO authenticated`);
}

/** Desfaz a chave NESTA txn (`_down` da 999890) se ela estiver viva; no-op sem ela. LIFO: ela é a ÚLTIMA da ida, então sai ANTES de qualquer `_down` da parte (b) (o da 999804 recusa com ela viva). */
export async function desfazSegB890SePreciso(c: Client): Promise<void> {
  if (!(await segbChaveViva(c))) return;
  if (!ehBancoLocal()) throw new Error("seg-b: desfazSegB890SePreciso so na copia local");
  await aplicarArquivo(c, SEGB890_DOWN);
}

/**
 * Reaplica a chave NESTA txn (idempotente). Para teste que reaplica migration antiga que devolve a coluna (ex.: `20261101200000`, `GRANT UPDATE (mix_id, modelo_id)`):
 * leia `segbChaveViva` ANTES, e se estava viva chame isto logo depois.
 */
export async function reaplicaSegB890(c: Client): Promise<void> {
  if (!ehBancoLocal()) throw new Error("seg-b: reaplicaSegB890 so na copia local");
  await aplicarArquivo(c, SEGB890_MIG);
}
