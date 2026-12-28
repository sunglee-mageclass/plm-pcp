// Cadeia LIFO dos testes: a migration 20261203120000_kanban_colaboradores (Equipe dinâmica / Cronograma & Pilotos, Task 3) redefine o
// `_avaliar_condicoes_kanban_core` POR CIMA de tudo (R9c `20261103194000` era a última: md5 a95b92f0). Quem aplica/volta um bloco anterior
// DENTRO da txn tira esta frente PRIMEIRO (mesmo padrão de `importar-alvo-helpers.ts`; `voltaMod`/`voltaUrgc` chamam isto antes de qualquer
// outra volta) — senão o `_down` da R9c/Mod T3 recusa por md5 (o vivo não é o "depois" deles). E o md5 vivo desta frente entra no FIM da
// cadeia `md5UrgcSucessor` (urgc-helpers), para os pinos das suítes antigas (R9c, Mod T3...) a aceitarem como "bloco ainda vivo".
import type { Client } from "pg";
import { aplicarArquivo } from "./mig-txn";

export const EQUIPE_KANBAN_DOWN = "supabase/rollback/20261203120000_kanban_colaboradores_down.sql";
export const EQUIPE_KANBAN_CORE = "public._avaliar_condicoes_kanban_core(uuid,uuid[])";
export const DLR_850_DOWN = "supabase/rollback/20261231850000_data_lancamento_real_exportar_relatorio_down.sql";
export const DLR_840_DOWN = "supabase/rollback/20261231840000_modelos_data_lancamento_real_down.sql";
export const REQ_910_DOWN = "supabase/rollback/20261231910000_requisitos_kanban_todos_campos_pa_pi_down.sql";
/**
 * A 930000 (Exportar: movimentacoes do produto) redefine `_exportar_produtos_core` POR CIMA da 850000: com ela viva o `_down` da 850000 recusa (texto desconhecido) e o da 840000 em seguida (`dlr840_down`: o
 * `_exportar_produtos_core` ainda cita `data_lancamento_real`). Sai ANTES (LIFO). O md5 é o do DEPOIS dela (o mesmo pino de `corvo-quem-pode.test.ts` e de `exportar-produto-movimentacoes.test.ts`).
 */
export const EXPORTAR_930_DOWN = "supabase/rollback/20261231930000_exportar_produto_movimentacoes_down.sql";
export const EXPORTAR_PRODUTOS_CORE = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";
export const EXPORTAR_930_MD5 = "c5b32435187427cea1953014b563891e";
/** md5 do `_avaliar_condicoes_kanban_core` ANTES (= o "depois" da R9c) e DEPOIS desta migration (+ sucessores Deploy C 840000 e Deploy D 910000). */
export const EQUIPE_KANBAN_MD5 = {
  antes: "a95b92f0020667c4e1d38cc771d49212",
  depois: "f4fc9d32a9dba7a0e45eb6d3a82b202a",
  pos840: "440083140abc08d6b07726518a35f714",
  pos910: "02b58368012eb56952b701029363ecfa",
} as const;

async function md5Core(c: Client): Promise<string | null> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [EQUIPE_KANBAN_CORE]);
  return (r.rows[0]?.m as string | null) ?? null;
}

export async function equipeKanbanViva(c: Client): Promise<boolean> {
  const m = await md5Core(c);
  return m === EQUIPE_KANBAN_MD5.depois || m === EQUIPE_KANBAN_MD5.pos840 || m === EQUIPE_KANBAN_MD5.pos910;
}

/** Se a ida desta frente (ou sucessores 840000/910000 por cima dela) está viva na txn, aplica os `_down` em LIFO (devolve o corpo da R9c). Idempotente. */
export async function voltaEquipeKanbanSePreciso(c: Client): Promise<void> {
  if ((await md5Core(c)) === EQUIPE_KANBAN_MD5.pos910) {
    await aplicarArquivo(c, REQ_910_DOWN);
  }
  if ((await md5Core(c)) === EQUIPE_KANBAN_MD5.pos840) {
    // LIFO: a 930000 (Exportar, por cima da 850000 em `_exportar_produtos_core`) sai antes; no-op se nao esta viva
    const exp = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [EXPORTAR_PRODUTOS_CORE]);
    if (exp.rows[0]?.m === EXPORTAR_930_MD5) await aplicarArquivo(c, EXPORTAR_930_DOWN);
    await c.query("SAVEPOINT sp_dlr_850");
    try {
      await aplicarArquivo(c, DLR_850_DOWN);
      await c.query("RELEASE SAVEPOINT sp_dlr_850");
    } catch {
      await c.query("ROLLBACK TO SAVEPOINT sp_dlr_850");
      await c.query("RELEASE SAVEPOINT sp_dlr_850");
    }
    // LIFO: a 995000 (Deploy E, campos obrigatorios) redefine `salvar_card_planejamento` POR CIMA da 840000 (md5 c62fcd83); o `_down` da 840000 so aceita o texto da propria epoca. Sai a fila obrigatorios inteira
    // (do 995000 para cima; cada entrada so se esta viva). Import dinamico: obrig-helpers puxa o vitest.
    const { OBRIG_FILA, dropObrigSePreciso } = await import("./obrig-helpers");
    await dropObrigSePreciso(c, OBRIG_FILA.slice(OBRIG_FILA.findIndex((e) => e.id === "995000")));
    await aplicarArquivo(c, DLR_840_DOWN);
  }
  if ((await md5Core(c)) === EQUIPE_KANBAN_MD5.depois) {
    await aplicarArquivo(c, EQUIPE_KANBAN_DOWN);
  }
}
