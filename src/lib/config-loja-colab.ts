/**
 * Config da Loja colaborativa — T2, módulo PURO (zero React, zero Supabase). Espelha, do lado do
 * cliente, o que a RPC `salvar_config_loja` (T1, banco) vai exigir: lista branca de colunas da
 * PÁGINA (18 da RPC menos `tab_labels`/`campos_editaveis`, que são da janela "Nomenclaturas" —
 * T5, RPC própria), serialização byte-a-byte igual à de hoje (`configuracoes.tsx mutationFn`),
 * montagem de `{mudancas, base}` (base = valor CRU do servidor, nunca normalizado por DEFAULTS —
 * ver `normalizarKanbanDefaults` em kanban-auto-config.ts para o motivo), rebase da base crua após
 * um P0409 (protege coluna em conflito e, se pedido, as 5 colunas de kanban em voo) e o parsing do
 * `details` do P0409 `conflito_versao: config_loja` (lista "a,b,c" — ver plano, RPC passo 6).
 *
 * Fonte das regras de serialização hoje (não duplicar sem ler antes de mudar):
 * `src/routes/_authenticated/admin/configuracoes.tsx` `mutationFn` (linhas do payload) +
 * `src/lib/config-keywords.ts` `keywordsParaPayload` (keywords só-espaços → null) +
 * `src/lib/kanban-auto-config.ts` (`KANBAN_COLS`, `diffKanban`, `pickKanban`, `jsonCanonico`) +
 * `src/lib/colab/merge.ts` (`igual`).
 */
import { igual } from "./colab/merge";
import { normalizarNasceDev } from "./card-nasce-dev";
import type { CqPcpConfig } from "./cq-pcp";
import { KANBAN_COLS, diffKanban, jsonCanonico, pickKanban, type KanbanCol, type KanbanColsValor } from "./kanban-auto-config";
import { normalizarInsumosPadrao, type InsumoPadrao } from "./insumos-padrao";
import { normalizarExigeEnvio, normalizarObrigColunas, type ObrigColunasMapa } from "./obrigatorios/config-tela";

/**
 * As 19 colunas GERAIS da página (21 da lista branca da RPC menos `tab_labels`/`campos_editaveis`
 * — essas 2 são da janela "Nomenclaturas", com upsert e RPC PRÓPRIOS, T5). As 5 colunas de kanban
 * (dentro dessas 18) NÃO entram no diff genérico — ver `montarMudancas` abaixo. A 17ª, `insumos_padrao`
 * (urg R2 T11), é a lista "Insumos padrão" da loja (`src/lib/insumos-padrao.ts`). A 18ª,
 * `aprovar_custo_auto_por_versao` (R12, P-385), é o modo da aprovação automática de custo por versão
 * (texto `nenhum` | `interno` | `todos`). A 19ª, `plan_tecido_oc_bloqueia_lancado` (F1 C), é o toggle booleano "bloquear troca/remoção de OC em modelo lançado" (default true).
 * Contagem ATUAL = 39 (a lista branca da RPC tem 41; o teste `tests/unit/config-loja-colab.test.ts` fixa o 39): + `explosao_requisitos`, 4 `etapas_pl_*`, `markup_modo`, na Reforma do Direcionamento (T1),
 * `direcionamento_regras` + `direcionamento_leitura`, na frente loss-geral (T7/T8, `20261231400000`), `loss_padrao`, no Corvo (fase 2, `20261231460000`),
 * `kanban_transicoes` + `revenda_kanban_transicoes`, nos Campos obrigatórios em 2 níveis (Deploy E, `20261231993000`), `obrig_colunas` + `obrig_exige_envio` e, no card que nasce no Desenvolvimento (Deploy E, parte c, `20261231999700`), `nasce_dev_pp` + `nasce_dev_pa` + `nasce_dev_pi` e, no CQ do PCP (Deploy F, `20261231999900`), `cq_pcp_pp` + `cq_pcp_pa` + `cq_pcp_pi` + `cq_pcp_acessorios`.
 */
