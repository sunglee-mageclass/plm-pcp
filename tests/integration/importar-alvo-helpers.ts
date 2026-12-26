// Cadeia LIFO dos testes: a migration 20261218100000_importar_produto_modelo_alvo (Importar dados - duplicatas, Task 1) fica POR CIMA de
// tudo que redefine importar_produto_linha/importar_modelo_linha (S3d, R2 `175000`, 20261207100000...). Quem aplica/volta um bloco
// anterior DENTRO da txn tira esta frente PRIMEIRO (voltaModSePreciso/voltaMod chamam isto antes de qualquer outra volta) - senao
// as guardas por md5 dos blocos antigos nao acham a assinatura de 2/3 args (DROP + CREATE com assinatura nova).
import { readFileSync } from "node:fs";
import type { Client } from "pg";
import { aplicarArquivo } from "./mig-txn";
import { OBRIG_5B, OBRIG_5B_DOWN } from "./obrig-5b-md5";
import { desfazE2SePreciso, MD5_720_DEPOIS } from "./e2-grade-helpers";

// Fase B (20261219100000_importar_campos_produto_modelo): mesma assinatura, texto novo POR CIMA da 20261218100000. LIFO: sai ANTES dela.
// Ja foi aplicada em producao e na copia local ANTES do Fechamento (20261221170000 -> produto 93b5aab5) e da E1 grade (20261231140000 -> modelo 368d278e).
export const IMPORTAR_CAMPOS_MIG = "supabase/migrations/20261219100000_importar_campos_produto_modelo.sql";
export const IMPORTAR_CAMPOS_DOWN = "supabase/rollback/20261219100000_importar_campos_produto_modelo_down.sql";
export const IMPORTAR_CAMPOS_MD5 = {
  produto: "f9519d83ec575b857dd41e63cd5a81f2",
  modelo: "11f11d747f9062fa5b6c44e5d4a6b34c",
} as const;
/** Sucessores vivos apos a 20261219100000 (Fechamento 20261221170000 no produto; E1 grade 20261231140000 no modelo). */
export const IMPORTAR_CAMPOS_SUCESSOR = {
  produto: "93b5aab53b2761f38d888a66517218f0",
  modelo: "368d278e7baa9601c468095f742cf357",
} as const;
/**
 * Campos obrigatorios (Deploy E, Task 5B, 20261231997500): fica POR CIMA de tudo (o produto/modelo vivos passam a ser o DEPOIS dela). LIFO: sai PRIMEIRO. Quem pina o texto vivo aceita estes md5 como
 * sucessores e chama `volta5BSePreciso` antes de qualquer volta das migrations de baixo (as guardas delas so aceitam o texto de cada uma).
 */
export const IMPORTAR_5B_DEPOIS = {
  produto: OBRIG_5B.importar_produto_linha.depois,
  modelo: OBRIG_5B.importar_modelo_linha.depois,
} as const;
/**
 * E2 grade PA/PI (Deploy E parte d, 20261231999720): redefine `importar_produto_linha` (ramo complementar) POR CIMA da 997500. So o produto (a 720 nao mexe em `importar_modelo_linha`).
 * Quem pina o texto vivo aceita este md5 como sucessor; `volta5BSePreciso` desfaz a 720 (pelo `_down`) antes da 997500 (LIFO).
 */
export const IMPORTAR_720_DEPOIS = { produto: MD5_720_DEPOIS[OBRIG_5B.importar_produto_linha.sig] } as const;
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

/** Apenas dentro de txn revertida de teste: leva produto/modelo dos sucessores (Fechamento 93b5aab5 / E1 368d278e) ao texto exato
 *  do DEPOIS da 20261219100000 (f9519d83 / 11f11d74) para exercitar o round-trip historico sem precisar desmontar 64o/Deploy A. */
export async function baixarSucessoresCamposNaTxn(c: Client): Promise<void> {
  const sql = readFileSync(IMPORTAR_CAMPOS_MIG, "utf8");
  const mP = sql.match(/CREATE OR REPLACE FUNCTION public\.importar_produto_linha[\s\S]*?END \$function\$;/);
  const mM = sql.match(/CREATE OR REPLACE FUNCTION public\.importar_modelo_linha[\s\S]*?END \$function\$;/);
  if (!mP || !mM) throw new Error("Nao encontrou CREATE OR REPLACE em " + IMPORTAR_CAMPOS_MIG);
  await c.query(mP[0]);
  await c.query(mM[0]);
}

/** Se a 997500 (Task 5B) esta viva nas 2 funcoes de Importar (texto = o DEPOIS dela), aplica o `_down` dela (devolve o sucessor Fechamento/E1). Idempotente. */
export async function volta5BSePreciso(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // LIFO: a 999720 (Deploy E parte d) fica por cima da 997500 em `importar_produto_linha`; no-op sem ela
  const m = async (sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
  const vivaP = (await m(OBRIG_5B.importar_produto_linha.sig)) === IMPORTAR_5B_DEPOIS.produto;
  const vivaM = (await m(OBRIG_5B.importar_modelo_linha.sig)) === IMPORTAR_5B_DEPOIS.modelo;
  const vivaI = (await m(OBRIG_5B.integracao_salvar.sig)) === OBRIG_5B.integracao_salvar.depois;
  if (vivaP || vivaM || vivaI) await aplicarArquivo(c, OBRIG_5B_DOWN);
}

/** Se a ida desta frente esta viva na txn, aplica o `_down` (DROP das novas + CREATE das antigas). Idempotente.
 *  LIFO: a 997500 (Task 5B) sai primeiro, depois a Fase B (20261219100000, por cima), depois a 20261218100000. */
export async function voltaImportarAlvoSePreciso(c: Client): Promise<void> {
  await volta5BSePreciso(c);
  if (!(await importarAlvoViva(c))) return;
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SENTINELA]);
  if (r.rows[0]?.m === IMPORTAR_CAMPOS_SUCESSOR.produto) await baixarSucessoresCamposNaTxn(c);
  if (await importarCamposViva(c)) await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN);
  await aplicarArquivo(c, IMPORTAR_ALVO_DOWN);
}
