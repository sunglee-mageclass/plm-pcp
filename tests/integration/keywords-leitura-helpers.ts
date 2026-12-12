/**
 * Keywords por produto, Task 2 (20261217110000): a LEITURA redefine `_integracao_retrato_core` (por cima da R8a 20261103190000) e
 * `_exportar_produtos_core` (por cima de 20261216170000). Esta frente fica POR CIMA de tudo na cadeia LIFO: quem volta a R8a (ou
 * qualquer release anterior que confira o texto do retrato) dentro da txn do teste tira esta leitura ANTES
 * (`voltaKeywordsLeituraSePreciso`, chamado no topo de `voltaUrgb`/`voltaUrgbSePreciso`/`dropUrgbSePreciso`), e as suites antigas
 * que pinam o md5 do retrato aceitam o "depois" daqui como SUCESSOR da R8a (`md5UrgbSucessor`).
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaSlmSePreciso } from "./slm-helpers"; // Status/Lacrado/Molde (20261230110000) redefine o core/_relatorio_dim_sql por cima: sai antes (LIFO)

export const KW2_DOWN = "supabase/rollback/20261217110000_keywords_produto_leitura_down.sql";
export const KW2_RETRATO_DEPOIS = "3c04a2396323e078ff681acc55a25776"; // _integracao_retrato_core com keywords efetivas por produto
export const KW2_CORE_DEPOIS = "cb54180591ac8be4ae6657d42aa79193"; // _exportar_produtos_core com keywords efetivas + _keywords_proprio
// Equipe dinamica T4 (20261219120000): redefine `_exportar_produtos_core` (data_piloto da filha) POR CIMA da leitura de keywords e o
// `_relatorio_dim_sql` (eixo modelista da filha). Sai ANTES do KW2_DOWN (que so aceita o core "depois" das keywords).
export const EQUIPE_LEITURA_DOWN = "supabase/rollback/20261219120000_relatorio_export_colaboradores_down.sql";
export const EQUIPE_LEITURA_CORE_DEPOIS = "63a08c7b0091cf4fba5feee7901abdee"; // _exportar_produtos_core com data_piloto da filha
// Agrupar por conjunto + coluna "Preco do conjunto" (20261219160000, frente preco compartilhado do conjunto T4): redefine `_exportar_produtos_core` (agora 8 args)
// e `exportar_produtos` (agora 7 args) POR CIMA da coluna Versao. Sai ANTES da Versao na cadeia LIFO (o _down devolve 7/6 args com o texto 9184788f).
export const CONJUNTO_EXPORT_DOWN = "supabase/rollback/20261219160000_exportar_agrupar_conjunto_down.sql";
export const CONJUNTO_EXPORT_CORE_DEPOIS = "8fc2d7afbef22cd61937c945b1546c75"; // _exportar_produtos_core (8 args) com agrupar + preco_conjunto
// Coluna Versao (20261219130000): redefine `_exportar_produtos_core` (WHEN 'versao') POR CIMA da Equipe T4.
// Sai ANTES da Equipe na cadeia LIFO (que so aceita o core "depois" das keywords, apos tirar a Versao).
export const VERSAO_DOWN = "supabase/rollback/20261219130000_export_coluna_versao_down.sql";
export const VERSAO_CORE_DEPOIS = "9184788f33a17e15c6e97d69476f56a2"; // _exportar_produtos_core com a coluna versao
const R8A_RETRATO_DEPOIS = "2635e1833654111858a301f7ef06ccf1"; // _integracao_retrato_core da R8a (o "antes" desta leitura)

const SIG_RETRATO = "public._integracao_retrato_core(uuid,text[],jsonb)";
const SIG_CORE = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";
const SIG_CORE8 = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)";

async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0].m as string | null;
}

/** Sucessor do retrato da R8a: o "depois" desta leitura (acrescentado so quando a cadeia chegou na R8a). */
export function md5KeywordsLeituraSucessor(sig: string, cadeia: string[]): string[] {
  const k = sig.replace(/^public\./, "");
  return k === "_integracao_retrato_core(uuid,text[],jsonb)" && cadeia.includes(R8A_RETRATO_DEPOIS) ? [KW2_RETRATO_DEPOIS] : [];
}

/** LIFO: tira a leitura de keywords (so o que esta presente; idempotente; dentro da txn do teste, so na copia local). */
/** LIFO: tira a Equipe dinamica T4 (leitura da filha no Export/Relatorio) se estiver viva; idempotente, so na copia local. */
export async function voltaEquipeLeituraSePreciso(c: Client): Promise<void> {
  await voltaSlmSePreciso(c); // LIFO: o Status/Lacrado/Molde (o mais novo) sai antes do _down da Equipe (que fixa o md5 do _relatorio_dim_sql)
  await voltaVersaoLeituraSePreciso(c); // a coluna Versao (por cima da Equipe) sai antes
  if ((await md5De(c, SIG_CORE)) !== EQUIPE_LEITURA_CORE_DEPOIS) return;
  exigeBancoLocal();
  const lt = (await c.query("SELECT current_setting('lock_timeout') AS v")).rows[0].v as string;
  await aplicarArquivo(c, EQUIPE_LEITURA_DOWN);
  await c.query("SELECT set_config('lock_timeout', $1, true)", [lt]);
}

/** LIFO: tira o agrupar-por-conjunto do Export (core 8 args / wrapper 7 args -> 7/6 args) se estiver vivo; idempotente, so na copia local. */
export async function voltaConjuntoExportSePreciso(c: Client): Promise<void> {
  if ((await md5De(c, SIG_CORE8)) !== CONJUNTO_EXPORT_CORE_DEPOIS) return;
  exigeBancoLocal();
  const lt = (await c.query("SELECT current_setting('lock_timeout') AS v")).rows[0].v as string;
  await aplicarArquivo(c, CONJUNTO_EXPORT_DOWN);
  await c.query("SELECT set_config('lock_timeout', $1, true)", [lt]);
}

/** LIFO: tira a coluna Versao do Export (leitura) se estiver viva; idempotente, so na copia local. */
export async function voltaVersaoLeituraSePreciso(c: Client): Promise<void> {
  await voltaConjuntoExportSePreciso(c); // o agrupar-por-conjunto (por cima da Versao) sai antes
  if ((await md5De(c, SIG_CORE)) !== VERSAO_CORE_DEPOIS) return;
  exigeBancoLocal();
  const lt = (await c.query("SELECT current_setting('lock_timeout') AS v")).rows[0].v as string;
  await aplicarArquivo(c, VERSAO_DOWN);
  await c.query("SELECT set_config('lock_timeout', $1, true)", [lt]);
}

/** LIFO: tira a leitura de keywords (so o que esta presente; idempotente; dentro da txn do teste, so na copia local). */
export async function voltaKeywordsLeituraSePreciso(c: Client): Promise<void> {
  await voltaEquipeLeituraSePreciso(c); // a Equipe dinamica T4 (por cima das keywords) sai antes
  const viva = (await md5De(c, SIG_RETRATO)) === KW2_RETRATO_DEPOIS || (await md5De(c, SIG_CORE)) === KW2_CORE_DEPOIS;
  if (!viva) return;
  exigeBancoLocal();
  const lt = (await c.query("SELECT current_setting('lock_timeout') AS v")).rows[0].v as string;
  await aplicarArquivo(c, KW2_DOWN);
  await c.query("SELECT set_config('lock_timeout', $1, true)", [lt]);
}