export const COLUNAS_PAGINA = [
  "timezone",
  "modo_baixa_estoque",
  "modo_oc_rolo",
  "explosao_envio_status",
  "ref_exibir_status",
  "markup_analise_faixa",
  "leadtime",
  "pcp_etapas",
  "revenda_campos",
  "ref_config",
  "keywords",
  "status_kanban",
  "kanban_requisitos",
  "kanban_requisitos_excecoes",
  "revenda_kanban_colunas",
  "revenda_kanban_requisitos",
  "insumos_padrao",
  "aprovar_custo_auto_por_versao",
  "plan_tecido_oc_bloqueia_lancado",
  "explosao_requisitos",
  // Kanban PL configurável — Onda 1 (campanha nov/2026). 4 colunas NORMAIS (não-kanban) → diff padrão.
  // `etapas_pl_automatico` default false → nada muda na tela até a Onda 3.
  "etapas_pl_kanban",
  "etapas_pl_requisitos",
  "etapas_pl_automatico",
  "etapas_pl_aba_peca_teste_status",
  // Markup Avançado (T1): modo do markup por loja (texto `simples` | `avancado`). Coluna NORMAL → diff padrão.
  "markup_modo",
  // Reforma do Direcionamento (T1): regras de distribuição (lista ORDENADA, jsonb) e parâmetros da leitura da proporção
  // ({margem, limiar, opcao4x}). 2 colunas NORMAIS (não-kanban) → diff padrão, como `revenda_kanban_requisitos`. O servidor
  // (`salvar_config_loja`) valida o catálogo; a lib pura `src/lib/direcionamento/` (T2) espelha o mesmo catálogo.
  "direcionamento_regras",
  "direcionamento_leitura",
  // % Loss padrão da loja (loss-geral T7/T8): número 0..100 (até 2 casas) OU `null` (= sem padrão). Coluna NORMAL → diff padrão. VAZIO ≠ 0: `null` e `0`
  // chegam distintos ao servidor (`serializarColuna`); `src/lib/loss-padrao.ts` tem a regra do campo.
  "loss_padrao",
  // Corvo (fase 2): "Depois desta coluna, pode ir para…" — `{ coluna: [colunas] }` do kanban normal e do Fluxo de Revenda. 2 colunas NORMAIS (jsonb, NÃO são
  // `KANBAN_COLS`): seguem o diff genérico daqui, o P0409 por coluna e o "manter meu · usar o novo". Só ORIENTAM o corvo (nenhuma trava de arraste). A tela guarda o
  // valor LIDO CRU (`lerTransicoesCru`) e grava só o destino tocado (`alternarDestino`, `src/lib/corvo/transicoes.ts`); quem filtra pelo board é o leitor do corvo.
  "kanban_transicoes",
  "revenda_kanban_transicoes",
  // Campos obrigatórios em 2 níveis (Deploy E, Task 8) — o NÍVEL 2 da loja: `obrig_colunas` = `{ proprio: {campo: coluna}, comprado: {campo: coluna} }` (jsonb) e
  // `obrig_exige_envio` (boolean, padrão ligado). 2 colunas NORMAIS (não-kanban): diff padrão, P0409 por coluna e "manter meu · usar o novo". O NÍVEL 1 (a lista que o
  // super admin libera) NÃO mora aqui: fica em tabela própria e grava pela RPC `obrig_definir_permitidos`, com o botão "Salvar lista" do próprio card.
  "obrig_colunas",
  "obrig_exige_envio",
  // Card nasce direto no Desenvolvimento (Deploy E, parte c / E4): 3 chaves booleanas independentes por tipo (PP, PA, PI), padrão desligado (false).
  "nasce_dev_pp",
  "nasce_dev_pa",
  "nasce_dev_pi",
  // CQ do PCP (Deploy F, Tarefa 11): 4 interruptores booleanos de quais produtos entram na lista PCP › CQ. Padrão de fábrica: PP/PA/PI ligados e Acessórios DESLIGADO.
  "cq_pcp_pp",
  "cq_pcp_pa",
  "cq_pcp_pi",
  "cq_pcp_acessorios",
] as const;
export type ColunaPagina = (typeof COLUNAS_PAGINA)[number];

/** As 4 colunas do card "CQ do PCP" (mesmas chaves do tipo `CqPcpConfig`, da regra pura `cq-pcp.ts`). */
export const COLUNAS_CQ_PCP = ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios"] as const;
export type ColunaCqPcp = (typeof COLUNAS_CQ_PCP)[number];

