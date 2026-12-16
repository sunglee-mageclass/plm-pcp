/**
 * NCM so com 8 numeros (T1) - as 4 migrations da entrega aplicadas DENTRO da transacao do teste (mig-txn: sem BEGIN/COMMIT, nunca \i),
 * SO na copia local. Usado pelo gancho `NCM_TXN=1` de `db.ts` (ensaio do estado "depois" na suite inteira sem tocar a copia) e por quem
 * quiser o estado "depois" num teste. Ordem da ida: 100000 (gatilho) -> 110000 (limpeza com backup) -> 120000 (exemplo da API) -> 130000
 * (Replicar do Plan. Tecido copia so NCM valido).
 * Os que ja estao vivos na copia sao pulados (100000: funcao do gatilho existe; 110000: tabela de backup existe; 120000: md5 de
 * `_integracao_exemplo` ja e o DEPOIS; 130000: md5 de `_replicar_cards_plan_tecido_core` ja e o DEPOIS). O 120000/130000 recusam (guarda
 * md5) se outra frente mudou a funcao - e o comportamento certo.
 *
 * LIFO com as frentes ANTIGAS: com a 130000 viva, os inversos/idas antigos que fixam o md5 de `_replicar_cards_plan_tecido_core`
 * (20261018100000 ida/_down, 20261014100000_down, 20261005100000_down, 20260930180000_down, guarda 'dep' da 20261019300000) RECUSAM -
 * um teste que os aplique chama antes `voltaNcmReplicarSePreciso(c)` (devolve o ANTES 2f2669cf). Idem a 120000 com `_integracao_exemplo`
 * (`voltaNcmExemploSePreciso`: inversos antigos que fixam o md5 cc50096b, p.ex. 20261220100000_down).
 *
 * ATENCAO (rodar com a copia QUIETA e `--no-file-parallelism`): a 110000 dentro de CADA txn de teste faz `FOR UPDATE` nas linhas legadas com
 * pontuacao (24 na copia de 11/dez: 16 modelos, 6 artigos, 2 aviamentos) - txns de testes em paralelo se esperam e dao 55P03/40P01 falsos.
 * SENTINELA da limpeza = "a tabela de backup existe": um `_down` da 110000 DEIXA a tabela (o backup fica), entao depois dele `aplicaNcm`
 * acharia a limpeza "viva". Reaplicar a 110000 e seguro (idempotente: sem candidatos = 0 mudancas); se voltar a limpeza numa txn e quiser
 * limpar de novo, chame `aplicarArquivo(c, NCM_MIG_LIMPEZA)` direto. O gancho roda no INICIO da txn (antes de qualquer `_down`), entao
 * isso so importa para quem chamar `aplicaNcm` no meio do teste.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { md5E1Sucessor, voltaE1SePreciso } from "./e1-helpers";
// Integracao pai por cor (20261231310000): redefine `_integracao_exemplo` POR CIMA da 120000 (parte do 31cfcae7 e acrescenta a linha pai). Pino antigo aceita o SUCESSOR; os inversos/idas
// do NCM so rodam sobre o 31cfcae7 - com a 310000 viva ela volta ANTES (LIFO), DENTRO da txn. Sem o arquivo da 310000 / sem ela viva: no-op.
import { PAICOR_MD5, voltaPaiCorSePreciso } from "./paicor-helpers";

export const NCM_MIG_GATILHO = "supabase/migrations/20261229100000_ncm_oito_digitos.sql";
export const NCM_MIG_LIMPEZA = "supabase/migrations/20261229110000_ncm_oito_digitos_limpeza.sql";
export const NCM_MIG_EXEMPLO = "supabase/migrations/20261229120000_ncm_exemplo_api.sql";
export const NCM_DOWN_GATILHO = "supabase/rollback/20261229100000_ncm_oito_digitos_down.sql";
export const NCM_DOWN_LIMPEZA = "supabase/rollback/20261229110000_ncm_oito_digitos_limpeza_down.sql";
export const NCM_DOWN_EXEMPLO = "supabase/rollback/20261229120000_ncm_exemplo_api_down.sql";
export const NCM_MIG_REPLICAR = "supabase/migrations/20261229130000_ncm_replicar_so_valido.sql";
export const NCM_DOWN_REPLICAR = "supabase/rollback/20261229130000_ncm_replicar_so_valido_down.sql";
/** md5(pg_get_functiondef) de `_integracao_exemplo` com 'ncm', '61091000' (o DEPOIS da 120000). */
export const NCM_EXEMPLO_DEPOIS = "31cfcae703023ea37125fec08a712280";
/** O "depois" da Integracao pai por cor (310000) para `_integracao_exemplo` (gerado em paicor-helpers; `null` = a migration ainda nao existe). */
export const NCM_EXEMPLO_SUCESSOR: string | null = PAICOR_MD5["310000"]?.["public._integracao_exemplo(text[],integer)"]?.depois ?? null;
/** Os md5 que contam como "a 120000 do NCM esta viva": o DEPOIS dela e o do sucessor (pai por cor). */
export const NCM_EXEMPLO_DEPOIS_OU_SUCESSOR: string[] = NCM_EXEMPLO_SUCESSOR ? [NCM_EXEMPLO_DEPOIS, NCM_EXEMPLO_SUCESSOR] : [NCM_EXEMPLO_DEPOIS];
/** md5(pg_get_functiondef) de `_replicar_cards_plan_tecido_core`: ANTES (o da 20261018100000) e DEPOIS da 130000. */
export const NCM_REPLICAR_ANTES = "2f2669cf7136c15038950ac1c1161637";
export const NCM_REPLICAR_DEPOIS = "243e4d913b2908d95159b509c88b6f84";

