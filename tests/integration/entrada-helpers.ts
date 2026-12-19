/**
 * OC Tecido › campo "Entrada" (migration `20261231250000_oc_tecido_entrada`: 6 colunas em `ocs_tecido`, `_salvar_oc_tecido_core` regenerado e a RPC de leitura
 * `opcoes_entrada_oc_tecido()`; e, depois, a `20261231260000_exportar_tecido_entrada`: `_exportar_tecidos_core` com as 5 colunas de Entrada nas linhas de pedido)
 * aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `ENTRADA_TXN=1` de `db.ts` (ensaio do estado
 * "depois" na suíte inteira sem tocar a cópia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `slm-helpers.ts`/`histq-helpers.ts`.
 *
 * SENTINELA "viva" = o md5 do `_salvar_oc_tecido_core` (e, para a 260000, o do `_exportar_tecidos_core`) é o DEPOIS — NÃO "as colunas existem": o `_down` NEUTRO
 * deixa as 6 colunas, o índice, a FK e os dados, então "a coluna existe" seguiria verdadeiro depois dele.
 *
 * ARQUIVO AUSENTE = NO-OP: a 260000 é opcional por `existsSync` (árvore sem o arquivo): sem ela `aplicaEntrada(c, "260000")` aplica só a 250000. Com o arquivo (T2), `ENTRADA_EXP_MD5_DEPOIS` é o md5 do
 * core do Exportar que ela deixa vivo (importado também por `tecmes-helpers.ts`, que passa a reconhecer esse texto como "cadeia viva" e a desfazê-lo ANTES de tudo, LIFO).
 * NÃO importa `tecmes-helpers.ts` (R13): `aplicaEntrada(c, "260000")` PRESUME o core do Exportar em `dd8baaa5` (= a 20261231112000 viva, o estado da cópia hoje; no `db.ts` o gancho
 * `TECAJ_TXN` roda ANTES do `ENTRADA_TXN`) e a guarda da 260000 recusa (`entrada_exp_dep:`) se não estiver. O `tecmes-helpers.ts` é que importa daqui.
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'` e `SET LOCAL lock_timeout = '1500ms'` — valem para a txn INTEIRA do teste e vazariam para o
 * resto dele. Por isso `aplicaEntrada`/`voltaEntradaSePreciso` terminam zerando o timeout de transação, devolvendo o `lock_timeout` de 3 s da suíte e religando a checagem de corpo.
 * ⚠️ A ida (ADD COLUMN + FK + índice) toma AccessExclusive em `ocs_tecido` e ShareRowExclusive em `colecoes` ATÉ O FIM da txn: com `ENTRADA_TXN=1`, teste que abre 2ª conexão tocando
 * `ocs_tecido` leva 55P03 FALSO só nesse modo (mesma classe documentada do `SLM_TXN`/`MOD_TXN`) — compare por NOME contra a base. A 260000 só mexe no catálogo (1 CREATE OR REPLACE).
 *
 * LIFO — a ida redefine o core e CRIA a RPC de leitura (que chama o helper do rótulo da coleção). Com ela viva RECUSAM (P0001, nada muda): `20261107100000_cq_tecido_no_salvar_oc_down`
 * (guarda o md5 `c2235ef6` do core) e `20261103120000_mod_kanban_colecao_down_drop` (varre o `prosrc` atrás do helper do rótulo); com a 260000 viva, `20261231112000_exportar_tecido_mes_ajustes_down`
 * (guarda `dd8baaa5`). Chame `voltaEntradaSePreciso` ANTES de aplicá-los.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export const ENTRADA_MIG = "supabase/migrations/20261231250000_oc_tecido_entrada.sql";
export const ENTRADA_DOWN = "supabase/rollback/20261231250000_oc_tecido_entrada_down.sql";
export const ENTRADA_DOWN_DROP = "supabase/rollback/20261231250000_oc_tecido_entrada_down_drop.sql";
/** A 260000 (Exportar › Tecido: 5 colunas de Entrada nas linhas de pedido; T2): opcional por `existsSync` (árvore sem o arquivo). */
export const ENTRADA_EXP_MIG = "supabase/migrations/20261231260000_exportar_tecido_entrada.sql";
export const ENTRADA_EXP_DOWN = "supabase/rollback/20261231260000_exportar_tecido_entrada_down.sql";

