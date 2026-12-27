/**
 * Segurança do Deploy E, parte (b), Tarefa 12 (20261231999807): desfaz a 999807 DENTRO da transação do teste (o `_down` FREIO + o `_down_drop`, com a confirmação de sessão),
 * para os harnesses das frentes de BAIXO (E2: a função do gatilho lê `_grade_comprado_dono`, da 999710) poderem fazer o ciclo delas: o `_down_drop` da 999710 RECUSA enquanto
 * outra função de `public` a citar. Molde de `seg-b-804-helpers.ts`; arquivo à parte (sem import de harness de outra frente, evita ciclo). Sem efeito se a 999807 não está viva.
 * LIFO: a 999807 é mais nova que a 999804, então sai ANTES dela. Só na cópia local.
 */
import type { Client } from "pg";
import { ehBancoLocal } from "./db";
import { aplicarArquivo } from "./mig-txn";

export const SEGB807_MIG = "supabase/migrations/20261231999807_seg_b_produto_grade_real.sql";
export const SEGB807_DOWN = "supabase/rollback/20261231999807_seg_b_produto_grade_real_down.sql";
export const SEGB807_DROP = "supabase/rollback/20261231999807_seg_b_produto_grade_real_down_drop.sql";
export const SEGB807_FN = "public.fn_seg_produto_grade_real()";

/** A 999807 está viva NESTA txn? (a função do gatilho existe) */
export async function segB807Viva(c: Client): Promise<boolean> {
  return (await c.query("SELECT to_regprocedure($1) IS NOT NULL AS v", [SEGB807_FN])).rows[0].v === true;
}

/** Desfaz NESTA txn a 999807 (`_down` FREIO + `_down_drop`). No-op sem ela viva. */
export async function desfazSegB807SePreciso(c: Client): Promise<void> {
  if (!(await segB807Viva(c))) return;
  if (!ehBancoLocal()) throw new Error("seg-b: desfazSegB807SePreciso so na copia local");
  try {
    await aplicarArquivo(c, SEGB807_DOWN);
    await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
    await aplicarArquivo(c, SEGB807_DROP);
  } finally {
    await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}
