/**
 * Frente LACRADO (botão Fechar/Reabrir + trava da grade planejada; plano docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md): as migrations
 * 20261231469000 (permissão com delegação — ANTES de tudo), 470000 (colunas + RPCs + coluna só pela RPC), 480000 (trava da grade), 500000 (Lacrado como status no
 * Exportar/Relatório) e 510000 (trava da PEDIDA da OC do comprado) aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `LACRADO_TXN=1`
 * de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do
 * `loss-helpers.ts`/`slm-helpers.ts`.
 *
 *   • `lacradoViva(c, id)`            = a migration `id` está viva (sentinela por migration, abaixo);
 *   • `aplicaLacrado(c, ate?)`        = aplica NESTA txn as migrations da frente QUE EXISTEM NO DISCO, em ordem (arquivo ausente = no-op; já viva = pula); `ate` corta a cadeia;
 *     a 510000 também é reaplicada sobre um banco que já tem a 510000 ANTIGA (sem o item D, a exclusão do produto lacrado): ela é idempotente e só acrescenta o que falta;
 *   • `lacradoExcluirProdutoViva(c)`  = o item D da 510000 (gatilho de exclusão do produto comprado lacrado) está vivo: função com o texto da trava + os 2 gatilhos BEFORE DELETE;
 *   • `voltaLacradoSePreciso(c, ate?)`= aplica os `_down` NESTA txn em ordem LIFO (de 500000 até `ate`, inclusive; default = todos), só dos que estão vivos;
 *   • `voltaLacradoDepoisDe(c, id)`   = idem, mas SÓ o que veio DEPOIS de `id` (o estado "só até `id`": a própria `id` e as de baixo ficam);
 *   • `dropLacradoDepoisDe(c, id)`    = os `_down_drop` (LIFO) das que vieram DEPOIS de `id` e ainda têm objeto — o que o `_down_drop` da `id` exige antes; no-op sem objeto;
 *   • `md5LacradoSucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de uma função que a frente troca aceita também o DEPOIS dela.
 *
 * SENTINELAS (o `_down` deixa colunas, valores e o gatilho no banco, então "a coluna existe" não serve):
 *   469000 = `_exige_delegacao_preco` no md5 DEPOIS; 470000 = `fechar_lacrado(uuid,integer)` existe (o `_down` o apaga); 480000 = a função do gatilho da grade tem a trava
 *   (o FREIO a deixa passa-direto); 500000 = `_exportar_produtos_core` no md5 DEPOIS; 510000 = a função do gatilho dos itens da OC tem a trava (o FREIO a deixa passa-direto).
 *
 * TRAVAS DO ARQUIVO: cada migration faz `SET LOCAL lock_timeout` (e a 470000, ALTER TABLE em `modelos` = AccessExclusive ATÉ O FIM da txn): o helper devolve o
 * `lock_timeout` de 3 s da suíte ao sair. ⚠️ Com `LACRADO_TXN=1`, teste que abre 2ª conexão tocando `modelos`/`modelo_grades`/`cad_grades` leva 55P03 só nesse modo
 * (mesma classe do `SLM_TXN`/`MOD_TXN`) — o teste de corrida (`lacrado-corrida.test.ts`) precisa da migration CONFIRMADA na cópia e por isso pula nesse modo.
 *
 * ORDEM (revisão de segurança do commit a836529a): a 469000 entra ANTES da 470000 (a 470000 RECUSA sem ela) e na volta o `_down` da 469000 recusa enquanto `fechar_lacrado`
 * existir. LIFO — a 469000 troca `_exige_delegacao_preco` e `fn_preco_perm_so_rpc` e a 500000 troca `_exportar_produtos_core` e `_relatorio_dim_sql`: com elas vivas
 * RECUSAM (P0001, nada muda) os inversos antigos que fixam o md5 dessas funções (`20261221100000_fechamento_colunas_permissoes_down`,
 * `20261221160000_fechamento_delegacao_papel_down`, `20261230110000_status_lacrado_molde_down`). Chame `voltaLacradoSePreciso` ANTES de aplicá-los.
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

export type LacradoId = "469000" | "470000" | "480000" | "500000" | "510000" | "520000";
export const LACRADO_ORDEM: readonly LacradoId[] = ["469000", "470000", "480000", "500000", "510000", "520000"];

export const LACRADO_ARQ: Record<LacradoId, { mig: string; down: string; downDrop: string | null }> = {
  "469000": {
    mig: "supabase/migrations/20261231469000_lacrado_permissao.sql",
    down: "supabase/rollback/20261231469000_lacrado_permissao_down.sql",
    downDrop: null,
  },
  "470000": {
    mig: "supabase/migrations/20261231470000_lacrado_colunas_rpcs.sql",
    down: "supabase/rollback/20261231470000_lacrado_colunas_rpcs_down.sql",
    downDrop: "supabase/rollback/20261231470000_lacrado_colunas_rpcs_down_drop.sql",
  },
  "480000": {
    mig: "supabase/migrations/20261231480000_lacrado_trava_grade.sql",
    down: "supabase/rollback/20261231480000_lacrado_trava_grade_down.sql",
    downDrop: "supabase/rollback/20261231480000_lacrado_trava_grade_down_drop.sql",
  },
  "500000": {
    mig: "supabase/migrations/20261231500000_lacrado_status_exportar_relatorio.sql",
    down: "supabase/rollback/20261231500000_lacrado_status_exportar_relatorio_down.sql",
    downDrop: null,
  },
  "510000": {
    mig: "supabase/migrations/20261231510000_lacrado_trava_pedido_oc.sql",
    down: "supabase/rollback/20261231510000_lacrado_trava_pedido_oc_down.sql",
    downDrop: "supabase/rollback/20261231510000_lacrado_trava_pedido_oc_down_drop.sql",
  },
  "520000": {
    mig: "supabase/migrations/20261231520000_lacrado_trava_programada.sql",
    down: "supabase/rollback/20261231520000_lacrado_trava_programada_down.sql",
    downDrop: null,
  },
};

export const LACRADO_MIG = LACRADO_ARQ["470000"].mig;
export const LACRADO_DOWN = LACRADO_ARQ["470000"].down;
export const LACRADO_DOWN_DROP = LACRADO_ARQ["470000"].downDrop!;

/** A chave da permissão nova (rótulo "Fechar/reabrir lacrado"). */
export const CHAVE_FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado";

