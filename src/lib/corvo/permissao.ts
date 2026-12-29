/**
 * CORVO (Fase 1) — QUEM pode cada item que o corvo cita e se o item está editável AGORA (desenho §5.5; plano T2).
 *
 * PURO (zero React, zero Supabase): recebe `canEdit`/`canView` (do `useAuth`) e as travas do Sheet (montadas pelo hook da T5) e devolve
 * fatos. Nada aqui consulta o banco: a lista de NOMES de "quem pode" vem da RPC da T3, que usa o MESMO mapa abaixo.
 *
 * `PAGINA_DA_CONDICAO` é a coluna `pagina` da seção (c) do `t0-baseline.md` (que VENCE o plano nas permissões: D1–D5, D7) + as 3
 * pseudo-chaves das pendências do Enviar à Explosão, COM 3 ajustes da revisão da T3 (18/dez) que a seção (c) agora também registra:
 * a regra é "o que o servidor aceita E o que a pessoa citada consegue USAR (precisa ter a TELA onde resolve)" — `lancado` = (Planejamento OU
 * Lançamentos) E ver o Planejamento; `servico_aprovado`/`servico_mo_decidido` = a permissão própria E abrir o Sheet; `servico_finalizado`/
 * `grade_cortada_lancada` = só `producao_terceirizados` (o servidor também aceita `producao_etapas`, mas quem só tem Etapas não abre a tela).
 * É o ESPELHO TS do `_corvo_mapa_permissao()` SQL da T3 (anti-drift na T3).
 *
 * Cada regra tem até TRÊS pernas (todas as presentes têm de valer — E):
 *   • `qualquer`    — basta EDITAR uma das páginas (o "nem ganha, nem perde" de `permissoes-sheet.ts`);
 *   • `todas`       — precisa EDITAR todas (D4: o preço de venda exige a chave de preço E o Planejamento);
 *   • `verQualquer` — precisa VER ao menos uma (D5: valor da M.O. = editar Planejamento E ver algum custo; "ver" não é "editar"; a "porta"
 *     do Sheet em aprovar/decidir M.O.: ver o Planejamento OU o Desenvolvimento; e Lançar: ver o Planejamento).
 * Admin da loja passa em toda página EXCETO nas de `PAGINAS_SEM_BYPASS_ADMIN`; isso já vem resolvido no `canEdit`/`canView` do
 * `useAuth` — aqui só se aplica a regra sobre o predicado que o chamador entrega. Super admin NÃO conta como "quem pode" (§5.5).
 *
 * Algumas chaves mudam de regra conforme o card/loja (`CtxItem`): a grade da REVENDA é compartilhada (Plan OU Dev; interno e importado =
 * só Dev — D7), a Coleção sem OTB é texto livre (só o Planejamento edita; com OTB é um select compartilhado) e Cor base / Cor apelido da REVENDA são do Produto Acabado/Importado (999600).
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
  "criacao_planejamento:fechar_lacrado", // Lacrado (dez/2026): fechar/reabrir o produto; o admin da loja NÃO passa (`useAuth.tsx`, `_pode_editar_preco`)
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
    [
      "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida",
      "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido", "keywords_preenchidas", "fornecedor_definido",
      "anexo_croqui", "desenho_tecnico_anexado", "anexo_modelo", "fotos_referencia_anexadas",
    ],
    qualquer(PLAN, DEV),
  ),
  // só Desenvolvimento: equipe/cronograma, modelista/molde, REF, BOM (tecidos, aviamentos, insumos), grade (interno/importado), CAD, ficha de medida, Enviar à Explosão, Ajustes na Prova (Resolver)
  ...regras(
    [
      "tecido_planejado", "tecido_com_variante", "aviamento_definido", "insumo_definido", "grade_preenchida", "grade_todas_variantes",
      "cad_preenchido", "modelista_definido", "molde_preenchido", "ref_preenchida", "piloteiro_definido", "data_desenho_tecnico",
      "data_aprovacao", "ficha_medida_anexada", "enviado_cad", "ajustes_prova_resolvidos",
    ],
    qualquer(DEV),
  ),
  // só Planejamento
  ...regras(
    [
      "ordem_criacao_enviada", "data_lancamento_preenchida", "data_lancamento_real_preenchida",
      "ncm_preenchido", "titulo_pagina_preenchido", "descricao_produto_preenchida", "peso_preenchido", "dimensoes_preenchidas", "skus_gerados",
    ],
    qualquer(PLAN),
  ),
  // Shooting por cor (`shooting_definir` exige criacao_planejamento OU producao_lancamentos)
  ...regras(["shooting_feito"], qualquer(PLAN, "producao_lancamentos")),
  // Lançar: o servidor aceita QUEM EDITA o Planejamento OU Lançamentos (`lancar_modelo` → `_seg_exige_pagina('criacao_planejamento','producao_lancamentos')`),
  // mas o botão só existe no Sheet e no foguete da lista, os dois DENTRO do Planejamento: quem é citado precisa também VER o Planejamento.
  // ⚠️ Quem tem `producao_lancamentos` (e vê o Planejamento) PODE o item mas não vê o botão no Sheet (o foguete mora no card da lista).
  ...regras(["lancado"], { qualquer: [PLAN, "producao_lancamentos"], verQualquer: [PLAN] }),
  // D4: preço de venda e preço anterior = a chave de preço varejo E o Planejamento (interno e comprado)
  ...regras(["preco_venda_preenchido", "preco_anterior_preenchido"], { todas: ["criacao_planejamento:preco_venda", PLAN] }),
  // Preço de atacado = a chave de preço atacado E o Planejamento
  ...regras(["preco_atacado_preenchido"], { todas: ["criacao_planejamento:preco_atacado", PLAN] }),
  // Fechamento (custo, preço varejo, preço atacado) e Lacrado = chave própria sem bypass de admin E Planejamento
  ...regras(["custo_fechado"], { todas: ["criacao_planejamento:fechar_custo", PLAN] }),
  ...regras(["preco_varejo_fechado", "preco_atacado_fechado"], { todas: ["criacao_planejamento:fechar_preco", PLAN] }),
  ...regras(["lacrado_fechado"], { todas: ["criacao_planejamento:fechar_lacrado", PLAN] }),
  // D5: valor da M.O. = editar o Planejamento E ver algum dos custos (`podeEditarValorMO`)
  ...regras(["servico_mo_preenchido"], { todas: [PLAN], verQualquer: CHAVES_VER_CUSTOS }),
  // aprovar M.O. (decisão do Sheet, mas com permissão própria): quem decide tem de ABRIR o Sheet — a "porta" (ver Planejamento OU Desenvolvimento)
  // vale também para quem é CITADO (a RPC da T3 usa a mesma regra para o chamador e para os candidatos). Quem aprova M.O. e só VÊ o
  // Desenvolvimento continua citado (a porta aceita Planejamento OU Desenvolvimento) — aceito de propósito.
  ...regras(["servico_aprovado", "servico_mo_decidido"], { qualquer: ["producao_servico_aprovacao"], verQualquer: [PLAN, DEV] }),
  ...regras(["peca_teste_aprovada"], qualquer("criacao_planejamento:peca_teste")),
  // cumpridas em OUTRA tela
  ...regras(["enviado_para_pcp", "separar_enviar_preenchido"], qualquer("producao_explosao")),
  // só PCP › Serviços: `salvar_terceirizados` também aceita `producao_etapas`, mas quem só tem Etapas não abre PCP › Serviços (com o módulo `etapas_pl`
  // desligado não há tela; ligado, o quadro só lista card com `status_etapa_pl` e o link do corvo, `/pcp/servicos`, nega o acesso) — não é citado
  ...regras(["servico_finalizado", "grade_cortada_lancada"], qualquer("producao_terceirizados")),
  ...regras(["cq_confirmado", "cq_pos_confirmado", "cq_liberado"], qualquer("producao_cq")),
  ...regras(["direcionamento_feito"], qualquer("producao_direcionamento")),
  // Os 4 campos da Integração (999600, Task 16). REF / SKU: a seção Códigos é dividida (a REF é do Desenvolvimento; o "Tamanho em" e o SKU, do Planejamento) → Planejamento OU Desenvolvimento.
  // Preço de custo: a seção Preço e Custos, vizinha da M.O. → editar o Planejamento E ver algum custo. Cor base / Cor apelido: no card INTERNO são as cores do cadastro do tecido (editar `cadastro_tecidos`);
  // no REVENDA, as variantes do produto (`REGRA_COR_REVENDA`, variante `revenda` do mapa do banco).
  ...regras(["ref_sku_definidos"], qualquer(PLAN, DEV)),
  ...regras(["preco_custo_calculado"], { todas: [PLAN], verQualquer: CHAVES_VER_CUSTOS }),
  ...regras(["cor_base_definida", "cor_apelido_definida"], qualquer("cadastro_tecidos")),
  // pseudo-chaves das pendências do Enviar à Explosão (não são condição do catálogo; a T3 só as aceita para quem já abre o Sheet)
  ...regras(["__sheet_plan"], qualquer(PLAN)),
  ...regras(["__sheet_dev"], qualquer(DEV)),
  ...regras(["__sheet_compartilhado"], qualquer(PLAN, DEV)),
]);

/** Variantes (só valem para a própria chave). */
const REGRA_GRADE_REVENDA: RegraPagina = qualquer(PLAN, DEV);
const REGRA_COLECAO_TEXTO_LIVRE: RegraPagina = qualquer(PLAN);
/** Cor base / Cor apelido do card REVENDA: as cores são as variantes do produto → quem edita o Produto Acabado ou o Produto Importado (o banco só tem a variante `revenda`: o importado cai na regra do interno; ver o relatório da Task 16). */
const REGRA_COR_REVENDA: RegraPagina = qualquer("criacao_produto_acabado", "criacao_produto_importado");

