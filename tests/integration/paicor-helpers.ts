/**
 * Frente "Integração pai por cor": as 3 migrations `20261231{300000,310000,320000}_integracao_pai_cor_*` aplicadas DENTRO da transação do teste (mig-txn: sem
 * BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `PAICOR_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira sem tocar a cópia) e por
 * quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `e1-helpers.ts`/`histq-helpers.ts`.
 *
 *   • 300000 `_schema`  : colunas `integracao_linhas.variante_key`/`tamanho_key`, CHECK do tipo com 'pai', índice único parcial do pai, helper `_sku_config_sem_tamanho`;
 *   • 310000 `_retrato` : `_integracao_retrato_core` v=6 (linhas `pai`), `integracao_marcar`, `_integracao_exemplo` (tarefa T2);
 *   • 320000 `_ler`     : `_integracao_ler`, `integracao_gerar_json_ler`, `integracao_listar` (tarefa T3).
 *
 * ARQUIVO AUSENTE = NO-OP: as 3 entradas já estão listadas na ordem do desenho, mas só existem no repositório as das tarefas já feitas (T1 = 300000, T2 = 310000, T3 = 320000).
 *
 * "VIVA" (a migration está aplicada NESTA txn?):
 *   • 300000 = o CHECK do tipo aceita 'pai' E o helper está no DEPOIS. NÃO basta o helper: o `_down` da 300000 deixa helper/colunas/índice (inertes) e só devolve o
 *     CHECK a 2 valores — depois dele a ida PRECISA ser reaplicada (a T2 insere `tipo='pai'`).
 *   • 310000/320000 = o sentinela (uma assinatura que SÓ essa migration deixa no DEPOIS) está no md5 DEPOIS registrado em `PAICOR_MD5`; sentinela `null` = ainda não
 *     registrado pela tarefa dona (então "viva" nunca é detectada: `aplicaPaiCor` reaplica o arquivo, idempotente pela guarda, e `voltaPaiCorSePreciso` não o desfaz).
 *
 * COMO UMA TAREFA REGISTRA A MIGRATION DELA: o gerador dela (`mig/gen_<n>.py`, fora do git) escreve o bloco do PRÓPRIO id em `PAICOR_MD5` (md5 ANTES/DEPOIS de cada
 * função, entre os marcadores `@@PAICOR_BLOCO <id> INICIO/FIM@@`, criado antes de `@@PAICOR_BLOCOS_FIM@@` se ainda não existe) e preenche o sentinela dela em
 * `PAICOR_SENTINELAS`. NUNCA editar o bloco à mão: mexeu na regra, regere a migration e o bloco sai junto.
 *
 * TRAVAS DOS ARQUIVOS: cada ida/`_down` faz `SET LOCAL transaction_timeout`/`lock_timeout` (e, se quiser, `check_function_bodies`), que valem para a txn INTEIRA do
 * teste e vazariam para o resto dele. Por isso `aplicaPaiCor`/`voltaPaiCorSePreciso` terminam (só se aplicaram algo) zerando o timeout de transação, devolvendo o
 * `lock_timeout` de 3 s da suíte e religando a checagem de corpo. A 300000 faz ALTER TABLE em `integracao_linhas` (AccessExclusive nela até o fim da txn): teste com 2ª
 * conexão em `integracao_linhas` leva 55P03 só sob `PAICOR_TXN=1` (mesma classe do MOD_TXN/SLM_TXN).
 *
 * LIFO com os inversos ANTIGOS: nenhum `_down` antigo guarda esta frente por md5 (a 300000 só CRIA); os da T2/T3 que redefinem funções pinadas pelos inversos da tecav/I3 trazem
 * os pinos nos próprios blocos (padrão `md5…Sucessor`).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type PaiCorId = "300000" | "310000" | "320000";

/** As 3 migrations na ORDEM de aplicação (o `_down` de cada uma desfaz só ela). */
export const PAICOR_MIGS: string[] = [
  "supabase/migrations/20261231300000_integracao_pai_cor_schema.sql",
  "supabase/migrations/20261231310000_integracao_pai_cor_retrato.sql",
  "supabase/migrations/20261231320000_integracao_pai_cor_ler.sql",
];

