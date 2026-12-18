/**
 * CORVO (Fase 1) — QUEM pode cada item que o corvo cita e se o item está editável AGORA (desenho §5.5; plano T2).
 *
 * PURO (zero React, zero Supabase): recebe `canEdit`/`canView` (do `useAuth`) e as travas do Sheet (montadas pelo hook da T5) e devolve
 * fatos. Nada aqui consulta o banco: a lista de NOMES de "quem pode" vem da RPC da T3, que usa o MESMO mapa abaixo.
 *
 * `PAGINA_DA_CONDICAO` é a coluna `pagina` da seção (c) do `t0-baseline.md` (que VENCE o plano nas permissões: D1–D5, D7) + as 3
 * pseudo-chaves das pendências do Enviar à Explosão. É o ESPELHO TS do `_corvo_mapa_permissao()` SQL da T3 (anti-drift na T3).
 *
 * Cada regra tem até TRÊS pernas (todas as presentes têm de valer — E):
 *   • `qualquer`    — basta EDITAR uma das páginas (o "nem ganha, nem perde" de `permissoes-sheet.ts`);
 *   • `todas`       — precisa EDITAR todas (D4: o preço de venda exige a chave de preço E o Planejamento);
 *   • `verQualquer` — precisa VER ao menos uma (D5: valor da M.O. = editar Planejamento E ver algum custo; "ver" não é "editar").
 * Admin da loja passa em toda página EXCETO nas de `PAGINAS_SEM_BYPASS_ADMIN`; isso já vem resolvido no `canEdit`/`canView` do
 * `useAuth` — aqui só se aplica a regra sobre o predicado que o chamador entrega. Super admin NÃO conta como "quem pode" (§5.5).
 *
 * Duas chaves mudam de regra conforme o card/loja (`CtxItem`): a grade da REVENDA é compartilhada (Plan OU Dev; interno e importado =
 * só Dev — D7) e a Coleção sem OTB é texto livre (só o Planejamento edita; com OTB é um select compartilhado).
 */
import { CHAVES_VER_CUSTOS } from "@/lib/mao-obra";
import { normalizarOrigem } from "@/lib/origem";
import { alvoDaCondicao } from "./alvos";

const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";

export type RegraPagina = {
  qualquer?: readonly string[];
  todas?: readonly string[];
  verQualquer?: readonly string[];
};

/** O que muda a regra de uma chave: a origem do card (grade) e se a loja tem OTB (Coleção). Omitido = interno, com OTB. */
export type CtxItem = { origem?: string | null; otb?: boolean };

/**
 * Espelho literal de `ehPaginaSemBypassAdmin` (`useAuth.tsx:22-25`): páginas em que o admin da loja NÃO passa pelo bypass (só quem
 * tem a permissão explícita; super admin direto). `integracao` vale também com o prefixo `integracao:` (as seções dela). O SQL da T3
 * (`_pode_editar_preco` etc.) tem de aplicar o mesmo: usar `user_can_edit` listaria admins que NÃO conseguem editar o preço.
 */
export const PAGINAS_SEM_BYPASS_ADMIN = [
  "criacao_planejamento:preco_venda",
  "criacao_planejamento:preco_atacado",
  "criacao_planejamento:fechar_custo",
  "criacao_planejamento:fechar_preco",
  "integracao",
  "exportar_dados",
] as const;

const qualquer = (...paginas: string[]): RegraPagina => ({ qualquer: paginas });

function regras(chaves: readonly string[], r: RegraPagina): [string, RegraPagina][] {
  return chaves.map((k) => [k, r]);
}

