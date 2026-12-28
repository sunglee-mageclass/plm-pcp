/**
 * Corvo do Sheet — Fase 2 ("depois desta coluna, pode ir para…"): a migration `20261231460000_corvo_transicoes` aplicada DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i),
 * SÓ na cópia local. Usado pelo gancho `CORVO2_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem precisar do estado "depois"/"antes" num teste.
 * Molde do `loss-helpers.ts`. Plano: docs/superpowers/plans/2026-12-18-corvo-fase-2.md (Task 3).
 *
 * A 460000 redefine `salvar_config_loja` POR CIMA da 400000 (loss_padrao) e cria 2 colunas em `tenant_config`. Por isso ela é uma SUCESSORA registrada em `LOSSG_SUCESSORAS` (lossg-helpers: dono ÚNICO do
 * md5 ANTES/DEPOIS); este arquivo só lê de lá — nunca o contrário:
 *   • `corvo2Viva(c)`            = `salvar_config_loja` está no md5 DEPOIS da 460000 OU no de uma sucessora registrada depois dela (a 993000 dos campos obrigatórios; cadeia `md5LossgSucessor`) — o `_down` deixa as colunas: "a coluna existe" NÃO é o sentinela;
 *   • `aplicaCorvo2(c)`          = aplica NESTA txn a 400000 (pelo helper do loss, se ainda não estiver viva) e depois a 460000 (viva = no-op; a guarda `corvo460_fn` recusa texto estranho);
 *   • `voltaCorvo2SePreciso(c)`  = desfaz NESTA txn a 460000 (`_down`) se estiver viva — as colunas FICAM (inertes). LIFO: ANTES dela saem as sucessoras registradas depois (a 993000, pelo `_down` dela; `voltaSucessorasDoCorvo2SePreciso`), e sempre ANTES de desfazer a 400000;
 *   • `semColunasCorvo2(c)`       = `voltaCorvo2SePreciso` + o `_down_drop` (com a GUC de confirmação): o estado "antes" SEM as colunas (DDL na txn do teste, só cópia local);
 *   • `md5Corvo2Sucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de `salvar_config_loja` aceita também o DEPOIS da 400000 e o DEPOIS da 460000.
 * ⚠️ O gancho faz ALTER TABLE em `tenant_config`: AccessExclusive nela até o fim da txn (teste com 2ª conexão em tenant_config, ou que meça os locks do PRÓPRIO apply, leva 55P03/lock a mais SÓ neste
 * gancho — mesma classe do `LOSSG_TXN`/`MOD_TXN`). Gancho ligado = rodar UM arquivo por vez, com `--no-file-parallelism`, e nada amplo.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { LOSSG_SUCESSORAS, aplicaLossg, lossgSucessoras, md5LossgSucessor } from "./lossg-helpers";
import { sem999600 } from "./obrig-helpers";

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

/**
 * A 460000 está viva NESTA txn? O texto de `salvar_config_loja` é o DEPOIS dela OU o de uma sucessora registrada por cima (a 993000, dos campos obrigatórios): a cadeia `md5LossgSucessor` a partir do DEPOIS da 460000.
 * (Sem a cadeia, com a 993000 viva a 460000 passaria por "não viva": `aplicaCorvo2` a reaplicaria e a guarda `corvo460_fn` recusaria; e a volta seria PULADA.)
 */
export async function corvo2Viva(c: Client): Promise<boolean> {
  return md5LossgSucessor(SIG_SALVAR_CONFIG_LOJA, CORVO2_MD5_DEPOIS).includes((await md5SalvarConfigLoja(c)) ?? "");
}

/** O texto de `salvar_config_loja` é EXATAMENTE o DEPOIS da 460000 (nenhuma sucessora por cima)? */
export async function corvo2VivaExato(c: Client): Promise<boolean> {
  return (await md5SalvarConfigLoja(c)) === CORVO2_MD5_DEPOIS;
}

/**
 * Desfaz NESTA txn, em LIFO, as sucessoras registradas DEPOIS da 460000 que redefinem `salvar_config_loja` e estão vivas (a 993000, a 999500 e a 999700, pelo `_down` de cada uma). A `700000` (Explosão) e as de outras
 * funções NÃO saem aqui: só mexem em outras funções. Ao sair, `salvar_config_loja` volta ao texto EXATO da 460000. No-op sem sucessora viva.
 * ⚠️ A 999600 (as 4 condições da Integração) NÃO redefine `salvar_config_loja` e por isso não está na lista acima, mas fica POR CIMA da 999500: o `_down` da 999500 recusa (`obrig9995_down`, texto de
 * `_obrig_colunas_efetivas` de depois da 999600) enquanto ela estiver viva. Ela sai ANTES de tudo (LIFO), pelo mesmo `sem999600` que as outras suítes `obrig-*` usam; no-op se não está viva.
 */
export async function voltaSucessorasDoCorvo2SePreciso(c: Client): Promise<void> {
  await sem999600(c);
  const lista = lossgSucessoras();
  const i = lista.findIndex((s) => s.id === "460000");
  const depois = i < 0 ? [] : lista.slice(i + 1).filter((s) => s.MD5[SIG_SALVAR_CONFIG_LOJA]);
  for (const s of depois.reverse()) {
    if ((await md5SalvarConfigLoja(c)) !== s.MD5[SIG_SALVAR_CONFIG_LOJA].depois) continue; // só o texto DELA (a anterior da cadeia sai no passo seguinte do laço)
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, s.arq.down);
    } finally {
      await zeraTravas(c);
    }
  }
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

/** Desfaz a 460000 NESTA txn se estiver viva (LIFO: antes dela, as sucessoras registradas depois; antes de qualquer `_down` da 400000). As colunas e o dado FICAM. */
export async function voltaCorvo2SePreciso(c: Client): Promise<void> {
  if (!(await corvo2Viva(c))) return;
  await voltaSucessorasDoCorvo2SePreciso(c);
  if (!(await corvo2VivaExato(c))) return; // nada por cima e a 460000 não é o texto vivo (ex.: só a 400000)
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