/** Padrão de fábrica de `tenant_config.cq_pcp_*` (os `DEFAULT` da migration `20261231999900`): PP/PA/PI ligados, Acessórios DESLIGADO. */
export const CQ_PCP_PADRAO: Readonly<CqPcpConfig> = Object.freeze({ cq_pcp_pp: true, cq_pcp_pa: true, cq_pcp_pi: true, cq_pcp_acessorios: false });

/** `tenant_config.cq_pcp_*`: só um booleano de verdade vale; ausente, nulo ou outro tipo = o PADRÃO DA COLUNA (nunca "desligado" em bloco: PP/PA/PI nascem ligados). */
export function normalizarCqPcp(k: ColunaCqPcp, v: unknown): boolean {
  return typeof v === "boolean" ? v : CQ_PCP_PADRAO[k];
}

const COLUNAS_PAGINA_SET: ReadonlySet<string> = new Set(COLUNAS_PAGINA);
const KANBAN_COLS_SET: ReadonlySet<string> = new Set(KANBAN_COLS);

/** Shape mínimo lido/serializado — o resto do `ConfigState` da tela é ignorado aqui de propósito. */
export type ConfigLojaColab = {
  timezone: string;
  modo_baixa_estoque: string;
  modo_oc_rolo: string;
  explosao_envio_status: string;
  ref_exibir_status: string;
  markup_analise_faixa: boolean;
  leadtime: unknown;
  pcp_etapas: unknown;
  revenda_campos: unknown;
  ref_config: { partes?: unknown[] } | null;
  keywords: string;
  status_kanban: unknown;
  kanban_requisitos: unknown;
  kanban_requisitos_excecoes: unknown;
  revenda_kanban_colunas: unknown;
  revenda_kanban_requisitos: unknown;
  insumos_padrao: InsumoPadrao[];
  aprovar_custo_auto_por_versao: string;
  plan_tecido_oc_bloqueia_lancado: boolean;
  markup_modo: string;
  explosao_requisitos: string[];
  // Kanban PL configurável — Onda 1 (nov/2026): OPCIONAIS no shape porque a tela NÃO as gerencia ainda
  // (decisão travada: nada muda na tela até a Onda 3). `montarMudancas`/`rebasearBaseRaw` leem via a
  // index signature + `COLUNAS_PAGINA`; quando a tela passar a geri-las, viram obrigatórias.
  etapas_pl_kanban?: string[];
  etapas_pl_requisitos?: Record<string, string[]>;
  etapas_pl_automatico?: boolean;
  etapas_pl_aba_peca_teste_status?: string | null;
  // Reforma do Direcionamento (T1): OPCIONAIS no shape (mesma razão das etapas_pl_*: a tela da Config da Loja só passa a gerenciá-las
  // quando o drawer de regras entrar — T5; até lá `cfg[k]` e `baseUi[k]` são `undefined`, `igual` → não tocada, nada vai no payload).
  // `direcionamento_regras` = lista ORDENADA (cada item `{tipo, lojas, params}` ou `{tipo:'blocos', quantidade, limites, condicoes}` —
  // o shape fino é da T2, `src/lib/direcionamento/tipos.ts`); `direcionamento_leitura` = `{margem, limiar, opcao4x}` (chave ausente = default).
  direcionamento_regras?: unknown[];
  direcionamento_leitura?: { margem?: number; limiar?: number; opcao4x?: boolean };
  // % Loss padrão da loja (loss-geral T8): `null` = sem padrão (a linha nova nasce 0), `0` = padrão zero explícito. OPCIONAL no shape só para não quebrar
  // quem monta um `ConfigLojaColab` sem ela; a tela a gerencia (`undefined` ≡ `null` no diff — `igual` e `serializarColuna`).
  loss_padrao?: number | null;
  // Corvo (fase 2): "pode ir para" por coluna (`{ origem: [destinos] }`). OPCIONAIS no shape (mesma razão do `loss_padrao`: quem monta um `ConfigLojaColab` sem elas não quebra;
  // `undefined` ≡ `null` no diff); a tela as gerencia e as lê CRU do servidor.
  kanban_transicoes?: Record<string, string[]>;
  revenda_kanban_transicoes?: Record<string, string[]>;
  // Campos obrigatórios (Deploy E, Task 8): OPCIONAIS no shape pela mesma razão (`undefined` ≡ o padrão no diff: mapa vazio dos 2 fluxos / ligado); a tela as gerencia.
  obrig_colunas?: ObrigColunasMapa;
  obrig_exige_envio?: boolean;
  // Card nasce direto no Desenvolvimento (Deploy E, parte c / E4): opcionais no shape (`undefined` ≡ `false` via `normalizarNasceDev`).
  nasce_dev_pp?: boolean;
  nasce_dev_pa?: boolean;
  nasce_dev_pi?: boolean;
  // CQ do PCP (Deploy F, Tarefa 11): opcionais no shape (`undefined` ≡ o padrão da coluna via `normalizarCqPcp`).
  cq_pcp_pp?: boolean;
  cq_pcp_pa?: boolean;
  cq_pcp_pi?: boolean;
  cq_pcp_acessorios?: boolean;
  [k: string]: unknown;
};

