/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, migration 20261231999930): a SAIDA em LIFO que as suites antigas usam. Modulo LEVE de proposito (so `pg`, `mig-txn` e `exp-trava-dados`):
 * `mod-helpers`, `seg-s3b-helpers`, `seg-s3c-helpers`, `e2-grade-helpers` e `lossg-helpers` o importam, e `exp-trava-helpers` (que puxa `cq-pcp-helpers` e o resto do palco) as importaria em ciclo.
 *
 * A 999930 e a frente MAIS NOVA do banco: enquanto esta VIVA, os `_down` com guarda de md5 das frentes de baixo (S3b, Mod T1, S3c, 999730, B5) RECUSAM, porque as 7 funcoes dela estao no texto novo. Quem volta uma delas dentro
 * da transacao do teste chama `voltaExpTravaSePreciso` ANTES. Ela deixa a 999930 NEUTRA ate o fim da transacao (as 7 voltam ao ANTES, os gatilhos ficam inertes): nesses testes a trava nao e exercida,
 * e esta certo; quem prova a trava e `exp-trava.test.ts`, que confere a 999930 viva no fim de cada caso. A transacao do teste e revertida: no banco a 999930 continua viva.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { EXP_TRAVA_ARQUIVOS, EXP_TRAVA_NEUTRO_SENTINELA, EXP_TRAVA_SENTINELA } from "./exp-trava-dados";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** A 999930 esta viva? (a funcao sentinela existe e NAO esta no texto NEUTRO que o `_down` deixa.) */
export async function expTravaVivaLeve(c: Client): Promise<boolean> {
  const m = (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [EXP_TRAVA_SENTINELA])).rows[0]?.m as string | null | undefined;
  return !!m && m !== EXP_TRAVA_NEUTRO_SENTINELA;
}

/** LIFO dentro da transacao do teste: se a 999930 esta viva, roda o `_down` (as 7 voltam ao ANTES, as 5 neutraveis ficam NEUTRAS). Sem o arquivo ou sem a 999930 viva, nao faz nada. */
export async function voltaExpTravaSePreciso(c: Client): Promise<void> {
  if (!existsSync(ROOT + EXP_TRAVA_ARQUIVOS.down)) return;
  if (!(await expTravaVivaLeve(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, EXP_TRAVA_ARQUIVOS.down);
  } finally {
    // o arquivo faz SET LOCAL de 3 configuracoes que valem para a transacao do teste inteira (como `aplicaArquivoCq` do cq-pcp-helpers)
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