export const PAGINA_DA_CONDICAO: Record<string, RegraPagina> = Object.fromEntries([
  // Informações Gerais e Anexos compartilhados: Planejamento OU Desenvolvimento
  ...regras(
    ["categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida", "anexo_croqui", "desenho_tecnico_anexado", "anexo_modelo"],
    qualquer(PLAN, DEV),
  ),
  // só Desenvolvimento: equipe/cronograma, modelista, BOM (tecidos, aviamentos), grade (interno/importado), CAD, ficha de medida, Enviar à Explosão
  ...regras(
    ["tecido_planejado", "tecido_com_variante", "aviamento_definido", "grade_preenchida", "grade_todas_variantes", "cad_preenchido", "modelista_definido", "piloteiro_definido", "data_desenho_tecnico", "data_aprovacao", "ficha_medida_anexada", "enviado_cad"],
    qualquer(DEV),
  ),
  // só Planejamento
  ...regras(["ordem_criacao_enviada", "lancado", "data_lancamento_preenchida"], qualquer(PLAN)),
  // D4: preço de venda = a chave de preço E o Planejamento (interno e comprado)
  ...regras(["preco_venda_preenchido"], { todas: ["criacao_planejamento:preco_venda", PLAN] }),
  // D5: valor da M.O. = editar o Planejamento E ver algum dos custos (`podeEditarValorMO`)
  ...regras(["servico_mo_preenchido"], { todas: [PLAN], verQualquer: CHAVES_VER_CUSTOS }),
  // aprovar M.O. (decisão do Sheet, mas com permissão própria)
  ...regras(["servico_aprovado", "servico_mo_decidido"], qualquer("producao_servico_aprovacao")),
  ...regras(["peca_teste_aprovada"], qualquer("criacao_planejamento:peca_teste")),
  // cumpridas em OUTRA tela
  ...regras(["enviado_para_pcp", "separar_enviar_preenchido"], qualquer("producao_explosao")),
  ...regras(["servico_finalizado", "grade_cortada_lancada"], qualquer("producao_terceirizados")),
  ...regras(["cq_confirmado", "cq_pos_confirmado", "cq_liberado"], qualquer("producao_cq")),
  ...regras(["direcionamento_feito"], qualquer("producao_direcionamento")),
  // pseudo-chaves das pendências do Enviar à Explosão (não são condição do catálogo; a T3 só as aceita para quem já abre o Sheet)
  ...regras(["__sheet_plan"], qualquer(PLAN)),
  ...regras(["__sheet_dev"], qualquer(DEV)),
  ...regras(["__sheet_compartilhado"], qualquer(PLAN, DEV)),
]);

/** Variantes (só valem para a própria chave). */
const REGRA_GRADE_REVENDA: RegraPagina = qualquer(PLAN, DEV);
const REGRA_COLECAO_TEXTO_LIVRE: RegraPagina = qualquer(PLAN);

function conhecida(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(PAGINA_DA_CONDICAO, key);
}

/** A regra de `key` para este card/loja; chave desconhecida → `undefined` (o corvo não trava o que não conhece). */
export function regraDoItem(key: string, ctx?: CtxItem): RegraPagina | undefined {
  if (!conhecida(key)) return undefined;
  if ((key === "grade_preenchida" || key === "grade_todas_variantes") && normalizarOrigem(ctx?.origem) === "revenda") return REGRA_GRADE_REVENDA;
  if (key === "colecao_preenchida" && ctx?.otb === false) return REGRA_COLECAO_TEXTO_LIVRE;
  return PAGINA_DA_CONDICAO[key];
}

/**
 * O usuário pode preencher este item (pela PERMISSÃO — as travas do momento são de `itemEditavelAgora`)? Chave desconhecida = `true`.
 * `canEdit`/`canView` são os do `useAuth` (já com o bypass do admin e a exceção das páginas sem bypass).
 */
export function usuarioPodeItem(
  key: string,
  canEdit: (pagina: string) => boolean,
  canView: (pagina: string) => boolean,
  ctx?: CtxItem,
): boolean {
  const r = regraDoItem(key, ctx);
  if (!r) return true;
  if (r.qualquer?.length && !r.qualquer.some(canEdit)) return false;
  if (r.todas?.length && !r.todas.every(canEdit)) return false;
  if (r.verQualquer?.length && !r.verQualquer.some(canView)) return false;
  return true;
}

/**
 * As travas do Sheet NO MOMENTO (montadas pelo hook da T5 com os valores de `PlanejamentoDetail`):
 * `sheetSomenteLeitura`/`planBloqueado`/`devBloqueado`/`compartilhadoBloqueado` são as de `resolverPermissoesSheet` — `devBloqueado`
 * JÁ embute o "enviado à Explosão sem apertar Editar" (`!podeEditarDev || (enviadoCad && !editandoDev)`); `enviadoCad` é o `enviado_cad`
 * CRU do card; `reprovado` = status Reprovado; `custoFechado` = Fechamento do custo; `travaIntegracao` = colunas travadas pela Integração.
 */
