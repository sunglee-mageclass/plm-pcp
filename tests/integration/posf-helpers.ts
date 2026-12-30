/**
 * Pós-F (plano Exportar SLA/tecido/requisito): as migrations NOVAS do plano, aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca `\i`), SÓ na cópia local.
 * Usado pelo gancho `POSF_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira SEM tocar a cópia: ela é a prévia 5190 do dono) e por quem precisar do estado "antes"/"depois".
 * Molde: `expobr-helpers.ts` (aplica/volta/viva) + `exp-trava-volta.ts` (módulo FOLHA: só `pg`, `fs` e `mig-txn`, porque `obrig-helpers` o importa).
 *
 *   • `POSF_FILA` = a ORDEM DE APLICAÇÃO (a do deploy: 999940 → 999950). A volta é a ORDEM INVERSA (LIFO): `voltaPosfSePreciso` desfaz a última VIVA primeiro (a 999950, depois a 999940).
 *   • Arquivo ausente no disco = no-op (a lista pode citar uma migration que ainda não existe).
 *   • VIVA = o md5 de TODAS as funções que a migration redefine é o DEPOIS dela (a 999940: o avaliador E o mapa do corvo). Só uma das duas no DEPOIS = ESTADO MISTO: `posfEntradaViva` LANÇA um erro claro
 *     (nunca adivinha). Nunca pela presença dos gatilhos: o `_down` os deixa no lugar e só o `_down_drop` os apaga.
 *
 * 999940 (requisito de kanban "Ajustes resolvidos"): redefine `_avaliar_condicoes_kanban_core` e `_corvo_mapa_permissao` POR CIMA da 999600. É a frente MAIS NOVA do banco nessas 2 funções: o `_down` da 999600 e o da 910000
 * RECUSAM com ela viva (e a IDA da 999600 também). `dropObrigSePreciso` (obrig-helpers) e `voltaSucessorasSePreciso` (lossg-helpers) chamam `voltaPosfSePreciso` ANTES de qualquer outra volta, mas só quando a volta TOCA a 999600. Ela fica NEUTRA (funções no texto de antes; os 4 gatilhos ficam no lugar) até o fim da txn.
 *
 * 999950 (RPC `exportar_sla_etapas`, Exportar › nível "SLA por etapa"): 2 funções NOVAS (wrapper + `_core`), só catálogo, SEM dependência da 999940 e sem trava de tabela. VIVA = o md5 do wrapper E o do `_core` são o DEPOIS dela
 * (função nova: o estado de antes é a AUSÊNCIA das duas; uma só existindo = estado misto, erro claro). O `_down` dela só apaga as 2 funções.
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
  /** as OUTRAS funções que a migration redefine (assinatura → md5 do DEPOIS): viva = a sentinela E todas elas no DEPOIS; algumas sim e outras não = estado misto (erro) */
  outras?: Readonly<Record<string, string>>;
  /** GUC que o `_down` da migration exige (valor `sim`) quando alguma loja usa o requisito: o roteiro do freio o confirma; os helpers de volta o põem só em volta do `_down` (nesta txn) e o devolvem ao que era */
  confirmaDown?: string;
}

const SIG_CORE = "public._avaliar_condicoes_kanban_core(uuid,uuid[])";
const SIG_MAPA = "public._corvo_mapa_permissao()";