/**
 * Serializa UMA coluna da tela pro valor que vai no payload da RPC — as MESMAS 3 regras hoje
 * inline no `mutationFn`/`keywordsParaPayload` (byte-a-byte, mesmos casos):
 * - `explosao_envio_status`/`ref_exibir_status`: "" (Aprovado/ausência) → `null` (mantém o
 *   fallback histórico sem gravar valor explícito).
 * - `ref_config`: sem `partes` (array) ou `partes` vazio → `null` (config "vazia" = comportamento
 *   histórico, sem objeto inerte gravado).
 * - `keywords`: string com só espaços (inclusive "") → `null`; senão o texto CRU (sem trim — igual
 *   ao `keywordsParaPayload`, que só decide null/mantém, nunca corta espaços do meio/bordas do que
 *   é gravado).
 * - `insumos_padrao`: a lista NORMALIZADA (`normalizarInsumosPadrao`: uuid minúsculo, cor "" → null, só as 3 chaves) — a
 *   mesma forma que a RPC grava; só a grafia diferente (caixa do uuid, chave extra) não conta como mudança.
 * - `etapas_pl_kanban`: sem as colunas em branco (rótulo apagado) — só labels de verdade vão para o banco.
 * - `loss_padrao`: número finito passa (inclusive 0); vazio/ausente/NaN/texto → `null` (= sem padrão; NUNCA 0 — vazio ≠ 0).
 * - `obrig_colunas`: SEMPRE os 2 fluxos (`proprio`, `comprado`), só chave do catálogo com coluna escrita, na ordem do catálogo (`normalizarObrigColunas`) — "Não exigir" é
 *   a chave AUSENTE, nunca texto vazio; `obrig_exige_envio`: só `false` desliga (ausente = ligado, o padrão do banco).
 * - `cq_pcp_*`: booleano; ausente/nulo/outro tipo = o padrão da coluna (PP/PA/PI ligados, Acessórios desligado — `normalizarCqPcp`).
 * - qualquer outra coluna: valor passa direto (`cfg[k]`).
 *
 * NÃO decide "mudou ou não" (isso é `montarMudancas`) — sempre devolve o valor PRONTO pro payload,
 * dado o valor da tela.
 */
export function serializarColuna(k: ColunaPagina | string, v: unknown): unknown {
  if (k === "explosao_envio_status" || k === "ref_exibir_status") {
    return typeof v === "string" && v.trim() !== "" ? v : null;
  }
  if (k === "ref_config") {
    const vazio = !v || typeof v !== "object" || !Array.isArray((v as { partes?: unknown }).partes) || ((v as { partes: unknown[] }).partes.length === 0);
    return vazio ? null : v;
  }
  if (k === "insumos_padrao") return normalizarInsumosPadrao(v);
  if (k === "loss_padrao") return typeof v === "number" && Number.isFinite(v) ? v : null;
  if (k === "obrig_colunas") return normalizarObrigColunas(v);
  if (k === "obrig_exige_envio") return normalizarExigeEnvio(v);
  if (k === "nasce_dev_pp" || k === "nasce_dev_pa" || k === "nasce_dev_pi") return normalizarNasceDev(v);
  if ((COLUNAS_CQ_PCP as readonly string[]).includes(k)) return normalizarCqPcp(k as ColunaCqPcp, v);
  // Etapas PL (Task 7): coluna em branco (rótulo apagado no campo) não é coluna — nunca vai para o banco (nem conta como mudança).
  if (k === "etapas_pl_kanban") return Array.isArray(v) ? v.filter((x) => typeof x !== "string" || x.trim() !== "") : v;
  if (k === "keywords") {
    // Revisão T3/T4 (I2): o banco faz `btrim` (T1 review M3) — o cliente espelha: grava APARADO, e
    // "Moda " e "Moda" são o MESMO valor (sem conflito/"atualizado" falso depois do próprio save).
    if (typeof v !== "string") return null;
    const t = v.trim();
    return t === "" ? null : t;
  }
  return v;
}

