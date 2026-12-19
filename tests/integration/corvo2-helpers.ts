/**
 * Corvo do Sheet — Fase 2 ("depois desta coluna, pode ir para…"): a migration `20261231460000_corvo_transicoes` aplicada DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i),
 * SÓ na cópia local. Usado pelo gancho `CORVO2_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem precisar do estado "depois"/"antes" num teste.
 * Molde do `loss-helpers.ts`. Plano: docs/superpowers/plans/2026-12-18-corvo-fase-2.md (Task 3).
 *
 * A 460000 redefine `salvar_config_loja` POR CIMA da 400000 (loss_padrao) e cria 2 colunas em `tenant_config`. Por isso ela é uma SUCESSORA registrada em `LOSSG_SUCESSORAS` (lossg-helpers: dono ÚNICO do
 * md5 ANTES/DEPOIS); este arquivo só lê de lá — nunca o contrário:
 *   • `corvo2Viva(c)`            = `salvar_config_loja` está no md5 DEPOIS da 460000 (o `_down` deixa as colunas: "a coluna existe" NÃO é o sentinela);
 *   • `aplicaCorvo2(c)`          = aplica NESTA txn a 400000 (pelo helper do loss, se ainda não estiver viva) e depois a 460000 (viva = no-op; a guarda `corvo460_fn` recusa texto estranho);
 *   • `voltaCorvo2SePreciso(c)`  = desfaz NESTA txn a 460000 (`_down`) se estiver viva — as colunas FICAM (inertes). LIFO: sempre ANTES de desfazer a 400000;
 *   • `semColunasCorvo2(c)`       = `voltaCorvo2SePreciso` + o `_down_drop` (com a GUC de confirmação): o estado "antes" SEM as colunas (DDL na txn do teste, só cópia local);
 *   • `md5Corvo2Sucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de `salvar_config_loja` aceita também o DEPOIS da 400000 e o DEPOIS da 460000.
 * ⚠️ O gancho faz ALTER TABLE em `tenant_config`: AccessExclusive nela até o fim da txn (teste com 2ª conexão em tenant_config, ou que meça os locks do PRÓPRIO apply, leva 55P03/lock a mais SÓ neste
 * gancho — mesma classe do `LOSSG_TXN`/`MOD_TXN`). Gancho ligado = rodar UM arquivo por vez, com `--no-file-parallelism`, e nada amplo.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { LOSSG_SUCESSORAS, aplicaLossg, md5LossgSucessor } from "./lossg-helpers";

export const SIG_SALVAR_CONFIG_LOJA = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
export const CORVO2_COLUNAS = ["kanban_transicoes", "revenda_kanban_transicoes"] as const;
export const CORVO2_CHECKS = ["tenant_config_kanban_transicoes_chk", "tenant_config_revenda_kanban_transicoes_chk"] as const;

const REG = LOSSG_SUCESSORAS.find((s) => s.id === "460000");
if (!REG) throw new Error("corvo2-helpers: a 460000 não está registrada em LOSSG_SUCESSORAS (lossg-helpers.ts)");
export const CORVO2_ARQ = REG.arq;
export const CORVO2_MD5_ANTES = REG.MD5[SIG_SALVAR_CONFIG_LOJA].antes!; // = o DEPOIS da 400000
export const CORVO2_MD5_DEPOIS = REG.MD5[SIG_SALVAR_CONFIG_LOJA].depois;
export const CORVO2_DROP_GUC = REG.dropGuc!;

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do loss-helpers/lossg-helpers). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

export const md5SalvarConfigLoja = async (c: Client): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_SALVAR_CONFIG_LOJA])).rows[0]?.m ?? null;

/** A 460000 está viva NESTA txn? (o texto de `salvar_config_loja` é o DEPOIS dela). */
export async function corvo2Viva(c: Client): Promise<boolean> {
  return (await md5SalvarConfigLoja(c)) === CORVO2_MD5_DEPOIS;
}

/** Aplica a 400000 (pelo helper do loss, se preciso) e a 460000 NESTA txn. No-op se a 460000 já está viva. */
export async function aplicaCorvo2(c: Client): Promise<void> {
  exigeBancoLocal();
  if (await corvo2Viva(c)) return;
  await aplicaLossg(c, "400000"); // só a 400000: `ate` < último bloco = o helper não aplica sucessoras
  try {
    await aplicarArquivo(c, CORVO2_ARQ.mig);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz a 460000 NESTA txn se estiver viva (LIFO: antes de qualquer `_down` da 400000). As colunas e o dado FICAM. */
export async function voltaCorvo2SePreciso(c: Client): Promise<void> {
  if (!(await corvo2Viva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, CORVO2_ARQ.down);
  } finally {
    await zeraTravas(c);
  }
}

/** `voltaCorvo2SePreciso` + o `_down_drop` da 460000 (GUC de confirmação): o estado "antes" SEM as 2 colunas e SEM os CHECK. DDL na txn do teste — só na cópia local. */
export async function semColunasCorvo2(c: Client): Promise<void> {
  await voltaCorvo2SePreciso(c);
  exigeBancoLocal();
  await c.query("SELECT set_config($1, 'sim', true)", [CORVO2_DROP_GUC]);
  try {
    await aplicarArquivo(c, CORVO2_ARQ.drop!);
  } finally {
    await c.query("SELECT set_config($1, '', true)", [CORVO2_DROP_GUC]);
    await zeraTravas(c);
  }
}

/** Regra da casa `md5…Sucessor`: pino ANTIGO do md5 de `salvar_config_loja` aceita também o DEPOIS da 400000 e o da 460000 (cadeia). Aceita a assinatura com ou sem `public.`. */
export function md5Corvo2Sucessor(sig: string, pinado: string): string[] {
  return md5LossgSucessor(sig, pinado);
}
