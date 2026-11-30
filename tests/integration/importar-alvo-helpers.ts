// Cadeia LIFO dos testes: a migration 20261218100000_importar_produto_modelo_alvo (Importar dados - duplicatas, Task 1) fica POR CIMA de
// tudo que redefine importar_produto_linha/importar_modelo_linha (S3d, R2 `175000`, 20261207100000...). Quem aplica/volta um bloco
// anterior DENTRO da txn tira esta frente PRIMEIRO (voltaModSePreciso/voltaMod chamam isto antes de qualquer outra volta) - senao
// as guardas por md5 dos blocos antigos nao acham a assinatura de 2/3 args (DROP + CREATE com assinatura nova).
import type { Client } from "pg";
import { aplicarArquivo } from "./mig-txn";

// Fase B (20261219100000_importar_campos_produto_modelo): mesma assinatura, texto novo POR CIMA da 20261218100000. LIFO: sai ANTES dela.
export const IMPORTAR_CAMPOS_DOWN = "supabase/rollback/20261219100000_importar_campos_produto_modelo_down.sql";
export const IMPORTAR_CAMPOS_MD5 = {
  produto: "f9519d83ec575b857dd41e63cd5a81f2",
  modelo: "11f11d747f9062fa5b6c44e5d4a6b34c",
} as const;
export const IMPORTAR_ALVO_DOWN = "supabase/rollback/20261218100000_importar_produto_modelo_alvo_down.sql";
const SENTINELA = "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)";
/** md5 do texto DEPOIS desta migration (para quem pina o texto vivo e precisa aceitar o sucessor). */
export const IMPORTAR_ALVO_MD5 = {
  produto: "f5191b6d75758dd93bd6b2aa5e27ccb0",
  modelo: "c49bef6bcbdd2135fb8490be4ca68f34",
} as const;

export async function importarAlvoViva(c: Client): Promise<boolean> {
  return !!(await c.query("SELECT to_regprocedure($1) AS f", [SENTINELA])).rows[0]?.f;
}

/** A Fase B (campos de catalogo/preco do comprado) esta viva na txn? (texto do produto = o DEPOIS dela) */
export async function importarCamposViva(c: Client): Promise<boolean> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SENTINELA]);
  return r.rows[0]?.m === IMPORTAR_CAMPOS_MD5.produto;
}

/** Se a ida desta frente esta viva na txn, aplica o `_down` (DROP das novas + CREATE das antigas). Idempotente.
 *  LIFO: a Fase B (20261219100000, por cima) sai primeiro, depois a 20261218100000. */
export async function voltaImportarAlvoSePreciso(c: Client): Promise<void> {
  if (!(await importarAlvoViva(c))) return;
  if (await importarCamposViva(c)) await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN);
  await aplicarArquivo(c, IMPORTAR_ALVO_DOWN);
}