export type MontarMudancasArgs = {
  /** O que está NA TELA agora (rascunho do usuário). */
  cfg: ConfigLojaColab;
  /** O que a tela carregou/último merge aplicado (equivalente ao `cfgBaseRef` de hoje) — usado só
   * para decidir quais colunas GERAIS foram tocadas (`!igual(cfg[k], baseUi[k])`). */
  baseUi: ConfigLojaColab;
  /** Valor CRU do servidor (SELECT * de `tenant_config`, sem nenhum fallback de DEFAULTS aplicado)
   * — vira `base` para as colunas gerais tocadas. NUNCA usar um valor normalizado aqui: uma loja
   * com `status_kanban` NULL bateria pra sempre contra `DEFAULTS.status_kanban` (ver
   * `normalizarKanbanDefaults`, kanban-auto-config.ts) e a RPC recusaria com P0001/P0409 falso. */
  baseRaw: Record<string, unknown>;
  /** Base de comparação do kanban (mesmo `kanbanBase.cfg` de hoje) — as 5 colunas de kanban usam
   * `diffKanban`, não `igual` direto (mesma régua RP3 de sempre: kanban sai do diff genérico). */
  kanbanBaseCfg: KanbanColsValor;
};

export type MontarMudancasResult = {
  /** Só as colunas TOCADAS, já serializadas (`serializarColuna`) — payload de `_mudancas` da RPC. */
  mudancas: Record<string, unknown>;
  /** `_base` da RPC: o valor CRU do servidor para CADA chave que está em `mudancas` (nunca
   * DEFAULTS-normalizado). Toda chave de `mudancas` está em `base` (contrato da RPC, passo 2). */
  base: Record<string, unknown>;
};

/**
 * Monta `{mudancas, base}` para a RPC `salvar_config_loja`:
 * - Colunas GERAIS (as 17 menos as 5 de kanban): tocada = `!igual(cfg[k], baseUi[k])` (mesmo
 *   critério do merge 3-vias hoje, `mergeDraft`/`cfgBaseRef`). Tocada entra em `mudancas`
 *   SERIALIZADA (`serializarColuna`) e `base[k] = baseRaw[k] ?? null` (CRU, não normalizado).
 * - Colunas de KANBAN: usa `diffKanban(kanbanBaseCfg, pickKanban(cfg))` (mesma função de hoje,
 *   RP3) — o diff já devolve o valor ATUAL (não precisa `serializarColuna`, nenhuma das 5 colunas
 *   de kanban tem regra de serialização especial). Cada coluna do diff entra em `mudancas` e
 *   `base[k] = baseRaw[k] ?? null`.
 * - Toda chave de `mudancas` tem um par em `base` (nunca uma sem a outra) — invariante conferida
 *   nos testes e pelo contrato da RPC (passo 2: "Toda chave de `_mudancas` TEM de estar em `_base`").
 */
export function montarMudancas({ cfg, baseUi, baseRaw, kanbanBaseCfg }: MontarMudancasArgs): MontarMudancasResult {
  const mudancas: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};

  for (const k of COLUNAS_PAGINA) {
    if (KANBAN_COLS_SET.has(k)) continue; // kanban vai pelo diff abaixo, não por `igual`
    // Revisão T3/T4 (I2): "tocada" = muda o que o BANCO grava (serializado) — só espaço nas pontas, ou
    // "" vs null, não é mudança (nem vai no payload).
    if (!igual(serializarColuna(k, cfg[k]), serializarColuna(k, baseUi[k]))) {
      mudancas[k] = serializarColuna(k, cfg[k]);
      base[k] = baseRaw[k] ?? null;
    }
  }

  const diff = diffKanban(kanbanBaseCfg, pickKanban(cfg));
  for (const c of Object.keys(diff) as KanbanCol[]) {
    mudancas[c] = diff[c];
    base[c] = baseRaw[c] ?? null;
  }

  return { mudancas, base };
}