export const ENTRADA_SIG_CORE = "public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)";
export const ENTRADA_SIG_OPCOES = "public.opcoes_entrada_oc_tecido()";
export const ENTRADA_SIG_EXP = "public._exportar_tecidos_core(uuid,text,text[],text[],integer)";

/** ACL esperada: o core só do service_role; a RPC de leitura authenticated + service_role (a ida/volta preservam: CREATE OR REPLACE mantém `proacl`). */
export const ENTRADA_ACL_CORE = "{postgres=X/postgres,service_role=X/postgres}";
export const ENTRADA_ACL_OPCOES = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}";

/** As 6 colunas novas de `ocs_tecido` (NULL, sem default) e seus tipos. */
export const ENTRADA_COLUNAS: Record<string, string> = {
  entrada: "text",
  entrada_colecao_id: "uuid",
  entrada_colecao: "text",
  entrada_subcolecao: "text",
  entrada_mes: "smallint",
  entrada_ano: "text",
};
export const ENTRADA_CHK = "ocs_tecido_entrada_mes_chk";
export const ENTRADA_FKEY = "ocs_tecido_entrada_colecao_id_fkey";
export const ENTRADA_IDX = "idx_ocs_tecido_entrada_colecao";

/**
 * md5(pg_get_functiondef): `core` = `_salvar_oc_tecido_core` ANTES (= produção pós-61º = DEPOIS da `20261107100000`; o `_down` o devolve) e DEPOIS da 250000; `opcoes` = a RPC nova;
 * `exp` = `_exportar_tecidos_core` ANTES (= DEPOIS da `20261231112000`) e DEPOIS da 260000. Gerados por `.superpowers/sdd/2026-12-16-oc-tecido-entrada/mig/gen_entrada.py` (`core`/`opcoes`) e
 * `gen_entrada_exp.py` (`exp`) em `md5_entrada.json`; conferidos em `entrada-oc.test.ts` / `entrada-exportar.test.ts`.
 */
export const ENTRADA_EXP_MD5_ANTES = "dd8baaa59a0e160195372b1447d6e2f4";
export const ENTRADA_EXP_MD5_DEPOIS = "0d5b68e68c586590ec1500196d2117f4";
export const ENTRADA_MD5 = {
  core: { antes: "c2235ef685c27dfa21aea5dd0de8684a", depois: "f16794002460b3229e41bbb47c9e765a" },
  opcoes: { depois: "b3636c3f6a6c4e365f5d5ecf015e430e" },
  exp: { antes: ENTRADA_EXP_MD5_ANTES, depois: ENTRADA_EXP_MD5_DEPOIS },
} as const;

/** As 5 dependências (md5 completo) que a guarda da 250000 confere e nenhuma função desta frente toca. */
export const ENTRADA_DEPS: Record<string, string> = {
  "public.salvar_oc_tecido(uuid,jsonb,jsonb,integer,jsonb)": "7febb57d57abb6b48f2d779af7050cb8",
  "public._modelo_colecao_rotulo(uuid,uuid,text)": "e9220bc3a67b82ddcd768b8ad5a81a46",
  "public._import_nome_norm(text)": "1b9ea6b6754ef298c9bd7d2c24039ae8",
  "public.fn_audit()": "63e5855f24d17914aef609e35ffc499b",
  "public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])": "273ac83855fb291247738e4db20e1bfe",
};

const temExp = () => existsSync(ROOT + ENTRADA_EXP_MIG);

async function md5De(c: Client, sig: string): Promise<string | null> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig]);
  return r.rows[0]?.m ?? null;
}

