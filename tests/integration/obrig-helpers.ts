/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — harness da FILA de migrations que CITAM o catálogo e as funções `_obrig_*`.
 *
 * A 993000 (Task 1: catálogo, tabela do nível 1, colunas) é a base; a 994000 (Task 2) e as seguintes (995000 … 998500) CITAM `_obrig_catalogo(` e as funções umas das outras. O `_down_drop` da
 * 993000 recusa enquanto QUALQUER outra função citar o catálogo (guarda de texto), então, para o teste dele (e para qualquer teste que precise da 993000 apagada), as de cima saem ANTES, em LIFO.
 *
 *   • `OBRIG_FILA` = a ORDEM DE APLICAÇÃO. Cada task nova acrescenta a entrada dela NO FIM (a volta é a ordem inversa) e o harness passa a desfazê-la sozinho.
 *   • `dropObrigSePreciso(c)` = aplica, DENTRO da txn do teste, o `_down_drop` de cada entrada VIVA, da última para a primeira. No-op se nenhuma está viva. Só a cópia local (DDL na txn).
 *
 * Quem a chama: `dropLossgSePreciso` (lossg-helpers) a roda PRIMEIRO, porque aplica o `_down_drop` da 993000 (registrada lá como sucessora `foraDoGancho`) e esse recusa enquanto a 994000+ estiver viva;
 * e o teste do `_down_drop` da própria 993000 (obrig-config.test.ts). Este arquivo só importa o `mig-txn` (sem ciclo com o lossg-helpers).
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

export interface ObrigEntrada {
  id: string;
  /** assinatura de uma função que SÓ existe com a migration viva (sentinela) */
  sentinela: string;
  /** o `_down_drop` (opcional na produção, mas é o que apaga as funções) */
  drop: string;
}

/** ORDEM DE APLICAÇÃO (a mesma do deploy). Task 3 em diante: acrescente aqui a sua entrada, no fim. */
export const OBRIG_FILA: readonly ObrigEntrada[] = [
  {
    id: "994000",
    sentinela: "public._obrig_exigidos(uuid,boolean,text)",
    drop: "supabase/rollback/20261231994000_obrig_regua_veredito_down_drop.sql",
  },
];

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const viva = async (c: Client, e: ObrigEntrada): Promise<boolean> =>
  (await c.query("SELECT to_regprocedure($1) IS NOT NULL AS v", [e.sentinela])).rows[0].v === true;

/** Desfaz NESTA txn, em LIFO, os `_down_drop` das migrations da fila que estão vivas (a 993000 fica: o teste dela decide). No-op se nenhuma está. */
export async function dropObrigSePreciso(c: Client, fila: readonly ObrigEntrada[] = OBRIG_FILA): Promise<void> {
  for (const e of [...fila].reverse()) {
    if (!(await viva(c, e))) continue;
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, e.drop);
    } finally {
      await zeraTravas(c);
    }
  }
}