/**
 * Rebase de `baseRaw` (a base CRUA guardada localmente, equivalente ao futuro `baseRawRef` da
 * T3) depois de aplicar um `rawFresh` (releitura do servidor — refetch pós-P0409, ou eco de
 * Realtime). Regra: colunas EM CONFLITO (`emConflito`, tipicamente vindas de `colunasDoErro`)
 * NÃO re-baseiam — ficam com o valor de `anterior` até o usuário resolver ("manter meu"/"usar o
 * novo" na T4); toda outra coluna da lista branca adota o `rawFresh`.
 *
 * `protegidoKanban`: espelha `kanbanProtegidoRef` de hoje — enquanto um save com diff de kanban
 * está EM VOO (ou houve falha parcial), as 5 colunas de kanban NÃO re-baseiam de `rawFresh`
 * mesmo fora de `emConflito` (o eco do Realtime do PRÓPRIO save, ou de uma falha parcial, não
 * pode fazer a base local convergir para um valor que ainda não é definitivo). Fora dessa janela
 * (`protegidoKanban=false`), kanban re-baseia como qualquer outra coluna (sujeito só a
 * `emConflito`).
 */
export function rebasearBaseRaw(
  anterior: Record<string, unknown>,
  rawFresh: Record<string, unknown>,
  emConflito: ReadonlySet<string>,
  protegidoKanban: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...anterior };
  for (const k of COLUNAS_PAGINA) {
    if (emConflito.has(k)) continue;
    if (protegidoKanban && KANBAN_COLS_SET.has(k)) continue;
    out[k] = (rawFresh as Record<string, unknown>)[k] ?? null;
  }
  return out;
}

/** Rótulos PT das colunas da página — usados no banner de conflito/atualização (T4) e nas
 * mensagens de erro. Espelham o título do card/bloco que a tela mostra hoje. */
const ROTULOS: Record<string, string> = {
  timezone: "Fuso horário",
  modo_baixa_estoque: "Baixa de estoque",
  modo_oc_rolo: "Modo de OC/rolo",
  explosao_envio_status: "Envio à Explosão",
  ref_exibir_status: "Revelar REF",
  markup_analise_faixa: "Análise de markup por faixa",
  leadtime: "Leadtime",
  pcp_etapas: "Etapas do PCP",
  revenda_campos: "Fluxo de Revenda — campos",
  ref_config: "Formato da REF",
  keywords: "Keywords",
  status_kanban: "Colunas do kanban",
  kanban_requisitos: "Requisitos do kanban",
  kanban_requisitos_excecoes: "Exceções dos requisitos",
  revenda_kanban_colunas: "Fluxo de Revenda — colunas",
  revenda_kanban_requisitos: "Fluxo de Revenda — requisitos",
  insumos_padrao: "Insumos padrão",
  aprovar_custo_auto_por_versao: "Aprovação automática de custo",
  plan_tecido_oc_bloqueia_lancado: "Bloqueio de OC em modelo lançado",
  markup_modo: "Modo de markup",
  direcionamento_regras: "Regras do Direcionamento",
  direcionamento_leitura: "Leitura da proporção (Direcionamento)",
  loss_padrao: "% Loss padrão",
  kanban_transicoes: "Pode ir para (kanban)",
  revenda_kanban_transicoes: "Fluxo de Revenda — pode ir para",
  explosao_requisitos: "Requisitos do Envio à Explosão",
  obrig_colunas: "Campos obrigatórios",
  obrig_exige_envio: "Exigir também ao enviar",
  nasce_dev_pp: "Nascer no Desenvolvimento — PP (Produção Própria)",
  nasce_dev_pa: "Nascer no Desenvolvimento — PA (Produto Acabado)",
  nasce_dev_pi: "Nascer no Desenvolvimento — PI (Produto Importado)",
  cq_pcp_pp: "CQ do PCP — PP (Produção Própria)",
  cq_pcp_pa: "CQ do PCP — PA (Produto Acabado)",
  cq_pcp_pi: "CQ do PCP — PI (Produto Importado)",
  cq_pcp_acessorios: "CQ do PCP — Acessórios",
  etapas_pl_kanban: "Etapas do PL (colunas)",
  etapas_pl_requisitos: "Requisitos das Etapas PL",
  etapas_pl_automatico: "Kanban PL automático",
  etapas_pl_aba_peca_teste_status: "Aba Peça Teste a partir de",
  tab_labels: "Nomes das abas",
  campos_editaveis: "Campos editáveis",
};

