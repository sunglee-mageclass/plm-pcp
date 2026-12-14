/**
 * Exportar › Produto — chaves OBRIGATÓRIAS da Integração com coluna no Exportar (migration `20261231100000_exportar_obrigatorios`: as 2 funções NOVAS
 * `exportar_obrigatorios()` + `_exportar_obrigatorios_core(uuid)`) aplicada DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na
 * cópia local. Usado pelo gancho `EXPOBR_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira sem tocar a cópia) e por quem precisar do
 * estado "depois"/"antes" num teste. Mesmo molde do `slm-helpers.ts`.
 *
 * SENTINELA "viva" = o wrapper EXISTE e o md5 dele é o DEPOIS (função nova: não há "antes" — o estado de antes é a ausência das 2).
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'` e `SET LOCAL lock_timeout = '1500ms'`, que valem para a txn
 * INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaExpobr`/`voltaExpobrSePreciso` terminam zerando o timeout de transação e devolvendo
 * o `lock_timeout` de 3 s da suíte. A migration só mexe no CATÁLOGO (2 CREATE FUNCTION + ACL): nenhuma trava de tabela de `public`.
 *
 * LIFO — nenhum inverso antigo guarda estas 2 funções (são novas); o `_down` do `100000` é o ÚLTIMO da volta do lote do 61º.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

export const EXPOBR_MIG = "supabase/migrations/20261231100000_exportar_obrigatorios.sql";
export const EXPOBR_DOWN = "supabase/rollback/20261231100000_exportar_obrigatorios_down.sql";

/** md5(pg_get_functiondef) das 2 funções DEPOIS da ida (gerados por `mig/gen_obrigatorios.py`; a ACL esperada fica na pós-condição da migration). */
export const EXPOBR_MD5: Record<string, { depois: string }> = {
  "public.exportar_obrigatorios()": { depois: "c236bd88e83cf90465d196f26a83f5f3" },
  "public._exportar_obrigatorios_core(uuid)": { depois: "7f30d0e170c3432b1db7697058ff5c32" },
};

const SENTINELA = "public.exportar_obrigatorios()";

/** A ida está viva NESTA txn? (o wrapper existe E o md5 dele é o DEPOIS.) */
export async function expobrViva(c: Client): Promise<boolean> {
  const r = await c.query(
    "SELECT to_regprocedure($1) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure($1))) = $2 AS ok",
    [SENTINELA, EXPOBR_MD5[SENTINELA].depois],
  );
  return r.rows[0]?.ok === true;
}

/** As migrations fazem SET LOCAL de 2 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** Aplica a ida DENTRO da txn do teste (pula se já está viva). A guarda md5 do arquivo recusa se outra frente mexeu nas dependências ou nas 2 funções. */
export async function aplicaExpobr(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await expobrViva(c))) {
    try {
      await aplicarArquivo(c, EXPOBR_MIG);
    } finally {
      await zeraTravas(c);
    }
  }
}

/**
 * LIFO: se a ida está viva, aplica o `_down` (DROP das 2 funções). Sem a ida viva é no-op. Nenhum inverso antigo guarda estas funções (são novas);
 * existe para o teste do próprio `_down` e para quem quiser o estado de "antes" (as 2 ausentes).
 */
export async function voltaExpobrSePreciso(c: Client): Promise<void> {
  if (!(await expobrViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, EXPOBR_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
