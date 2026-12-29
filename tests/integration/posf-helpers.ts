/**
 * Pós-F (plano Exportar SLA/tecido/requisito): as migrations NOVAS do plano, aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca `\i`), SÓ na cópia local.
 * Usado pelo gancho `POSF_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira SEM tocar a cópia: ela é a prévia 5190 do dono) e por quem precisar do estado "antes"/"depois".
 * Molde: `expobr-helpers.ts` (aplica/volta/viva) + `exp-trava-volta.ts` (módulo FOLHA: só `pg`, `fs` e `mig-txn`, porque `obrig-helpers` o importa).
 *
 *   • `POSF_FILA` = a ORDEM DE APLICAÇÃO (a do deploy: 999940 → 999950). A volta é a ORDEM INVERSA (LIFO): `voltaPosfSePreciso` desfaz a última VIVA primeiro. A Task 4 acrescenta a 999950 NO FIM da lista.
 *   • Arquivo ausente no disco = no-op (a lista pode citar uma migration que ainda não existe).
 *   • VIVA = o md5 da função-sentinela é o DEPOIS da migration. Nunca pela presença dos gatilhos: o `_down` os deixa (inertes) e só o `_down_drop` os apaga.
 *
 * 999940 (requisito de kanban "Ajustes resolvidos"): redefine `_avaliar_condicoes_kanban_core` e `_corvo_mapa_permissao` POR CIMA da 999600. É a frente MAIS NOVA do banco nessas 2 funções: o `_down` da 999600 e o da 910000
 * RECUSAM com ela viva (e a IDA da 999600 também). `dropObrigSePreciso` (obrig-helpers) chama `voltaPosfSePreciso` ANTES de qualquer outra volta. Ela fica NEUTRA (funções no texto de antes; gatilhos ficam, inertes) até o fim da txn.
 *
 * TRAVAS: a ida e o `_down` fazem `SET LOCAL lock_timeout = '1500ms'` (valem para a txn INTEIRA do teste): `zeraTravas` devolve o normal da suíte (3 s, sem `transaction_timeout`, `check_function_bodies = on`).
 * A ida faz `CREATE TRIGGER` em `modelo_prova_comentarios`: SHARE ROW EXCLUSIVE nela até o fim da txn (2ª conexão que escreve nessa tabela leva 55P03 FALSO só neste gancho; um arquivo por vez, --no-file-parallelism).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export interface PosfEntrada {
  id: string;
  mig: string;
  down: string;
  /** assinatura da função cujo md5 diz se a migration está VIVA, e o md5 do DEPOIS dela */
  sentinela: string;
  md5Depois: string;
}

const SIG_CORE = "public._avaliar_condicoes_kanban_core(uuid,uuid[])";
const SIG_MAPA = "public._corvo_mapa_permissao()";

/** 999940 — requisito de kanban `ajustes_prova_resolvidos`. Os md5 ANTES são os que a 999600 deixou. */
export const POSF_940 = {
  mig: "supabase/migrations/20261231999940_kanban_ajustes_prova_resolvidos.sql",
  down: "supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down.sql",
  downDrop: "supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down_drop.sql",
  tabela: "public.modelo_prova_comentarios",
  gatilhos: ["trg_kanban_fila_ins", "trg_kanban_fila_upd", "trg_kanban_fila_del"] as const,
  sigCore: SIG_CORE,
  sigMapa: SIG_MAPA,
  md5: {
    core: { antes: "bd6b4dcc35ccde8e0d3981f97f341f93", depois: "4cec046d62c3ec08075ca189ed7729e5" },
    mapa: { antes: "e898ff8e56a713f43c57f321d782c492", depois: "9d11060ebcc2a37dfa5e5f76b6d9336a" },
  },
} as const;

/** md5 vivos esperados com a 999940 viva (os DEPOIS dela): usados por `corvo-quem-pode` e `obrig-campos-integracao`. */
export const AV_999940 = POSF_940.md5.core.depois;
export const MAPA_999940 = POSF_940.md5.mapa.depois;

/** ORDEM DE APLICAÇÃO. A Task 4 acrescenta a 999950 aqui, NO FIM. */
export const POSF_FILA: readonly PosfEntrada[] = [
  { id: "999940", mig: POSF_940.mig, down: POSF_940.down, sentinela: SIG_CORE, md5Depois: POSF_940.md5.core.depois },
];

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  ((await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m as string | null | undefined) ?? null;

/** A entrada está viva NESTA txn? (a função-sentinela existe E o md5 dela é o DEPOIS.) */
export async function posfEntradaViva(c: Client, e: PosfEntrada): Promise<boolean> {
  return (await md5De(c, e.sentinela)) === e.md5Depois;
}

/** A 999940 está viva NESTA txn? (o md5 do avaliador do kanban é o DEPOIS dela.) */
export const posfViva = (c: Client): Promise<boolean> => posfEntradaViva(c, POSF_FILA[0]);

/** Quantos dos 3 gatilhos de fila da 999940 existem em `modelo_prova_comentarios` (o `_down` os deixa; só o `_down_drop` os apaga). */
export async function posfGatilhos(c: Client): Promise<number> {
  const r = await c.query(
    "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = $1::regclass AND tgname = ANY ($2::text[]) AND NOT tgisinternal",
    [POSF_940.tabela, [...POSF_940.gatilhos]],
  );
  return r.rows[0].n as number;
}

/** As migrations fazem SET LOCAL de 1 a 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal da suíte. */
export async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica, DENTRO da txn do teste e NA ORDEM, as migrations da fila que existem no disco e ainda não estão vivas. Sem o arquivo = no-op. */
export async function aplicaPosf(c: Client): Promise<void> {
  exigeBancoLocal();
  for (const e of POSF_FILA) {
    if (!existsSync(ROOT + e.mig)) continue;
    if (await posfEntradaViva(c, e)) continue;
    try {
      await aplicarArquivo(c, e.mig);
    } finally {
      await zeraTravas(c);
    }
  }
}

/**
 * LIFO dentro da txn do teste: desfaz (pelo `_down`) as entradas VIVAS, da última para a primeira. Sem o arquivo do `_down` ou sem a migration viva, não faz nada.
 * As funções voltam ao texto de ANTES; os gatilhos da 999940 ficam (inertes). Quem volta a 999600 (ou algo abaixo dela) chama isto ANTES de qualquer outra volta.
 */
export async function voltaPosfSePreciso(c: Client): Promise<void> {
  for (const e of [...POSF_FILA].reverse()) {
    if (!existsSync(ROOT + e.down)) continue;
    if (!(await posfEntradaViva(c, e))) continue;
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, e.down);
    } finally {
      await zeraTravas(c);
    }
  }
}