/** Rótulo PT de uma coluna (fallback: a própria chave, se desconhecida). */
export function rotuloColuna(k: string): string {
  return ROTULOS[k] ?? k;
}

/**
 * Parseia o `details` de um erro PostgREST do P0409 `conflito_versao: config_loja` (RPC passo 6:
 * `RAISE ... USING ERRCODE='P0409', DETAIL = array_to_string(v_conf, ',')`) — lista ASCII
 * separada por vírgula das colunas em conflito. Aceita o erro em qualquer forma comum que chega
 * do cliente Supabase/PostgREST (`{code,message,details}` ou `{code,message,detail}`, chaves
 * PT/EN já vistas no repo) e devolve só as colunas que SÃO da lista branca da página (ruído/typo
 * no `details` não vaza pro banner). Vazio se não for esse erro ou não houver `details`.
 */
export function colunasDoErro(e: unknown, aceitas: readonly string[] = COLUNAS_PAGINA): string[] {
  if (!e || typeof e !== "object") return [];
  const code = (e as Record<string, unknown>).code;
  if (code !== "P0409") return [];
  const msg = String((e as Record<string, unknown>).message ?? "");
  if (!msg.startsWith("conflito_versao")) return [];
  const raw =
    (e as Record<string, unknown>).details ??
    (e as Record<string, unknown>).detail ??
    (e as Record<string, unknown>).DETAIL;
  if (typeof raw !== "string" || raw.trim() === "") return [];
  // T5: a janela "Nomenclaturas" passa a SUA lista (tab_labels/campos_editaveis); default = as 17 da página.
  const aceitasSet: ReadonlySet<string> = aceitas === COLUNAS_PAGINA ? COLUNAS_PAGINA_SET : new Set(aceitas);
  return raw
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c !== "" && aceitasSet.has(c));
}

// ── T5: janela "Nomenclaturas" (tab_labels / campos_editaveis) ─────────────────────────────────────
/** As 2 colunas da janela Nomenclaturas (RPC `salvar_config_loja`, mesma lista branca). */
export const COLUNAS_NOMENCLATURAS = ["tab_labels", "campos_editaveis"] as const;
export type ColunaNomenclatura = (typeof COLUNAS_NOMENCLATURAS)[number];

/** Mapa de nomes como é GRAVADO: só nomes não vazios, sem espaços nas pontas (em branco = nome padrão). */
export function limparNomes(m: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m ?? {})) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

export type ConflitoNome = { path: string; meu: string | undefined; dele: string | undefined };

/**
 * Merge 3-vias POR NOME de um mapa de nomenclaturas (P-123 A). `base` = o que a janela carregou (ou o último
 * servidor já fundido), `meu` = o rascunho, `fresh` = o servidor agora. Nome que eu NÃO mexi adota o servidor;
 * nome que eu mexi fica meu — e vira CONFLITO só se o servidor também o mudou para outro valor (convergido não
 * conta). Comparação sobre os mapas LIMPOS (`limparNomes`: vazio = nome padrão = ausente).
 * `prefixo` monta o `path` do conflito (ex.: "nom:tab:" → "nom:tab:producao").
 */
export function mesclarNomes(
  base: Record<string, unknown> | null | undefined,
  meu: Record<string, unknown> | null | undefined,
  fresh: Record<string, unknown> | null | undefined,
  prefixo: string,
): { valor: Record<string, string>; conflitos: ConflitoNome[]; atualizados: string[] } {
  const b = limparNomes(base), m = limparNomes(meu), f = limparNomes(fresh);
  const valor: Record<string, string> = {};
  const conflitos: ConflitoNome[] = [];
  const atualizados: string[] = [];
  for (const k of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(f)])) {
    const tocado = m[k] !== b[k];
    let v: string | undefined;
    if (!tocado) {
      v = f[k];
      if (f[k] !== b[k]) atualizados.push(k);
    } else {
      v = m[k];
      if (f[k] !== b[k] && f[k] !== m[k]) conflitos.push({ path: `${prefixo}${k}`, meu: m[k], dele: f[k] });
    }
    if (v !== undefined) valor[k] = v;
  }
  return { valor, conflitos, atualizados };
}

// Re-exporta `jsonCanonico` (usado por `montarMudancas`/`diffKanban` internamente e útil para
// quem escreve testes de paridade contra o payload de hoje) sem duplicar a implementação.
export { jsonCanonico };
