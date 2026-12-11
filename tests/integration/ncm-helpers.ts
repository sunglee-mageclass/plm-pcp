/**
 * NCM so com 8 numeros (T1) - as 3 migrations da entrega aplicadas DENTRO da transacao do teste (mig-txn: sem BEGIN/COMMIT, nunca \i),
 * SO na copia local. Usado pelo gancho `NCM_TXN=1` de `db.ts` (ensaio do estado "depois" na suite inteira sem tocar a copia) e por quem
 * quiser o estado "depois" num teste. Ordem da ida: 100000 (gatilho) -> 110000 (limpeza com backup) -> 120000 (exemplo da API).
 * Os que ja estao vivos na copia sao pulados (100000: funcao do gatilho existe; 110000: tabela de backup existe; 120000: md5 de
 * `_integracao_exemplo` ja e o DEPOIS). O 120000 recusa (guarda md5) se outra frente mudou `_integracao_exemplo` - e o comportamento certo.
 *
 * LIFO com as frentes ANTIGAS: com a 120000 viva, os inversos antigos que fixam o md5 de `_integracao_exemplo` (cc50096b), p.ex.
 * 20261220100000_down, RECUSAM - um teste que os aplique chama antes `voltaNcmExemploSePreciso(c)`.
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

export const NCM_MIG_GATILHO = "supabase/migrations/20261229100000_ncm_oito_digitos.sql";
export const NCM_MIG_LIMPEZA = "supabase/migrations/20261229110000_ncm_oito_digitos_limpeza.sql";
export const NCM_MIG_EXEMPLO = "supabase/migrations/20261229120000_ncm_exemplo_api.sql";
export const NCM_DOWN_GATILHO = "supabase/rollback/20261229100000_ncm_oito_digitos_down.sql";
export const NCM_DOWN_LIMPEZA = "supabase/rollback/20261229110000_ncm_oito_digitos_limpeza_down.sql";
export const NCM_DOWN_EXEMPLO = "supabase/rollback/20261229120000_ncm_exemplo_api_down.sql";
/** md5(pg_get_functiondef) de `_integracao_exemplo` com 'ncm', '61091000' (o DEPOIS da 120000). */
export const NCM_EXEMPLO_DEPOIS = "31cfcae703023ea37125fec08a712280";

async function umBool(c: Client, sql: string): Promise<boolean> {
  return (await c.query(sql)).rows[0]?.ok === true;
}

export const ncmGatilhoVivo = (c: Client) => umBool(c, "SELECT to_regprocedure('public.fn_ncm_oito_digitos()') IS NOT NULL AS ok");
export const ncmLimpezaViva = (c: Client) => umBool(c, "SELECT to_regclass('public._bkp_ncm_digitos') IS NOT NULL AS ok");
export const ncmExemploVivo = (c: Client) =>
  umBool(c, `SELECT md5(pg_get_functiondef(to_regprocedure('public._integracao_exemplo(text[],integer)'))) = '${NCM_EXEMPLO_DEPOIS}' AS ok`);

/** Aplica a entrega NCM (100000 -> 110000 -> 120000) DENTRO da txn do teste; pula o que ja esta vivo. */
export async function aplicaNcm(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await ncmGatilhoVivo(c))) await aplicarArquivo(c, NCM_MIG_GATILHO);
  if (!(await ncmLimpezaViva(c))) await aplicarArquivo(c, NCM_MIG_LIMPEZA);
  if (!(await ncmExemploVivo(c))) await aplicarArquivo(c, NCM_MIG_EXEMPLO);
  // as migrations fazem SET LOCAL lock_timeout (vale para a txn inteira): devolve ao normal do teste
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** LIFO: se a 120000 esta viva, devolve o ANTES (cc50096b) de `_integracao_exemplo` (inversos antigos, p.ex. 20261220100000_down, fixam esse md5). */
export async function voltaNcmExemploSePreciso(c: Client): Promise<void> {
  if (!(await ncmExemploVivo(c))) return;
  exigeBancoLocal();
  await aplicarArquivo(c, NCM_DOWN_EXEMPLO);
  await c.query("SET LOCAL lock_timeout = '3s'");
}