function conhecida(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(PAGINA_DA_CONDICAO, key);
}

/** A regra de `key` para este card/loja; chave desconhecida → `undefined` (o corvo não trava o que não conhece). */
export function regraDoItem(key: string, ctx?: CtxItem): RegraPagina | undefined {
  if (!conhecida(key)) return undefined;
  if ((key === "grade_preenchida" || key === "grade_todas_variantes") && normalizarOrigem(ctx?.origem) === "revenda") return REGRA_GRADE_REVENDA;
  if ((key === "cor_base_definida" || key === "cor_apelido_definida") && normalizarOrigem(ctx?.origem) === "revenda") return REGRA_COR_REVENDA;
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
 * `sheetSomenteLeitura`/`planBloqueado`/`devBloqueado`/`compartilhadoBloqueado` são as de `resolverPermissoesSheet`.
 *   • `podeEditarDev` = `canEdit("criacao_desenvolvimento")` (o `podeEditarDev` do Sheet). `devBloqueado` mistura DUAS causas —
 *     `!podeEditarDev || (enviadoCad && !editandoDev)` — e só `podeEditarDev` as separa: sem ele o corvo diria "travado porque o card já
 *     foi enviado à Explosão" (e mandaria apertar "Editar") a quem NÃO tem a permissão (a tela, `motivoTravaDev`, dá a falta de
 *     permissão prioridade). Com `podeEditarDev=false` o bloqueio é de PERMISSÃO: `editavel:false` e `motivo:null`.
 *   • `compartilhadoBloqueado` (= `!(podeEditarPlanejamento || !devBloqueado)`) com `podeEditarDev=true` só pode vir do envio à Explosão
 *     (a tela: "use o botão Editar"); com `podeEditarDev=false`, de falta de permissão.
 *   • `enviadoCad` é o `enviado_cad` CRU do card.
 *   • `reprovado` = o card está Reprovado NA POSIÇÃO QUE O GATE LÊ: `ehReprovadoNoGate(status_desenvolvimento, status_planejamento)`
 *     (`src/lib/reprovado.ts`), a mesma regra de `gateEnvioExplosao().reprovado` e de `refVisivelFicha`. NÃO é `kanbanCard.isReprovado`
 *     (`useFichaKanban.ts`: só o status do Dev, só para abrir o "Motivo do Cancelamento"). Só trava `ref` e `enviado_cad`.
 *   • `custoFechado` = Fechamento do custo (`estaFechado(fechamento.custo)`); `varejoFechado` = Fechamento do preço VAREJO
 *     (`estaFechado(fechamento.preco_varejo)`) — o preço de venda NÃO trava pelo custo fechado.
 *   • `travaIntegracao` = as colunas travadas pela Integração (`travaIntegracao` do Sheet; só `ref` e `preco_venda` são lidas aqui).
 */