/**
 * md5(pg_get_functiondef) das funções que a frente TROCA (469000 e 500000): o ANTES (= produção/cópia de hoje) e o DEPOIS da ida. Gerados pelo gerador
 * de cada migration (troca exata de texto sobre o `pg_get_functiondef` vivo) e conferidos contra o cabeçalho do arquivo no teste "registro" de
 * `lacrado-permissao.test.ts` / `lacrado-status.test.ts`: regerou a migration, atualize aqui e rode o teste.
 */
export const LACRADO_MD5: Record<string, { antes: string; depois: string }> = {
  "public._exige_delegacao_preco(jsonb,jsonb)": { antes: "fd8ea531be3a4a7d18ac8323885f3c66", depois: "412e90613670839906a5f2b71092f892" },
  "public.fn_preco_perm_so_rpc()": { antes: "9ed7aa996496d92b3d6d7b92965bc1c1", depois: "55fbb0240ee86c3d0f765a3a07826ba2" },
  "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)": { antes: "894a159441e3bfad6049488c86a03575", depois: "7f0f4c48aefd69d9f6420fd5bf391bd1" },
  "public._relatorio_dim_sql(text)": { antes: "aee3188d0a3de18534c84d529df8e911", depois: "e9b91b8f360ac4cd5db72ee61e5492b1" },
  "public.salvar_grade_programada(uuid,jsonb,integer)": { antes: "43ea4eb142c40cd49004073eb88bed97", depois: "c62e49dd48cda5bc7fb5a8fbe8663b5c" },
};

/**
 * T4-p3 (Deploy E, parte d, 999740 = grade da OC): a 999740 REDEFINE `_reabrir_lacrado_core` (a de reabrir o Lacrado ganha o espelho da OC). Com ela viva, a GUARDA do `_down` da 470000 (e a da ida, se a função existir)
 * RECUSA o md5 novo (P0001 `lacrado470_down: ... texto desconhecido`). Pino "ANTES ou DEPOIS": o ANTES é o texto da 470000, o DEPOIS é o da 999740 (`md5-740.txt` do gerador).
 * `desfazE2_740DoLacradoSePreciso` devolve NESTA txn o texto da 470000 (aplica o `_down` da 999740, que devolve os 6 textos de ANTES; as funções novas ficam inertes) SÓ se a função está no DEPOIS da 999740; no-op sem ela.
 * Chamar SÓ imediatamente antes de voltar/reaplicar a 470000 (não em todo `aplicaLacrado`: `lacrado-corrida` e `lacrado-trava` precisam da 999740 viva). Não importa `e2-grade-helpers` (ciclo: `db.ts` importa este arquivo).
 * LIFO: a 999740 sai ANTES da 470000. Carry Task 13: o `_down` ANTIGO da 470000 passa a recusar com a 999740 viva (ordem de volta do Deploy E: 999740_down antes de 470000_down).
 */
