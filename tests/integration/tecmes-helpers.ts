/**
 * Exportar › Tecido por mês + `tipo` (migration `20261231110000_exportar_tecido_por_mes`: redefine `_exportar_tecidos_core`) aplicada DENTRO da
 * transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `TECMES_TXN=1` de `db.ts` (ensaio do estado "depois"
 * na suíte inteira sem tocar a cópia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `slm-helpers.ts`/`expobr-helpers.ts`.
 *
 * CADEIA (LIFO): a 110000 (por mês + `tipo`) e, DEPOIS dela, a 111000 (nº do pedido, opção A). A 111000 usa o DEPOIS da 110000 como ANTES.
 * Os helpers tratam a 111000 como OPCIONAL (`existsSync`): sem o arquivo ela simplesmente não existe e a cadeia é só a 110000.
 *   • `tecmesViva`   = o core vivo está num dos DEPOIS (110000 ou 111000);
 *   • `aplicaTecmes` = aplica a 110000 e, se o arquivo existir, a 111000 (cada uma só se ainda não está viva);
 *   • `voltaTecmesSePreciso` = LIFO: `111000_down` se a 111000 está viva, depois `110000_down` se a 110000 está viva (core volta a a9b86fc2);
 *   • `md5TecmesSucessor` = pino ANTIGO a9b86fc2 aceita os DEPOIS (a regra da casa `md5…Sucessor`).
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'`, `SET LOCAL lock_timeout = '1500ms'` e (a ida)
 * `SET LOCAL check_function_bodies = off` — valem para a txn INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaTecmes`/
 * `voltaTecmesSePreciso` terminam zerando o timeout de transação, devolvendo o `lock_timeout` de 3 s da suíte e religando a checagem de corpo.
 * A migration só mexe no CATÁLOGO (1 CREATE OR REPLACE FUNCTION): nenhuma trava de tabela de `public`.
 *
 * LIFO com os inversos ANTIGOS — com a 110000 viva RECUSA (P0001, nada muda) o `20261226110000_export_tecido_colunas_down` (guarda a9b86fc2/c924f282) e
 * o `20261212100000_exportar_por_tipo_down` apagaria o core SEM guarda: chame `voltaTecmesSePreciso` ANTES de aplicá-los.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export const TECMES_MIG = "supabase/migrations/20261231110000_exportar_tecido_por_mes.sql";
export const TECMES_DOWN = "supabase/rollback/20261231110000_exportar_tecido_por_mes_down.sql";
/** A 111000 (nº do pedido, opção A): a cadeia a trata como opcional (`existsSync`) só para o harness continuar útil em árvores sem o arquivo. */
export const TECMES_MIG_PEDIDO = "supabase/migrations/20261231111000_exportar_tecido_por_pedido.sql";
export const TECMES_DOWN_PEDIDO = "supabase/rollback/20261231111000_exportar_tecido_por_pedido_down.sql";

export const TECMES_SIG_CORE = "public._exportar_tecidos_core(uuid,text,text[],text[],integer)";
/** md5(pg_get_functiondef) do core ANTES (= produção pós-60º; o `_down` o devolve) e DEPOIS da 110000 (gerado por `mig/gen_tecido_mes.py`). */
export const TECMES_MD5_ANTES = "a9b86fc21fef64bd9058b4c9c91c4a17";
export const TECMES_MD5_DEPOIS = "2790ed75c124bfb21dfebb59c9fee2d1";
/** md5 do core DEPOIS da 111000 (nº do pedido, opção A; gerado por `mig/gen_tecido_pedido.py`). */
export const TECMES_MD5_DEPOIS_PEDIDO: string | null = "44a6bb16bfe72b5ce306bc181a8cbbc6";
/** md5 do wrapper `exportar_tecidos` (não muda em nenhuma das duas). */
export const TECMES_MD5_WRAPPER_PREFIXO = "d7f4b182";

const temPedido = () => existsSync(ROOT + TECMES_MIG_PEDIDO);

async function md5Core(c: Client): Promise<string | null> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [TECMES_SIG_CORE]);
  return r.rows[0]?.m ?? null;
}

/** O core vivo está no DEPOIS da 110000 OU no DEPOIS da 111000 (a que existir). */
export async function tecmesViva(c: Client): Promise<boolean> {
  const m = await md5Core(c);
  return m !== null && (m === TECMES_MD5_DEPOIS || (TECMES_MD5_DEPOIS_PEDIDO !== null && m === TECMES_MD5_DEPOIS_PEDIDO));
}

/** A 111000 (e só ela) está viva: o core vivo é o DEPOIS dela. */
async function pedidoViva(c: Client): Promise<boolean> {
  const m = await md5Core(c);
  return TECMES_MD5_DEPOIS_PEDIDO !== null && m === TECMES_MD5_DEPOIS_PEDIDO;
}

/**
 * Pino ANTIGO do md5 do core aceita o texto desta frente por cima (regra da casa `md5…Sucessor`): um pino igual ao ANTES (a9b86fc2 = produção)
 * também aceita o(s) DEPOIS. Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 */
export function md5TecmesSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  if (chave !== TECMES_SIG_CORE || pinado !== TECMES_MD5_ANTES) return [pinado];
  return [pinado, TECMES_MD5_DEPOIS, ...(TECMES_MD5_DEPOIS_PEDIDO ? [TECMES_MD5_DEPOIS_PEDIDO] : [])];
}

/** As migrations fazem SET LOCAL de 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/**
 * Aplica a cadeia DENTRO da txn do teste: a 110000 (pula se o core já está no DEPOIS dela ou além) e, se o arquivo da 111000 existir, a 111000 (pula se
 * já viva). A guarda md5 de cada arquivo recusa se outra frente mexeu no core.
 */
export async function aplicaTecmes(c: Client): Promise<void> {
  exigeBancoLocal();
  try {
    if (!(await tecmesViva(c))) await aplicarArquivo(c, TECMES_MIG);
    if (temPedido() && !(await pedidoViva(c))) await aplicarArquivo(c, TECMES_MIG_PEDIDO);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * LIFO: desfaz a 111000 (se viva) e depois a 110000 (se viva) — o core volta ao ANTES (a9b86fc2). Chamar ANTES de aplicar/voltar frentes antigas que
 * fixam o md5 do core de tecido (`20261226110000_export_tecido_colunas_down`). Sem a ida viva é no-op.
 */
export async function voltaTecmesSePreciso(c: Client): Promise<void> {
  if (!(await tecmesViva(c))) return;
  exigeBancoLocal();
  try {
    if (temPedido() && (await pedidoViva(c))) await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
    if (await tecmesViva(c)) await aplicarArquivo(c, TECMES_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