export type TravasSheet = {
  sheetSomenteLeitura: boolean;
  planBloqueado: boolean;
  devBloqueado: boolean;
  compartilhadoBloqueado: boolean;
  podeEditarDev: boolean;
  enviadoCad: boolean;
  reprovado: boolean;
  custoFechado: boolean;
  varejoFechado: boolean;
  travaIntegracao: ReadonlySet<string>;
  /**
   * Lacrado (T5): o texto que a tela mostra quando a GRADE está travada pelo lacre — `textoGradeLacrada(lacre)` (`src/lib/lacrado.ts`),
   * `null`/omitido = produto não lacrado. Só trava `grade_preenchida`/`grade_todas_variantes`, e POR ÚLTIMO: a tela só mostra o aviso do
   * lacre quando não há outra causa (`BomSecoes`: `ficha.podeEditar`; `RevendaSetores`: `!motivoSomenteLeitura`).
   */
  motivoGradeLacrada?: string | null;
};

const MOTIVO_ENVIADO = "travado porque o card já foi enviado à Explosão";
const MOTIVO_REPROVADO = "travado porque o card está Reprovado";
const MOTIVO_CUSTO_FECHADO = "travado porque o custo está fechado";
const MOTIVO_PRECO_FECHADO = "travado porque o preço de venda está fechado";
const MOTIVO_INTEGRACAO = "travado pela Integração";

