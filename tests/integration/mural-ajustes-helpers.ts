/**
 * Frente MURAL (Parte 3, Tarefa 16D): a migration 20261231980000 (ajustes do dono na troca de lancamento) NAO cria objeto: so troca o texto de 2 funcoes que a 960000 cria
 * (`_mural_pedir_troca_core` e `_mural_decidir_troca_core`). Por isso o "esta viva?" daqui nao pode ser o do `mural-helpers.ts` ("o wrapper existe e nao esta neutro": o texto da
 * 960000 tambem passaria). A sentinela e POSITIVA no texto novo: o corpo dos 2 _core cita `data_lancamento_real` (a coluna que so o texto novo le); o texto da 960000 nao.
 *
 *   • `viva980(c)`            = os 2 _core estao no texto da 980000 NESTA txn;
 *   • `aplica980(c)`          = aplica NESTA txn a ida da 980000 se o arquivo existe e ela nao esta viva (exige a 960000 viva; nunca \i, so na copia local);
 *   • `volta980SePreciso(c)`  = aplica NESTA txn o `_down` da 980000 se ela esta viva (devolve o texto da 960000).
 *
 * Mesmo molde do `mural-helpers.ts` (a txn do teste desfaz tudo no ROLLBACK). Este arquivo existe a parte para a 980000 nao depender de um edit no helper: o `MURAL_TXN=1` da suite
 * so a inclui quando o `mural-helpers.ts` conhece o id "980000"; as suites do Mural que dependem dela chamam `aplica980` por conta propria (ja viva = pula).
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

export const ARQ_980 = {
  mig: "supabase/migrations/20261231980000_mural_troca_ajustes_dono.sql",
  down: "supabase/rollback/20261231980000_mural_troca_ajustes_dono_down.sql",
  downDrop: "supabase/rollback/20261231980000_mural_troca_ajustes_dono_down_drop.sql",
} as const;

export const PEDIR_CORE = "public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)";
export const DECIDIR_CORE = "public._mural_decidir_troca_core(uuid,boolean,text)";

/** O md5 (pg_get_functiondef) dos 2 _core no DEPOIS da 960000 e no DEPOIS da 980000. */
export const MD5_960 = { pedir: "c6a1078938ee8d72b220768fff51130b", decidir: "6274e4e91a4f51dd29cc20cac4849d66" } as const;
export const MD5_980 = { pedir: "dceb4b688c215be3dd8c57fd16829c1e", decidir: "9fc6521f5244df0063448e17bd9483da" } as const;

const noDisco = (rel: string): boolean => existsSync(RAIZ + rel);

/** As migrations fazem `SET LOCAL` de lock_timeout/transaction_timeout (valem para a txn INTEIRA do teste): devolve ao normal da suite. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** O md5 do texto de uma funcao NESTA txn (null se nao existe). */
export async function md5Funcao(c: Client, sig: string): Promise<string | null> {
  const r = await c.query(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig]);
  return r.rows[0].m ?? null;
}

/** A 980000 esta viva NESTA txn? Os 2 _core existem E citam a coluna que so o texto novo le. */
export async function viva980(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT coalesce(to_regprocedure($1) IS NOT NULL AND to_regprocedure($2) IS NOT NULL
                     AND pg_get_functiondef(to_regprocedure($1)) ~ 'data_lancamento_real' AND pg_get_functiondef(to_regprocedure($2)) ~ 'data_lancamento_real', false) AS ok`,
    [PEDIR_CORE, DECIDIR_CORE],
  );
  return r.rows[0].ok === true;
}

/** Aplica NESTA txn a ida da 980000 (arquivo ausente ou ja viva = pula). A 960000 tem de estar viva. */
export async function aplica980(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!noDisco(ARQ_980.mig) || (await viva980(c))) return;
  try {
    await aplicarArquivo(c, ARQ_980.mig);
  } finally {
    await zeraTravas(c);
  }
}

/** Aplica NESTA txn o `_down` da 980000 se ela esta viva (devolve o texto da 960000). No-op se nao esta. */
export async function volta980SePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!noDisco(ARQ_980.down) || !(await viva980(c))) return;
  try {
    await aplicarArquivo(c, ARQ_980.down);
  } finally {
    await zeraTravas(c);
  }
}