const E2_740_DOWN = "supabase/rollback/20261231999740_e2_grade_oc_down.sql";
const E2_750_DOWN = "supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql";
const E2_755_DOWN = "supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql";
const APLICAR_CORE = "public._aplicar_produto_ao_modelo_core(uuid)";
const APLICAR_CORE_DEPOIS_750 = "e390be31844a06aa20e3ea92f2710567";
const REABRIR_LACRADO_CORE = "public._reabrir_lacrado_core(uuid)";
const REABRIR_LACRADO_CORE_ANTES_740 = "f2264de02d78e2f97f0bde818ef93ba2";
const REABRIR_LACRADO_CORE_DEPOIS_740 = "1f5ffa44ac136670135e0aabc77716bd";
export const md5ReabrirLacradoCore740 = (): { antes: string; depois: string } => ({ antes: REABRIR_LACRADO_CORE_ANTES_740, depois: REABRIR_LACRADO_CORE_DEPOIS_740 });
export async function desfazE2_740DoLacradoSePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  // LIFO: a 999755 (gatilho do vinculo produto-card; so funcao nova + 2 gatilhos) fica por cima da 999750 e sai antes de tudo; no-op sem ela no ar
  if (noDisco(E2_755_DOWN) && (await c.query("SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AS v")).rows[0].v === true) {
    try {
      await aplicarArquivo(c, E2_755_DOWN);
    } finally {
      await zeraTravas(c);
    }
  }
  // LIFO: a 999750 (aposenta o "Aplicar ao modelo") fica por cima da 999740 e sai antes; pino "ANTES ou DEPOIS" do nucleo dela (no-op sem ela no ar)
  if (noDisco(E2_750_DOWN) && (await md5De(c, APLICAR_CORE)) === APLICAR_CORE_DEPOIS_750) {
    try {
      await aplicarArquivo(c, E2_750_DOWN);
    } finally {
      await zeraTravas(c);
    }
  }
  if (!noDisco(E2_740_DOWN)) return;
  if ((await md5De(c, REABRIR_LACRADO_CORE)) !== REABRIR_LACRADO_CORE_DEPOIS_740) return;
  try {
    await aplicarArquivo(c, E2_740_DOWN);
  } finally {
    await zeraTravas(c);
  }
}

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

const noDisco = (rel: string | null): boolean => rel != null && existsSync(RAIZ + rel);

/** A migration `id` está viva NESTA txn? (sentinela por migration; ver o cabeçalho). */
export async function lacradoViva(c: Client, id: LacradoId): Promise<boolean> {
  switch (id) {
    case "470000":
      return (await c.query("SELECT to_regprocedure('public.fechar_lacrado(uuid,integer)') IS NOT NULL AS ok")).rows[0].ok === true;
    case "480000": {
      const r = await c.query(
        `SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                         WHERE t.tgrelid = 'public.modelo_grades'::regclass AND NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%'
                           AND pg_get_functiondef(p.oid) ~ 'lacrado_grade_travada') AS ok`,
      );
      return r.rows[0].ok === true;
    }
    case "510000": {
      // o FREIO deixa a função do gatilho passa-direto (sem o texto da trava); a ausência (to_regprocedure nulo) também é "não viva"
      const r = await c.query(
        `SELECT coalesce(pg_get_functiondef(to_regprocedure('public.fn_lacrado_oc_item()')) ~ 'lacrado_pedido_travado', false) AS ok`,
      );
      return r.rows[0].ok === true;
    }
    case "469000":
      return (await md5De(c, "public._exige_delegacao_preco(jsonb,jsonb)")) === LACRADO_MD5["public._exige_delegacao_preco(jsonb,jsonb)"].depois;
    case "500000":
      return (
        (await md5De(c, "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)")) ===
        LACRADO_MD5["public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)"].depois
      );
    case "520000":
      return (
        (await md5De(c, "public.salvar_grade_programada(uuid,jsonb,integer)")) ===
        LACRADO_MD5["public.salvar_grade_programada(uuid,jsonb,integer)"].depois
      );
  }
}