/** Os `_down` em ordem LIFO (320000 → 300000): é a ordem de volta. */
export const PAICOR_DOWNS: string[] = [
  "supabase/rollback/20261231320000_integracao_pai_cor_ler_down.sql",
  "supabase/rollback/20261231310000_integracao_pai_cor_retrato_down.sql",
  "supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql",
];

/** `_down_drop` (opcionais; só a 300000 tem hoje). */
export const PAICOR_DOWN_DROP_300000 = "supabase/rollback/20261231300000_integracao_pai_cor_schema_down_drop.sql";

export const PAICOR_HELPER = "public._sku_config_sem_tamanho(jsonb)";

const IDS: PaiCorId[] = ["300000", "310000", "320000"];
const arquivoMig = (id: PaiCorId) => PAICOR_MIGS[IDS.indexOf(id)];
const arquivoDown = (id: PaiCorId) => PAICOR_DOWNS[PAICOR_DOWNS.length - 1 - IDS.indexOf(id)];

/** Sentinela da 310000/320000 (assinatura cujo md5 DEPOIS só a migration dona deixa); `null` = a tarefa dona ainda não registrou. */
export const PAICOR_SENTINELAS: Record<"310000" | "320000", string | null> = {
  "310000": "public._integracao_retrato_core(uuid,text[],jsonb)",
  "320000": "public._integracao_ler(text,boolean,text,integer,text,text)",
};

export type PaiCorMd5 = { antes: string | null; depois: string };

/** md5(pg_get_functiondef) ANTES (`null` = função NOVA) e DEPOIS de cada função de cada migration, escrito pelos geradores. */
export const PAICOR_MD5: Record<string, Record<string, PaiCorMd5>> = {
  // @@PAICOR_BLOCO 300000 INICIO@@
  "300000": {
    "public._sku_config_sem_tamanho(jsonb)": { antes: null, depois: "4646501ad93c70b32e4d91c20fdabe7b" },
  },
  // @@PAICOR_BLOCO 300000 FIM@@
  // @@PAICOR_BLOCO 310000 INICIO@@
  "310000": {
    "public._integracao_retrato_core(uuid,text[],jsonb)": { antes: "6727ce082fb10711c43c146589c19b47", depois: "73cc7ed78c9d31b691cda8d46c58281b" },
    "public.integracao_marcar(jsonb)": { antes: "da016da49706117fce6e5fdfa715a293", depois: "cef15b541c4ebc10055911f4b9bfd079" },
    "public._integracao_exemplo(text[],integer)": { antes: "31cfcae703023ea37125fec08a712280", depois: "07f7da73cd4286fad428948fba3a6399" },
  },
  // @@PAICOR_BLOCO 310000 FIM@@
  // @@PAICOR_BLOCO 320000 INICIO@@
  "320000": {
    "public._integracao_ler(text,boolean,text,integer,text,text)": { antes: "1ac58b343e992fefe0062dac512e11eb", depois: "adfa6a2b479043fb3084439a30c90571" },
    "public.integracao_gerar_json_ler(uuid[],uuid)": { antes: "5ba46a17792ddaba7a6e13e1cb1a101d", depois: "afd57bd3ad166f6203fe4c2f520d864f" },
    "public.integracao_listar(text,jsonb,integer,integer)": { antes: "5fd15e4b95fc5555e055935a67af62e8", depois: "de5de4e2b65950768a4f82e0a57de4ee" },
  },
  // @@PAICOR_BLOCO 320000 FIM@@
  // @@PAICOR_BLOCOS_FIM@@
};

/**
 * Pino ANTIGO aceita o SUCESSOR (padrão `md5…Sucessor` da casa): dado o md5 que uma suíte antiga pinava (`pinados`: um md5 ou a lista já acumulada por outras cadeias), devolve os "depois" desta
 * frente (310000, 320000, nesta ordem) cujo "antes" já está na lista — só os NOVOS (quem chama junta: `[pinado, ...md5PaiCorSucessor(sig, pinado)]`). Sem o arquivo da migration (bloco ausente
 * em `PAICOR_MD5`) ou com o pino em outro ponto da cadeia: `[]`. `sig` com ou sem o prefixo `public.`.
 */
