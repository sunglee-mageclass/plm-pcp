// Cadeia LIFO dos testes: a migration 20261203120000_kanban_colaboradores (Equipe dinâmica / Cronograma & Pilotos, Task 3) redefine o
// `_avaliar_condicoes_kanban_core` POR CIMA de tudo (R9c `20261103194000` era a última: md5 a95b92f0). Quem aplica/volta um bloco anterior
// DENTRO da txn tira esta frente PRIMEIRO (mesmo padrão de `importar-alvo-helpers.ts`; `voltaMod`/`voltaUrgc` chamam isto antes de qualquer
// outra volta) — senão o `_down` da R9c/Mod T3 recusa por md5 (o vivo não é o "depois" deles). E o md5 vivo desta frente entra no FIM da
// cadeia `md5UrgcSucessor` (urgc-helpers), para os pinos das suítes antigas (R9c, Mod T3...) a aceitarem como "bloco ainda vivo".
import type { Client } from "pg";
import { aplicarArquivo } from "./mig-txn";

export const EQUIPE_KANBAN_DOWN = "supabase/rollback/20261203120000_kanban_colaboradores_down.sql";
export const EQUIPE_KANBAN_CORE = "public._avaliar_condicoes_kanban_core(uuid,uuid[])";
/** md5 do `_avaliar_condicoes_kanban_core` ANTES (= o "depois" da R9c) e DEPOIS desta migration. */
export const EQUIPE_KANBAN_MD5 = {
  antes: "a95b92f0020667c4e1d38cc771d49212",
  depois: "f4fc9d32a9dba7a0e45eb6d3a82b202a",
} as const;

export async function equipeKanbanViva(c: Client): Promise<boolean> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [EQUIPE_KANBAN_CORE]);
  return r.rows[0]?.m === EQUIPE_KANBAN_MD5.depois;
}

/** Se a ida desta frente está viva na txn, aplica o `_down` (devolve o corpo da R9c). Idempotente. */
export async function voltaEquipeKanbanSePreciso(c: Client): Promise<void> {
  if (await equipeKanbanViva(c)) await aplicarArquivo(c, EQUIPE_KANBAN_DOWN);
}