/**
 * O caso `editavel:false` + `motivo:null` + `usuarioPodeItem:true` (aprovar M.O. por quem só tem a permissão de aprovar e vê o Sheet só-leitura;
 * Lançar por quem só tem `producao_lancamentos` — o foguete mora na lista): NÃO é falta de permissão ("você não tem permissão…" seria falso) nem
 * uma trava com motivo da tela. Frase própria (texto novo, a validar pelo dono): o hook a põe no `motivo` do item.
 */
export const MOTIVO_SO_VER_AQUI = "nesta tela você só consegue ver este item";

/** Pendência que a tela só INFORMA (ex.: "Grade cor × tamanho indisponível": o módulo da loja está desligado): não há campo para preencher. Nunca "você pode preencher". */
export const MOTIVO_NADA_A_PREENCHER = "não há o que preencher nesta tela";

/** As seções do Sheet que só existem para quem VÊ o Desenvolvimento (`vis`: `fichaVisivel && …`). A grade do COMPRADO (`grade_revenda`) não é daqui: tem fonte própria. */
export const SECOES_DA_FICHA: ReadonlySet<string> = new Set(["tecidos", "aviamentos", "insumos", "grade", "cad"]);

/** Itens da grade que o lacre trava (as mesmas chaves que o custo fechado trava na ficha; a grade do comprado usa as mesmas). */
const TRAVADOS_PELO_LACRE: ReadonlySet<string> = new Set(["grade_preenchida", "grade_todas_variantes"]);

