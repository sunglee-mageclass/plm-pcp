// Cadeia LIFO dos testes: a migration 20261218100000_importar_produto_modelo_alvo (Importar dados - duplicatas, Task 1) fica POR CIMA de
// tudo que redefine importar_produto_linha/importar_modelo_linha (S3d, R2 `175000`, 20261207100000...). Quem aplica/volta um bloco
// anterior DENTRO da txn tira esta frente PRIMEIRO (voltaModSePreciso/voltaMod chamam isto antes de qualquer outra volta) - senao
// as guardas por md5 dos blocos antigos nao acham a assinatura de 2/3 args (DROP + CREATE com assinatura nova).
import type { Client } from "pg";
import { aplicarArquivo } from "./mig-txn";

export const IMPORTAR_ALVO_DOWN = "supabase/rollback/20261218100000_importar_produto_modelo_alvo_down.sql";
const SENTINELA = "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)";
/** md5 do texto DEPOIS desta migration (para quem pina o texto vivo e precisa aceitar o sucessor). */
export const IMPORTAR_ALVO_MD5 = {
  produto: "f5191b6d75758dd93bd6b2aa5e27ccb0",
  modelo: "361b78b30d89bf00af781aa56de5d6f3",
} as const;

export async function importarAlvoViva(c: Client): Promise<boolean> {
  return !!(await c.query("SELECT to_regprocedure($1) AS f", [SENTINELA])).rows[0]?.f;
}

/** Se a ida desta frente esta viva na txn, aplica o `_down` (DROP das novas + CREATE das antigas). Idempotente. */
export async function voltaImportarAlvoSePreciso(c: Client): Promise<void> {
  if (!(await importarAlvoViva(c))) return;
  await aplicarArquivo(c, IMPORTAR_ALVO_DOWN);
}
