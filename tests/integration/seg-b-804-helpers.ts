/**
 * Segurança do Deploy E, parte (b), Tarefa 6 (20261231999804): desfaz a 999804 DENTRO da transação do teste (o `_down` e o `_down_drop`, com a confirmação de sessão),
 * para os harnesses das frentes de BAIXO (E2: a `_criar_produto_no_card_core` e a `fn_seg_vinculo_origem` citam funções da 999710) poderem fazer o ciclo delas.
 * Arquivo à parte de `seg-b-helpers.ts` (de outra tarefa); sem import de harness de outra frente (evita ciclo). Sem efeito se a 999804 não está viva. Só na cópia local.
 */
import type { Client } from "pg";
import { ehBancoLocal } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { desfazSegB890SePreciso } from "./seg-b-helpers";

export const SEGB804_DOWN = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down.sql";
export const SEGB804_DROP = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down_drop.sql";

/** A 999804 está viva NESTA txn? (a RPC existe) */
export async function segB804Viva(c: Client): Promise<boolean> {
  return (await c.query("SELECT to_regprocedure('public._criar_produto_no_card_core(text,uuid,jsonb)') IS NOT NULL AS v")).rows[0].v === true;
}

/** Desfaz NESTA txn a 999804 (`_down` FREIO + `_down_drop`). LIFO: ela fica por cima da E2 (999710–999760). No-op sem ela viva. */
export async function desfazSegB804SePreciso(c: Client): Promise<void> {
  if (!(await segB804Viva(c))) return;
  if (!ehBancoLocal()) throw new Error("seg-b: desfazSegB804SePreciso so na copia local");
  await desfazSegB890SePreciso(c); // a chave (999890) e a ULTIMA da ida: sai ANTES (LIFO); o _down da 804 recusa segb804_chave_viva com ela viva. No-op sem ela viva.
  try {
    await aplicarArquivo(c, SEGB804_DOWN);
    await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
    await aplicarArquivo(c, SEGB804_DROP);
  } finally {
    await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}