/** 999940 — requisito de kanban `ajustes_prova_resolvidos`. Os md5 ANTES são os que a 999600 deixou. */
export const POSF_940 = {
  mig: "supabase/migrations/20261231999940_kanban_ajustes_prova_resolvidos.sql",
  down: "supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down.sql",
  downDrop: "supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down_drop.sql",
  tabela: "public.modelo_prova_comentarios",
  /** os 3 de fila (STATEMENT) + o de auditoria (`fn_audit`, por linha): os 4 que a ida cria, que o `_down` deixa e que só o `_down_drop` apaga */
  gatilhos: ["trg_kanban_fila_ins", "trg_kanban_fila_upd", "trg_kanban_fila_del", "audit_modelo_prova_comentarios"] as const,
  gatilhoAuditoria: "audit_modelo_prova_comentarios",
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

/** 999950 — RPC `exportar_sla_etapas` (Exportar › SLA por etapa): funções NOVAS (sem "antes"), os md5 abaixo são os DEPOIS da ida (cabeçalho `ACCEPTED-MD5` da migration). */
export const POSF_950 = {
  mig: "supabase/migrations/20261231999950_exportar_sla_etapas.sql",
  down: "supabase/rollback/20261231999950_exportar_sla_etapas_down.sql",
  sigWrap: "public.exportar_sla_etapas()",
  sigCore: "public._exportar_sla_etapas_core()",
  md5: { wrap: "282d01c5c6aa61ff16433887b2364ae6", core: "a4a8bd1b583366ed7cd74501a29e6d63" },
} as const;

/** ORDEM DE APLICAÇÃO (a do deploy): 999940 → 999950. A volta (`voltaPosfSePreciso`) é a inversa. */
export const POSF_FILA: readonly PosfEntrada[] = [
  { id: "999940", mig: POSF_940.mig, down: POSF_940.down, sentinela: SIG_CORE, md5Depois: POSF_940.md5.core.depois, outras: { [SIG_MAPA]: POSF_940.md5.mapa.depois }, confirmaDown: "app.confirmo_volta_ajustes_prova" },
  { id: "999950", mig: POSF_950.mig, down: POSF_950.down, sentinela: POSF_950.sigWrap, md5Depois: POSF_950.md5.wrap, outras: { [POSF_950.sigCore]: POSF_950.md5.core } },
];

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  ((await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m as string | null | undefined) ?? null;

/**
 * A entrada está viva NESTA txn? Viva = a sentinela E cada função de `outras` no md5 do DEPOIS. Nenhuma no DEPOIS = não viva. Algumas no DEPOIS e outras não = ESTADO MISTO: lança (a volta
 * pelo `_down` aceitaria o estado, mas quem pergunta "está viva?" não pode adivinhar; o teste que cria o estado misto de propósito o desfaz antes de perguntar).
 */
export async function posfEntradaViva(c: Client, e: PosfEntrada): Promise<boolean> {
  const alvos: [string, string][] = [[e.sentinela, e.md5Depois], ...Object.entries(e.outras ?? {})];
  const noDepois: string[] = [];
  const foraDoDepois: string[] = [];
  for (const [sig, depois] of alvos) ((await md5De(c, sig)) === depois ? noDepois : foraDoDepois).push(sig);
  if (noDepois.length > 0 && foraDoDepois.length > 0) {
    throw new Error(`posf-helpers: a ${e.id} esta em ESTADO MISTO nesta txn (no DEPOIS: ${noDepois.join(", ")}; fora do DEPOIS: ${foraDoDepois.join(", ")}). Desfaça com o _down da ${e.id} antes de perguntar se ela esta viva.`);
  }
  return foraDoDepois.length === 0;
}

/** A 999940 está viva NESTA txn? (o md5 do avaliador do kanban E o do mapa do corvo são os DEPOIS dela; só um dos dois = erro de estado misto.) */
export const posfViva = (c: Client): Promise<boolean> => posfEntradaViva(c, POSF_FILA[0]);

/** Quantos dos 4 gatilhos da 999940 (3 de fila + o de auditoria) existem em `modelo_prova_comentarios` (o `_down` os deixa; só o `_down_drop` os apaga). */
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
  for (const e of POSF_FILA) await aplicaPosfEntrada(c, e);
}

/** Aplica SÓ esta entrada da fila (a ida dela, DENTRO da txn do teste), sem as outras: quem não depende da 999940 não precisa da trava de `modelo_prova_comentarios` dela. Sem o arquivo, ou já viva = no-op. */
export async function aplicaPosfEntrada(c: Client, e: PosfEntrada): Promise<void> {
  exigeBancoLocal();
  if (!existsSync(ROOT + e.mig)) return;
  if (await posfEntradaViva(c, e)) return;
  try {
    await aplicarArquivo(c, e.mig);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * LIFO dentro da txn do teste: desfaz (pelo `_down`) as entradas VIVAS, da última para a primeira. Sem o arquivo do `_down` ou sem a migration viva, não faz nada.
 * As funções voltam ao texto de ANTES; os 4 gatilhos da 999940 ficam no lugar. Quem volta a 999600 (ou algo abaixo dela) chama isto ANTES de qualquer outra volta.
 */
export async function voltaPosfSePreciso(c: Client): Promise<void> {
  for (const e of [...POSF_FILA].reverse()) {
    if (!existsSync(ROOT + e.down)) continue;
    if (!(await posfEntradaViva(c, e))) continue;
    await aplicaDownPosf(c, e);
  }
}

/**
 * Aplica o `_down` da entrada NESTA txn como o roteiro do freio manda: com o GUC de confirmação (`confirmaDown`, se a entrada tem) só em volta do arquivo, devolvido ao valor de antes no fim.
 * Sem isto, uma loja da cópia que passe a usar o requisito (a prévia do dono) derrubaria toda suíte que desfaz a 999940 no LIFO (a guarda do `_down` recusa com a chave em uso).
 */
export async function aplicaDownPosf(c: Client, e: PosfEntrada): Promise<void> {
  exigeBancoLocal();
  const g = e.confirmaDown;
  const ant = g ? (((await c.query("SELECT current_setting($1, true) AS v", [g])).rows[0]?.v as string | null | undefined) ?? "") : "";
  if (g) await c.query("SELECT set_config($1, 'sim', true)", [g]);
  try {
    await aplicarArquivo(c, e.down);
  } finally {
    if (g) await c.query("SELECT set_config($1, $2, true)", [g, ant]);
    await zeraTravas(c);
  }
}