/** A 250000 está viva NESTA txn? (md5 do core no DEPOIS.) */
export async function entradaViva(c: Client): Promise<boolean> {
  return (await md5De(c, ENTRADA_SIG_CORE)) === ENTRADA_MD5.core.depois;
}

/** A 260000 está viva NESTA txn? (md5 do core do Exportar no DEPOIS.) */
export async function entradaExpViva(c: Client): Promise<boolean> {
  return (await md5De(c, ENTRADA_SIG_EXP)) === ENTRADA_MD5.exp.depois;
}

/**
 * Pino ANTIGO do md5 de uma das funções desta frente aceita o texto por cima (regra da casa `md5…Sucessor`): um pino igual ao ANTES (`c2235ef6` do core = produção; `dd8baaa5` do core do
 * Exportar) também aceita o DEPOIS. Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`. (Hoje nenhum teste pina o `c2235ef6`; vale para os que vierem.)
 */
export function md5EntradaSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  if (chave === ENTRADA_SIG_CORE && pinado === ENTRADA_MD5.core.antes) return [pinado, ENTRADA_MD5.core.depois];
  if (chave === ENTRADA_SIG_EXP && pinado === ENTRADA_MD5.exp.antes) return [pinado, ENTRADA_MD5.exp.depois];
  return [pinado];
}

/** As migrations fazem SET LOCAL de configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Sob `AUDG_TXN=1` a 620000 já trocou o `fn_audit`, e a guarda da 250000 confere o md5 ANTIGO (63e5855f): desfaz a auditoria NESTA txn antes de reaplicar a 250000 (LIFO, como em produção). No-op sem o gancho. */
export async function voltaAuditoriaSeGancho(c: Client): Promise<void> {
  if (!process.env.AUDG_TXN) return;
  const { voltaAudgSePreciso } = await import("./audg-helpers");
  await voltaAudgSePreciso(c);
}

/**
 * Aplica a ida DENTRO da txn do teste: a 250000 (pula se já viva) e, com `ate = "260000"` (padrão) e o arquivo da 260000 existindo (T2), a 260000 (pula se já viva). A guarda md5 de cada
 * arquivo recusa se outra frente mexeu nas funções. `ate = "250000"` aplica só a 250000.
 */
export async function aplicaEntrada(c: Client, ate: "250000" | "260000" = "260000"): Promise<void> {
  exigeBancoLocal();
  try {
    if (!(await entradaViva(c))) {
      await voltaAuditoriaSeGancho(c);
      await aplicarArquivo(c, ENTRADA_MIG);
    }
    if (ate === "260000" && temExp() && !(await entradaExpViva(c))) await aplicarArquivo(c, ENTRADA_EXP_MIG);
  } finally {
    await zeraTravas(c);
  }
}

/** LIFO (1º passo): se a 260000 está viva, aplica o `_down` dela (o core do Exportar volta a `dd8baaa5`). Sem a 260000 viva é no-op. */
export async function voltaEntradaExportSePreciso(c: Client): Promise<void> {
  if (!(await entradaExpViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, ENTRADA_EXP_DOWN);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * LIFO: desfaz a 260000 (se viva) e depois a 250000 (se viva, pelo `_down` NEUTRO: o core volta a `c2235ef6`, a RPC de leitura some; as colunas e os dados FICAM). Chamar ANTES de
 * aplicar/voltar frentes antigas que fixam o md5 do core ou varrem o `prosrc` atrás do helper do rótulo (`20261107100000_cq_tecido_no_salvar_oc_down`,
 * `20261103120000_mod_kanban_colecao_down_drop`, `20261231112000_exportar_tecido_mes_ajustes_down`). Sem a ida viva é no-op.
 */
export async function voltaEntradaSePreciso(c: Client): Promise<void> {
  await voltaEntradaExportSePreciso(c);
  if (!(await entradaViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, ENTRADA_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