/**
 * Itens que o `custoFechado` trava na tela: a ficha (`ficha.podeEditar` ← `useFichaTecnica`: tecidos, aviamentos, CAD e a grade do
 * interno), a grade do comprado (`motivoGradeSomenteLeitura`), o Enviar à Explosão (`motivoEnvioBloqueado`) e a M.O. (valor e
 * Aprovar/Reprovar: `moReadOnly` + `fieldset disabled={custoFechado}`). O PREÇO DE VENDA NÃO entra: ele trava por `varejoFechado`/Integração.
 */
const TRAVADOS_PELO_CUSTO_FECHADO: ReadonlySet<string> = new Set([
  "servico_mo_preenchido", "servico_aprovado", "servico_mo_decidido",
  "tecido_planejado", "tecido_com_variante", "aviamento_definido", "insumo_definido", "grade_preenchida", "grade_todas_variantes", "cad_preenchido",
  "enviado_cad",
]);

/** Itens que o status Reprovado trava na tela: o Enviar à Explosão (`gateEnvio.reprovado`) e a REF (`refVisivelFicha`). Mais nada. */
const TRAVADOS_PELO_REPROVADO: ReadonlySet<string> = new Set(["ref", "ref_preenchida", "enviado_cad"]);

/**
 * Itens que NÃO são condição do catálogo mas têm trava própria. `ref` é a pendência "escrever a REF" do Enviar à Explosão: campo do
 * Desenvolvimento (a PERMISSÃO dele é a pseudo-chave `__sheet_dev`), travado pela Integração quando a coluna `ref` está travada.
 */
const ITEM_EXTRA: Record<string, { classe: ClasseTrava; integracao: string }> = {
  ref: { classe: "dev", integracao: "ref" },
};

/** Coluna da Integração que trava o item (os que são condição do catálogo; a do `ref` está em `ITEM_EXTRA`). */
const INTEGRACAO_DO_ITEM: Record<string, string> = {
  preco_venda_preenchido: "preco_venda",
  preco_anterior_preenchido: "preco_anterior",
  ncm_preenchido: "ncm",
  titulo_pagina_preenchido: "titulo_pagina",
  keywords_preenchidas: "keywords",
  descricao_produto_preenchida: "descricao_produto",
  peso_preenchido: "peso_kg",
  ref_preenchida: "ref",
  skus_gerados: "sku",
};

type ClasseTrava = "plan" | "dev" | "compartilhado";

/**
 * Itens cuja PERMISSÃO é de outra página mas cuja trava no Sheet é a de uma classe: Aprovar/Reprovar M.O. vive dentro do editor de M.O.
 * (`fieldset disabled={compartilhadoBloqueado}`, dentro do grupo `disabled={sheetSomenteLeitura}`), então some com o Sheet só-leitura e com a
 * M.O. compartilhada bloqueada — mesmo sendo `producao_servico_aprovacao` quem decide se o botão existe.
 */
const CLASSE_FORCADA: Record<string, ClasseTrava> = {
  servico_aprovado: "compartilhado",
  servico_mo_decidido: "compartilhado",
};

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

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
 * O item está editável AGORA? `motivo` (PT) só quando é uma TRAVA (reprovado, custo/preço fechado, enviado, Integração); quando é falta
 * de PERMISSÃO (`planBloqueado`/`devBloqueado`/`compartilhadoBloqueado`/`sheetSomenteLeitura`) devolve `editavel: false` com `motivo: null` —
 * quem fala disso é a frase "você não tem permissão…" (`fraseItem`, a partir de `usuarioPodeItem`).
 * Precedência: Reprovado (só `ref`/`enviado_cad`) > custo fechado / preço de venda fechado > enviado à Explosão > Integração > permissão.
 * (Custo fechado vem ANTES do envio porque a tela faz assim: `motivoSomenteLeitura` da ficha e a grade do comprado.) "Enviado" só vale
 * com `podeEditarDev` (senão a causa é a permissão) e só nas classes `dev` e `compartilhado`. Item cumprido em OUTRA tela e chave
 * desconhecida: sempre editável (o Sheet não os trava).
 *
 * ⚠️ `editavel:false` + `motivo:null` pode coincidir com `usuarioPodeItem=true`: aprovar M.O. por quem só tem
 * `producao_servico_aprovacao` (Sheet só-leitura para ele) ou o mesmo caso de `compartilhadoBloqueado` — não é "sem permissão para o campo".
 */