async function umBool(c: Client, sql: string): Promise<boolean> {
  return (await c.query(sql)).rows[0]?.ok === true;
}

export const ncmGatilhoVivo = (c: Client) => umBool(c, "SELECT to_regprocedure('public.fn_ncm_oito_digitos()') IS NOT NULL AS ok");
export const ncmLimpezaViva = (c: Client) => umBool(c, "SELECT to_regclass('public._bkp_ncm_digitos') IS NOT NULL AS ok");
export const ncmExemploVivo = (c: Client) =>
  umBool(
    c,
    `SELECT md5(pg_get_functiondef(to_regprocedure('public._integracao_exemplo(text[],integer)'))) = ANY (ARRAY[${NCM_EXEMPLO_DEPOIS_OU_SUCESSOR.map((m) => `'${m}'`).join(",")}]) AS ok`,
  );

/** A 130000 do NCM esta viva = o md5 e o DEPOIS dela OU o de uma frente POSTERIOR que parte dele (E1 T2, 20261231140000: `md5E1Sucessor`). */
export const ncmReplicarVivo = (c: Client) =>
  umBool(
    c,
    `SELECT md5(pg_get_functiondef(to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)'))) = ANY (ARRAY[${md5E1Sucessor(
      "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)",
      NCM_REPLICAR_DEPOIS,
    )
      .map((m) => `'${m}'`)
      .join(",")}]) AS ok`,
  );

/** Aplica a entrega NCM (100000 -> 110000 -> 120000 -> 130000) DENTRO da txn do teste; pula o que ja esta vivo. */
export async function aplicaNcm(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await ncmGatilhoVivo(c))) await aplicarArquivo(c, NCM_MIG_GATILHO);
  if (!(await ncmLimpezaViva(c))) await aplicarArquivo(c, NCM_MIG_LIMPEZA);
  if (!(await ncmExemploVivo(c))) await aplicarArquivo(c, NCM_MIG_EXEMPLO);
  if (!(await ncmReplicarVivo(c))) await aplicarArquivo(c, NCM_MIG_REPLICAR);
  // as migrations fazem SET LOCAL lock_timeout (vale para a txn inteira): devolve ao normal do teste
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/**
 * LIFO: se a 130000 esta viva, devolve o ANTES (2f2669cf) da `_replicar_cards_plan_tecido_core` - os inversos/idas ANTIGOS que fixam esse md5
 * (ver cabecalho) so rodam sobre ele. Sem a 130000 viva e no-op. Chamar ANTES de aplicar/voltar frentes antigas que citam a funcao.
 */
export async function voltaNcmReplicarSePreciso(c: Client): Promise<void> {
  await voltaE1SePreciso(c, "130000"); // LIFO: a E1 T2 (140000+) redefine a funcao por cima do NCM; sem ela viva e no-op
  if (!(await ncmReplicarVivo(c))) return;
  exigeBancoLocal();
  await aplicarArquivo(c, NCM_DOWN_REPLICAR);
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** LIFO: se a 120000 esta viva, devolve o ANTES (cc50096b) de `_integracao_exemplo` (inversos antigos, p.ex. 20261220100000_down, fixam esse md5). */
export async function voltaNcmExemploSePreciso(c: Client): Promise<void> {
  await voltaPaiCorSePreciso(c, "300000"); // LIFO: a 310000 (pai por cor) redefine o exemplo por cima do NCM; o inverso do NCM so aceita o 31cfcae7
  if (!(await ncmExemploVivo(c))) return;
  exigeBancoLocal();
  await aplicarArquivo(c, NCM_DOWN_EXEMPLO);
  await c.query("SET LOCAL lock_timeout = '3s'");
}
