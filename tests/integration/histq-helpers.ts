/**
 * Histórico do Planejamento › QUEM moveu o card (migration `20261231120000_historico_quem_moveu`: redefine `historico_modelo(uuid)`) aplicada DENTRO
 * da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `HISTQ_TXN=1` de `db.ts` (ensaio do estado "depois"
 * na suíte inteira sem tocar a cópia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `slm-helpers.ts`/`tecmes-helpers.ts`.
 *
 * SENTINELA "viva" = o md5 de `historico_modelo(uuid)` é o DEPOIS.
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'`, `SET LOCAL lock_timeout = '1500ms'` e `SET LOCAL check_function_bodies = off`
 * — valem para a txn INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaHistq`/`voltaHistqSePreciso` terminam zerando o timeout de transação,
 * devolvendo o `lock_timeout` de 3 s da suíte e religando a checagem de corpo. A migration só mexe no CATÁLOGO (1 CREATE OR REPLACE FUNCTION): nenhuma trava
 * de tabela de `public` (o lateral usa `idx_audit_log_registro`; nada é criado).
 *
 * SUCESSOR (Auditoria global, Task 4): a `20261231650000_auditoria_leitura` REDEFINE `historico_modelo(uuid)` por cima do texto desta frente (só acrescenta a máscara da ficha do excluído). Com ela viva
 * (gancho `AUDG_TXN=1`) o md5 é o `HQ_650` — esta frente continua "viva" (`histqViva` aceita o sucessor) e, para desfazê-la, a 650000 sai PRIMEIRO (`voltaHistqSePreciso`: o `_down` desta frente e a ida dela só
 * aceitam o texto de ANTES/DEPOIS dela e recusam com `hq_down`/`hq_dep` por cima de texto desconhecido — fail closed; só a ordem LIFO protege).
 *
 * LIFO — nenhum inverso antigo fixa o md5 desta função: `20261121100000_f5_historico_audit_down` faz `DROP FUNCTION IF EXISTS public.historico_modelo(uuid)`
 * SEM guarda de md5 e NÃO recusa com a ida viva (só a ordem protege: `20261231120000_down` é o PRIMEIRO da volta do lote do 61º, antes dele).
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { AUDG_ARQUIVOS, desfazMuralAreaSePreciso } from "./audg-helpers";
import { MD5_650_ALTERADAS } from "./audg-leitura-md5";

export const HISTQ_MIG = "supabase/migrations/20261231120000_historico_quem_moveu.sql";
export const HISTQ_DOWN = "supabase/rollback/20261231120000_historico_quem_moveu_down.sql";

export const HISTQ_SIG = "public.historico_modelo(uuid)";
/** ACL esperada (a ida/volta preservam: CREATE OR REPLACE mantém `proacl`). */
export const HISTQ_ACL = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}";

/** md5(pg_get_functiondef) ANTES (= produção pós-60º = texto de `20261121100000`; o `_down` o devolve) e DEPOIS da ida (gerado por `mig/gen_historico.py`). */
export const HISTQ_MD5 = {
  antes: "0962a09b32b7ae16c4cc060c11863173",
  depois: "dc0828e89f5c166a0802b6d36ca60523",
} as const;

/** md5 de `historico_modelo(uuid)` com a 650000 (Auditoria, leitura) viva: o texto desta frente + a máscara da ficha do excluído (gerado por `650-gera.py`, `audg-leitura-md5.ts`). */
export const HQ_650: string = MD5_650_ALTERADAS[HISTQ_SIG].depois;

/** A ida está viva NESTA txn? (md5 de `historico_modelo(uuid)` no DEPOIS — ou no texto da 650000, que o redefine por cima.) */
export async function histqViva(c: Client): Promise<boolean> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [HISTQ_SIG]);
  return r.rows[0]?.m === HISTQ_MD5.depois || r.rows[0]?.m === HQ_650;
}

/**
 * Pino ANTIGO do md5 de `historico_modelo` aceita o texto desta frente por cima (regra da casa `md5…Sucessor`): um pino igual ao ANTES (0962a09b = produção)
 * também aceita o DEPOIS. Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 */
export function md5HistqSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  if (chave !== HISTQ_SIG) return [pinado];
  if (pinado === HISTQ_MD5.antes) return [pinado, HISTQ_MD5.depois, HQ_650];
  if (pinado === HISTQ_MD5.depois) return [pinado, HQ_650];
  return [pinado];
}

/** As migrations fazem SET LOCAL de 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica a ida DENTRO da txn do teste (pula se já está viva). A guarda md5 do arquivo recusa se outra frente mexeu na função. */
export async function aplicaHistq(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await histqViva(c))) {
    try {
      await aplicarArquivo(c, HISTQ_MIG);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** LIFO: se a ida está viva, aplica o `_down` (devolve o texto de ANTES, 0962a09b) — com a 650000 por cima, o `_down` DELA sai primeiro. Sem a ida viva é no-op. */
export async function voltaHistqSePreciso(c: Client): Promise<void> {
  if (!(await histqViva(c))) return;
  exigeBancoLocal();
  const m = (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [HISTQ_SIG])).rows[0]?.m;
  if (m === HQ_650) {
    await desfazMuralAreaSePreciso(c); // o Mural (950000) redefine a `_auditoria_area` da 650000: sai ANTES dela (LIFO)
    try {
      await aplicarArquivo(c, AUDG_ARQUIVOS["650000"].down);
    } finally {
      await zeraTravas(c);
    }
  }
  try {
    await aplicarArquivo(c, HISTQ_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