export type TravasSheet = {
  sheetSomenteLeitura: boolean;
  planBloqueado: boolean;
  devBloqueado: boolean;
  compartilhadoBloqueado: boolean;
  enviadoCad: boolean;
  reprovado: boolean;
  custoFechado: boolean;
  travaIntegracao: ReadonlySet<string>;
};

const MOTIVO_ENVIADO = "travado porque o card já foi enviado à Explosão";
const MOTIVO_REPROVADO = "travado porque o card está Reprovado";
const MOTIVO_CUSTO_FECHADO = "travado porque o custo está fechado";
const MOTIVO_INTEGRACAO = "travado pela Integração";

/** Itens que o `custoFechado` trava (a M.O. e o preço de venda). */
const TRAVADOS_PELO_CUSTO_FECHADO: ReadonlySet<string> = new Set(["servico_mo_preenchido", "preco_venda_preenchido"]);

/**
 * Itens que NÃO são condição do catálogo mas têm trava própria. `ref` é a pendência "escrever a REF" do Enviar à Explosão: campo do
 * Desenvolvimento (a PERMISSÃO dele é a pseudo-chave `__sheet_dev`), travado pela Integração quando a coluna `ref` está travada.
 */
const ITEM_EXTRA: Record<string, { classe: ClasseTrava; integracao: string }> = {
  ref: { classe: "dev", integracao: "ref" },
};

type ClasseTrava = "plan" | "dev" | "compartilhado";

/** Qual trava de PERMISSÃO do Sheet olha esta regra: plan-only → plan; dev-only → dev; as duas → compartilhado; outra página → nenhuma. */
function classeDaRegra(r: RegraPagina): ClasseTrava | null {
  const pags = new Set([...(r.qualquer ?? []), ...(r.todas ?? [])]);
  const plan = pags.has(PLAN);
  const dev = pags.has(DEV);
  if (plan && dev) return "compartilhado";
  if (plan) return "plan";
  if (dev) return "dev";
  return null;
}

/**
 * O item está editável AGORA? `motivo` (PT) só quando é uma TRAVA (reprovado, enviado, custo fechado, Integração); quando é falta de
 * PERMISSÃO (`planBloqueado`/`devBloqueado`/`compartilhadoBloqueado`/`sheetSomenteLeitura`) devolve `editavel: false` com `motivo: null` —
 * quem fala disso é a frase "você não tem permissão…" (`fraseItem`, a partir de `usuarioPodeItem`).
 * Precedência: Reprovado > enviado à Explosão (só chave do Desenvolvimento, e só se o `devBloqueado` o confirma) > custo fechado >
 * Integração > permissão. Item cumprido em OUTRA tela e chave desconhecida: sempre editável (o Sheet não os trava).
 */
export function itemEditavelAgora(key: string, t: TravasSheet, ctx?: CtxItem): { editavel: boolean; motivo: string | null } {
  const ok = { editavel: true, motivo: null };
  if (alvoDaCondicao(key).tipo === "outra_tela") return ok;

  const extra = Object.prototype.hasOwnProperty.call(ITEM_EXTRA, key) ? ITEM_EXTRA[key] : undefined;
  const regra = regraDoItem(key, ctx);
  if (!regra && !extra) return ok;
  const classe: ClasseTrava | null = extra ? extra.classe : regra ? classeDaRegra(regra) : null;

  if (t.reprovado) return { editavel: false, motivo: MOTIVO_REPROVADO };
  if (classe === "dev" && t.enviadoCad && t.devBloqueado) return { editavel: false, motivo: MOTIVO_ENVIADO };
  if (t.custoFechado && TRAVADOS_PELO_CUSTO_FECHADO.has(key)) return { editavel: false, motivo: MOTIVO_CUSTO_FECHADO };
  if (extra && t.travaIntegracao.has(extra.integracao)) return { editavel: false, motivo: MOTIVO_INTEGRACAO };

  if (classe !== null && t.sheetSomenteLeitura) return { editavel: false, motivo: null };
  const bloqueadoPorPermissao =
    classe === "plan" ? t.planBloqueado : classe === "dev" ? t.devBloqueado : classe === "compartilhado" ? t.compartilhadoBloqueado : false;
  return bloqueadoPorPermissao ? { editavel: false, motivo: null } : ok;
}