export function md5PaiCorSucessor(sig: string, pinados: string | readonly string[]): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const vistos = Array.isArray(pinados) ? [...pinados] : [pinados as string];
  const novos: string[] = [];
  for (const id of ["310000", "320000"] as const) {
    const e = PAICOR_MD5[id]?.[k];
    if (e?.antes && vistos.includes(e.antes) && !vistos.includes(e.depois)) {
      vistos.push(e.depois);
      novos.push(e.depois);
    }
  }
  return novos;
}

/** O CHECK do tipo (`integracao_linhas_tipo_chk`) aceita 'pai'? */
async function checkAceitaPai(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT coalesce((SELECT pg_get_constraintdef(oid) LIKE '%''pai''%' FROM pg_constraint
                       WHERE conrelid = 'public.integracao_linhas'::regclass AND conname = 'integracao_linhas_tipo_chk'), false) AS ok`,
  );
  return r.rows[0]?.ok === true;
}

/** A migration `id` está viva NESTA txn? (ver o cabeçalho). */
export async function paiCorViva(c: Client, id: PaiCorId): Promise<boolean> {
  if (id === "300000") {
    const depois = PAICOR_MD5["300000"]?.[PAICOR_HELPER]?.depois;
    if (!depois) return false;
    const r = await c.query("SELECT to_regprocedure($1) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure($1))) = $2 AS ok", [PAICOR_HELPER, depois]);
    return r.rows[0]?.ok === true && (await checkAceitaPai(c));
  }
  const sentinela = PAICOR_SENTINELAS[id];
  if (!sentinela) return false;
  const esperado = PAICOR_MD5[id]?.[sentinela]?.depois;
  if (!esperado) return false;
  const r = await c.query("SELECT to_regprocedure($1) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure($1))) = $2 AS ok", [sentinela, esperado]);
  return r.rows[0]?.ok === true;
}

/** As migrations fazem SET LOCAL de 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/**
 * Aplica DENTRO da txn do teste, na ordem, cada migration com id <= `ate` cujo arquivo existe e que ainda não está viva. A guarda md5 de cada arquivo recusa se outra
 * frente mexeu nas dependências. `ate` padrão = "320000" (a frente inteira; arquivo ausente = no-op).
 */
export async function aplicaPaiCor(c: Client, ate: PaiCorId = "320000"): Promise<void> {
  exigeBancoLocal();
  let mexeu = false;
  try {
    for (const id of IDS) {
      if (id > ate) break;
      if (!existsSync(ROOT + arquivoMig(id))) continue;
      if (await paiCorViva(c, id)) continue;
      mexeu = true;
      await aplicarArquivo(c, arquivoMig(id));
    }
  } finally {
    if (mexeu) await zeraTravas(c);
  }
}

/**
 * LIFO (320000 → 300000): aplica o `_down` de cada migration viva cujo arquivo `_down` existe. Chamar ANTES de aplicar/voltar frentes antigas que pinam o md5 de função que
 * esta frente redefine. Sem nenhuma viva é no-op. `ate` (opcional): só volta as migrations com id MAIOR que ele (`voltaPaiCorSePreciso(c, "300000")` tira a 310000 em diante
 * e deixa o schema da 300000 de pé).
 */
export async function voltaPaiCorSePreciso(c: Client, ate?: PaiCorId): Promise<void> {
  let mexeu = false;
  try {
    for (const id of [...IDS].reverse()) {
      if (ate !== undefined && id <= ate) break;
      if (!existsSync(ROOT + arquivoDown(id))) continue;
      if (!(await paiCorViva(c, id))) continue;
      exigeBancoLocal();
      mexeu = true;
      await aplicarArquivo(c, arquivoDown(id));
    }
  } finally {
    if (mexeu) await zeraTravas(c);
  }
}