export function itemEditavelAgora(key: string, t: TravasSheet, ctx?: CtxItem): { editavel: boolean; motivo: string | null } {
  const ok = { editavel: true, motivo: null };
  if (alvoDaCondicao(key).tipo === "outra_tela") return ok;

  const extra = tem(ITEM_EXTRA, key) ? ITEM_EXTRA[key] : undefined;
  const regra = regraDoItem(key, ctx);
  if (!regra && !extra) return ok;
  const classe: ClasseTrava | null = extra ? extra.classe : tem(CLASSE_FORCADA, key) ? CLASSE_FORCADA[key] : regra ? classeDaRegra(regra) : null;

  if (t.reprovado && TRAVADOS_PELO_REPROVADO.has(key)) return { editavel: false, motivo: MOTIVO_REPROVADO };
  if (t.custoFechado && TRAVADOS_PELO_CUSTO_FECHADO.has(key)) return { editavel: false, motivo: MOTIVO_CUSTO_FECHADO };
  if (t.varejoFechado && key === "preco_venda_preenchido") return { editavel: false, motivo: MOTIVO_PRECO_FECHADO };
  if (t.enviadoCad && t.podeEditarDev) {
    const travaDoEnvio = classe === "dev" ? t.devBloqueado : classe === "compartilhado" ? t.compartilhadoBloqueado : false;
    if (travaDoEnvio) return { editavel: false, motivo: MOTIVO_ENVIADO };
  }
  const colunaIntegracao = extra ? extra.integracao : tem(INTEGRACAO_DO_ITEM, key) ? INTEGRACAO_DO_ITEM[key] : undefined;
  if (colunaIntegracao !== undefined && t.travaIntegracao.has(colunaIntegracao)) return { editavel: false, motivo: MOTIVO_INTEGRACAO };

  if (classe !== null && t.sheetSomenteLeitura) return { editavel: false, motivo: null };
  const bloqueadoPorPermissao =
    classe === "plan" ? t.planBloqueado : classe === "dev" ? t.devBloqueado : classe === "compartilhado" ? t.compartilhadoBloqueado : false;
  if (bloqueadoPorPermissao) return { editavel: false, motivo: null };
  // por ÚLTIMO (a tela só mostra o aviso do lacre sem outra causa): permissão e as travas acima já falaram
  if (t.motivoGradeLacrada && TRAVADOS_PELO_LACRE.has(key)) return { editavel: false, motivo: t.motivoGradeLacrada };
  return ok;
}

/**
 * A permissão do item é de uma página em que o ADMIN DA LOJA NÃO passa (`PAGINAS_SEM_BYPASS_ADMIN`; hoje só o preço de venda)? Então
 * "peça a um administrador da loja" é uma frase FALSA para quem não tem a permissão: só quem ganhou a chave explícita (dada pelo super
 * admin) edita. Vale só quando a lista de nomes vem vazia — com nomes, a frase cita as pessoas.
 */
export function itemSemBypassAdmin(key: string, ctx?: CtxItem): boolean {
  const r = regraDoItem(key, ctx);
  if (!r) return false;
  const semBypass = (p: string) => (PAGINAS_SEM_BYPASS_ADMIN as readonly string[]).includes(p) || p.startsWith("integracao:");
  // `todas`: uma perna sem bypass já basta para o admin não passar; `qualquer` (OU): só se TODAS as alternativas forem sem bypass
  return (r.todas ?? []).some(semBypass) || ((r.qualquer?.length ?? 0) > 0 && (r.qualquer ?? []).every(semBypass));
}