/**
 * O item D da 510000 (a exclusão do produto comprado de card lacrado) está vivo NESTA txn? Função com o texto da trava + os 2 gatilhos BEFORE DELETE ligados a ela.
 * NÃO é a sentinela da 510000 (`lacradoViva`): o corrida e a volta seguem usando a sentinela antiga de propósito. Banco com a 510000 ANTIGA (sem o item D) = false.
 */
export async function lacradoExcluirProdutoViva(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT coalesce(pg_get_functiondef(to_regprocedure('public.fn_lacrado_produto_excluir()')) ~ 'lacrado_card_excluir', false)
        AND (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
              WHERE NOT t.tgisinternal AND t.tgname = 'trg_aab_lacrado_produto_excluir' AND p.proname = 'fn_lacrado_produto_excluir'
                AND t.tgrelid IN ('public.produtos_acabados'::regclass, 'public.produtos_importados'::regclass)) = 2 AS ok`,
  );
  return r.rows[0].ok === true;
}

/**
 * Textos de `_exportar_produtos_core` que migrations POSTERIORES à 500000 deixam por cima do dela. Cadeia do texto (ANTES/DEPOIS de cada cabeçalho): 500000 (7f0f4c48) → 810000 (cita o 7f0f4c48) → 830000 (ae3ee372 → 9caa8824)
 * → 850000 (→ eece1ea5, Deploy C, no ar no 66º) → 930000 (→ c5b32435, Deploy D). Com eece1ea5 ou c5b32435 a 500000 está POR BAIXO e a sentinela `lacradoViva("500000")` (igualdade com o DEPOIS da própria 500000) diz "não viva":
 * reaplicá-la recusa `lacrado500_dep` (texto desconhecido) e derrubava TODO teste que chama `aplicaLacrado` numa cópia com o Deploy C/D empilhado. SÓ `aplicaLacrado` e o teste 13 de `lacrado-excluir-comprado` usam esta lista
 * (a sentinela e o `_down` da 500000 seguem exatos: o `_down` recusa estes textos, e é certo recusar).
 */
const EXPORTAR_CORE_SUCESSORES_DA_500 = ["eece1ea5b84634b667fde1db46251379", "c5b32435187427cea1953014b563891e"];

/** A 500000 está viva POR BAIXO de um sucessor (Deploy C/D por cima de `_exportar_produtos_core`)? Ver `EXPORTAR_CORE_SUCESSORES_DA_500`. false = a sentinela exata decide (`lacradoViva`). */
export async function lacrado500PorBaixo(c: Client): Promise<boolean> {
  if (await lacradoViva(c, "500000")) return false;
  return EXPORTAR_CORE_SUCESSORES_DA_500.includes((await md5De(c, "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)")) ?? "");
}

/** Aplica NESTA txn as migrations da frente que existem no disco, em ordem (até `ate`, inclusive). Já viva = pula; arquivo ausente = pula. A 510000 sem o item D (banco antigo) é reaplicada. A 500000 com um sucessor por cima (Deploy C/D) = pula. */
export async function aplicaLacrado(c: Client, ate: LacradoId = "520000"): Promise<void> {
  exigeBancoLocal();
  try {
    for (const id of LACRADO_ORDEM) {
      if (noDisco(LACRADO_ARQ[id].mig)) {
        const faltaItemD = id === "510000" && (await lacradoViva(c, id)) && !(await lacradoExcluirProdutoViva(c));
        const viva = (await lacradoViva(c, id)) || (id === "500000" && (await lacrado500PorBaixo(c)));
        if (faltaItemD || !viva) await aplicarArquivo(c, LACRADO_ARQ[id].mig);
      }
      if (id === ate) break;
    }
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz NESTA txn, em ordem LIFO, os `_down` dos que estão vivos (de 510000 até `ate`, inclusive; default = TODOS, até a 469000). No-op se nenhum está vivo. */
export async function voltaLacradoSePreciso(c: Client, ate: LacradoId = "469000"): Promise<void> {
  exigeBancoLocal();
  try {
    for (const id of [...LACRADO_ORDEM].reverse()) {
      if (noDisco(LACRADO_ARQ[id].down) && (await lacradoViva(c, id))) {
        if (id === "470000") await desfazE2_740DoLacradoSePreciso(c); // T4-p3: a guarda do `_down` da 470000 recusa o texto da 999740 em `_reabrir_lacrado_core`
        await aplicarArquivo(c, LACRADO_ARQ[id].down);
      }
      if (id === ate) break;
    }
  } finally {
    await zeraTravas(c);
  }
}

/**
 * Desfaz NESTA txn, em LIFO, só o que veio DEPOIS da migration `id` (as vivas acima dela; a própria `id` e as de baixo ficam). No-op se nada acima está vivo ou se `id` é a última.
 * Serve ao teste que parte do estado "só até a `id`" (ex.: o `_down` da 470000 RECUSA com a 480000/510000 vivas, e o da 469000 com as RPCs da 470000): com o 64º aplicado — ou o gancho
 * `LACRADO_TXN=1` — a cadeia inteira já está viva na txn e as de cima têm de sair primeiro. Sem nada vivo (banco do 63º, sem gancho) não faz nada: o MESMO teste vale nos dois estados.
 */
export async function voltaLacradoDepoisDe(c: Client, id: LacradoId): Promise<void> {
  const prox = LACRADO_ORDEM[LACRADO_ORDEM.indexOf(id) + 1];
  if (prox) await voltaLacradoSePreciso(c, prox);
}

/** Uma função só de cada migration com `_down_drop` (a de gatilho dela): se ela não existe, não há o que apagar e o `_down_drop` nem é aplicado. */
const LACRADO_FUNCAO_DROP: Partial<Record<LacradoId, string>> = { "480000": "public.fn_lacrado_grade()", "510000": "public.fn_lacrado_oc_item()" };

/**
 * Aplica NESTA txn, em LIFO (510000, depois 480000), os `_down_drop` das migrations que vieram DEPOIS de `id` e que ainda têm objeto no banco — o que o `_down_drop` da `id` EXIGE antes
 * (o da 470000 recusa enquanto a trava da grade citar a `_lacrado_grade_canon`). Chamar DEPOIS de `voltaLacradoDepoisDe(c, id)` (os arquivos recusam, P0001, se o FREIO não foi dado).
 * No-op sem esses objetos (banco do 63º, sem gancho): o MESMO teste vale nos dois estados. ⚠️ DROP TRIGGER = AccessExclusive em tabelas de modelos/auth/storage/realtime até o fim da txn: só
 * para teste que NÃO mede travas nem abre 2ª conexão. Devolve o `lock_timeout` de 3 s da suíte ao sair.
 */
export async function dropLacradoDepoisDe(c: Client, id: LacradoId): Promise<void> {
  exigeBancoLocal();
  const acima = LACRADO_ORDEM.slice(LACRADO_ORDEM.indexOf(id) + 1).reverse();
  try {
    for (const i of acima) {
      const dd = LACRADO_ARQ[i].downDrop;
      const sentinela = LACRADO_FUNCAO_DROP[i];
      if (!noDisco(dd) || !sentinela) continue;
      if (!(await c.query("SELECT to_regprocedure($1) IS NOT NULL AS ok", [sentinela])).rows[0].ok) continue;
      await aplicarArquivo(c, dd!);
    }
  } finally {
    await zeraTravas(c);
  }
}

/**
 * Desfaz NESTA txn SÓ a 500000 (Lacrado como status no Exportar/Relatório), se está viva. É a única da frente que troca funções que a Status/Lacrado/Molde
 * (`slm-helpers`) também troca (`_exportar_produtos_core`, `_relatorio_dim_sql`): o `_down` da SLM RECUSA com ela viva (LIFO). `voltaSlmSePreciso` chama isto
 * ANTES do `_down` da SLM. No-op se a 500000 não está no disco ou não está viva.
 */
export async function voltaLacradoStatusSePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  const id: LacradoId = "500000";
  if (noDisco(LACRADO_ARQ[id].down) && (await lacradoViva(c, id))) {
    try {
      await aplicarArquivo(c, LACRADO_ARQ[id].down);
    } finally {
      await zeraTravas(c);
    }
  }
}

/**
 * Regra da casa `md5…Sucessor` (como `md5LossSucessor`/`md5SlmSucessor`): um pino ANTIGO do md5 de uma função que a frente troca aceita também o DEPOIS.
 * Se o pino for o ANTES de alguma função de `LACRADO_MD5`, devolve [pinado, DEPOIS]; outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 */
export function md5LacradoSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const par = LACRADO_MD5[chave];
  return par && par.antes === pinado ? [pinado, par.depois] : [pinado];
}
