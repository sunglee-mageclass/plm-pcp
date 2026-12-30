// SSOT do hook global `useRealtimeInvalidation` (atualização AO VIVO entre usuários —
// item 11 do dono, ago/2026; ESTENDIDO set/2026 p/ "realtime leve" nas LISTAS). Mapeia
// cada TABELA para o PREDICATE de queryKeys a invalidar quando um OUTRO usuário do mesmo
// tenant salva algo naquela tabela. Um usuário na tela de Desenvolvimento vê o kanban se
// atualizar na hora quando outro renomeia um status na Config da Loja OU move um card, sem refresh.
//
// DUAS classes de tabela:
//  • CONFIG/TAXONOMIA (low-churn) — config da loja + dropdowns/regras. Escopo original (ago/2026).
//  • NEGÓCIO/LISTA (high-churn — modelos, ocs_tecido, colecoes, producao_terceirizados,
//    controle_qualidade) — Fase 1 do roadmap de realtime universal (set/2026). O objetivo é só as
//    LISTAS/canvas/kanban se atualizarem ao vivo; os SHEETS de detalhe dessas telas já têm colab
//    por-registro (useColabRegistro/rev), então aqui mapeamos SÓ as queryKeys de LISTA (não as de
//    detalhe `["...", id]`, que o colab cobre e que um refetch global atrapalharia). O debounce de
//    250ms do hook coalesce rajadas (salvar 1 modelo bumpa `modelos` + várias filhas via trigger).
//
// Esta lista é a fonte única: alimenta as assinaturas do canal Realtime (useRealtimeInvalidation)
// E o teste anti-drift (confere que cada tabela está na publication supabase_realtime e que nenhum
// token de queryKey aqui está morto).
//
// Como as keys foram derivadas: grep de `.from("<tabela>")` em src/ + a queryKey do useQuery que
// envolve cada leitura (ver tests/unit/realtime-invalidation-map.test.ts). NÃO inventar key.

import type { QueryKey } from "@tanstack/react-query";

export const REALTIME_INVALIDATION_TABLES = [
  // config/taxonomia (low-churn)
  "tenant_config",
  "categorias_produto",
  "subcategorias1_produto",
  "subcategorias2_produto",
  "grupos_produto",
  "linhas",
  "meses",
  "cores",
  "cores_apelido",
  "categorias_terceirizado",
  "lojas_direcionamento",
  // negócio/lista (high-churn) — realtime leve nas listas/canvas/kanban (Fase 1)
  "modelos",
  "ocs_tecido",
  "colecoes",
  "producao_terceirizados",
  "controle_qualidade",
  // Fase 2 — OCs de compra (aviamento/insumo/p.acabado/p.importado) + produtos revenda/importado
  "ocs_aviamento",
  "ocs_etiqueta",
  "ocs_p_acabado",
  "ocs_importado",
  "produtos_acabados",
  "produtos_importados",
  // Fase 2 — Financeiro
  "parcelas",
  "parcelas_servico",
  // Fase 2 (fechamento) — OSs + Cadastros (listas)
  "ordens_saida_tecido",
  "ordens_saida_aviamento",
  "artigos",
  "aviamentos",
  "empresas",
  "representantes",
  "colaboradores",
  "destinos_saida",
  "etiquetas",
  // Fase 2 (fechamento) — taxonomias de Atributos ainda não publicadas (regra genérica de taxonomia)
  "anos",
  "categorias_fornecedor",
  "categorias_tecido",
  "categorias_aviamento",
  "subcategorias_aviamento",
  "materiais_aviamento",
  "intervalos_largura",
  "tipos_insumo",
  // Realtime Onda 1 (Task 2) — tabelas-FILHA de telas "parciais" (a raiz já atualizava; a filha exigia F5)
  "tipos_colaborador",
  "empresa_categorias_fornecedor",
  "empresa_categorias_servico",
  "enderecamento_tecido",
  "variantes_etiqueta",
  "variantes_aviamento",
  // Mural em Estilo & Engenharia (Parte 3) — pedidos de troca de lançamento: criar, cancelar ou decidir (outra pessoa) refaz o quadro (contorno da peça: amarelo pendente, verde/vermelho até quem pediu confirmar o resultado).
  "mural_pedidos_troca",
  // Mural em Estilo & Engenharia (Parte 2, Task 10) — as vagas do quadro: criar, excluir ou virar card (outra pessoa) refaz o quadro ao vivo.
  "mural_vagas",
  // Mural em Estilo & Engenharia (Parte 2, Task 12) — os adesivos do quadro: colar, editar, mover ou excluir (outra pessoa) refaz o quadro ao vivo.
  "mural_adesivos",
  // Mural em Estilo & Engenharia (Parte 2, Task 12B) — as fotos de referência subidas no Mural e o arranjo delas (ordem, escondidas, versão): salvar a janela das fotos (outra pessoa) refaz o quadro ao vivo.
  "mural_referencias",
  "mural_referencias_arranjo",
  // Mural em Estilo & Engenharia (Parte 2, Task 12C) — a aparência (cores e letra do título) das faixas e dos painéis: salvar ou voltar ao padrão (outra pessoa) refaz o quadro ao vivo.
  "mural_aparencia",
  // CQ do PCP (Deploy F, Tarefa 13) — o registro das medidas da peça: salvar, confirmar ou reabrir (outra pessoa) refaz a lista PCP › CQ ao vivo.
  "producao_cq_pcp",
] as const;

export type RealtimeTable = (typeof REALTIME_INVALIDATION_TABLES)[number];
// Tabelas de negócio: predicate por LISTA de tokens exatos (só queryKeys de lista).
export const BUSINESS_TABLES = [
  "modelos",
  "ocs_tecido",
  "colecoes",
  "producao_terceirizados",
  "controle_qualidade",
  "ocs_aviamento",
  "ocs_etiqueta",
  "ocs_p_acabado",
  "ocs_importado",
  "produtos_acabados",
  "produtos_importados",
  "parcelas",
  "parcelas_servico",
  "ordens_saida_tecido",
  "ordens_saida_aviamento",
  "artigos",
  "aviamentos",
  "empresas",
  "representantes",
  "destinos_saida",
  "etiquetas",
  // Realtime Onda 1 (Task 2) — filhas (match por token exato de LISTA, como as demais de negócio)
  "tipos_colaborador",
  "empresa_categorias_fornecedor",
  "empresa_categorias_servico",
  "enderecamento_tecido",
  "variantes_etiqueta",
  "variantes_aviamento",
  "mural_pedidos_troca",
  "mural_vagas",
  "mural_adesivos",
  "mural_referencias",
  "mural_referencias_arranjo",
  "mural_aparencia",
  "producao_cq_pcp",
] as const;
export type BusinessTable = (typeof BUSINESS_TABLES)[number];
type TaxonomyTable = Exclude<RealtimeTable, "tenant_config" | BusinessTable>;

const s0 = (k: QueryKey): string => (typeof k[0] === "string" ? k[0] : "");
const s1 = (k: QueryKey): string => (typeof k[1] === "string" ? k[1] : "");

// ---------------------------------------------------------------------------
// tenant_config — 1 linha por tenant lida por ~24 queryKeys HETEROGÊNEAS (grade de
// tamanhos, status do kanban, requisitos, módulos, fuso, nomenclaturas, modo OC/rolo…).
// Reusa o predicate JÁ battle-tested do save de Config da Loja (admin/configuracoes.tsx:
// k[0] contém "tenant" OU "tamanhos") e FECHA os 3 buracos reais que aquele predicate não
// pega (confeccao-prioridade / cq-confeccao-prioridade / plan-tecido-kanban-config — keys
// que leem tenant_config mas não contêm "tenant"/"tamanhos").
export const TENANT_CONFIG_EXTRA_KEYS: readonly string[] = [
  "confeccao-prioridade",
  "cq-confeccao-prioridade",
  // urg R2 T12 — lista "Insumos padrão" lida pelo "+ Novo"/"Criar vários cards" (tenant_config.insumos_padrao + catálogo de insumos).
  "planejamento-insumos-padrao",
  // loss-geral T9 — o "% Loss padrão" da loja (`useLossPadrao`, key `["tenant_config","loss_padrao",loja]`) NÃO precisa de entrada aqui: a key começa por
  // "tenant_config" e já casa pela regra "k[0] contém 'tenant'" (mesmo caso de `["tenant_config","nomenclaturas_edit",loja]`); o teste `loss-padrao-nascimento` trava isso.
  // F4a T2 — config do kanban lida pelo Produto Acabado (selo da etapa no card; `tenant_config`). A key não contém
  // "tenant": sem isto, ligar/desligar o Kanban automático ou mexer no board deixaria o selo/"Mover para…" velho.
  "pa-kanban-config",
  // F4a T4 — idem p/ o Produto Importado (selo da etapa + "Mover para…" no card; `tenant_config`).
  "pi-kanban-config",
  // F4a T6 — idem p/ o Plan. Tecido (selo da etapa + "Mover para…" na vaga COM card; `tenant_config`). SUBSTITUI a antiga
  // `plan-tecido-kanban-cols` (a query que lia só `status_kanban` p/ o selo de fase saiu).
  "plan-tecido-kanban-config",
];

function matchTenantConfig(k: QueryKey): boolean {
  const a = s0(k);
  return a.includes("tenant") || a.includes("tamanhos") || TENANT_CONFIG_EXTRA_KEYS.includes(a);
}

// ---------------------------------------------------------------------------
// Taxonomias/cadastros — dropdowns e listas. Duas regras cobrem tudo:
//   (1) GENÉRICA: k[0]===tabela  OU  k[1]===tabela. Cobre as listas nomeadas pela própria
//       tabela (ex.: ["categorias_terceirizado"], ["categorias_terceirizado","colab"]) E
//       TODOS os loaders de opções genéricos, que passam a tabela como 2º elemento
//       independentemente do prefixo: ["opt",t,…], ["opt-panel",t], ["opt-pv",t],
//       ["opt-ocpa",t], ["opt-produto-acabado",t].
//   (2) BESPOKE: keys nomeadas de outra forma (abaixo). Cada string é verificada VIVA no
//       teste anti-drift (grep em src/) — se alguém renomear/remover a key, o teste quebra.
export const TAXONOMY_KEY_TOKENS: Record<TaxonomyTable, readonly string[]> = {
  categorias_produto: ["otb-categorias-all", "plan-tecido-categorias"],
  subcategorias1_produto: [],
  subcategorias2_produto: [],
  grupos_produto: ["otb-grupos"],
  linhas: ["linhas-markup", "padrao-linhas", "plan-tecido-linhas-markup", "plan-tecido-linhas"],
  meses: ["meses-options"],
  cores: ["cores-list", "cores-options", "cores-opts"],
  cores_apelido: ["cores-apelido-list", "cores-apelido-options", "plan-tecido-cores-combos"],
  categorias_terceirizado: [
    "cat-terceirizado-confeccao",
    "cat-terceirizado-options",
    "cats-servico-ativas",
    "cq-cats-servico",
    "leadtime-categorias-terceirizado",
    "leadtime-servico-cats",
    // R9 (T6): ligar/desligar "Exige peça teste" num tipo de serviço muda as trilhas da seção Peça Teste do card aberto.
    "peca-teste",
  ],
  lojas_direcionamento: ["lojas-direcionamento", "dir-lojas"],
  // Fase 2 — taxonomias de Atributos: a lista é sempre `["attr", <tabela>, ""]`, casada pela regra
  // GENÉRICA (s1(k)===tabela). Sem token bespoke (a página de Atributos usa o AttributeTab genérico).
  anos: [],
  categorias_fornecedor: [],
  categorias_tecido: [],
  categorias_aviamento: [],
  subcategorias_aviamento: [],
  materiais_aviamento: [],
  intervalos_largura: [],
  tipos_insumo: [],
  // Colaboradores usa o AttributeTab genérico: lista `["attr","colaboradores",<papel>]` — casa por
  // s1(k)===tabela (regra genérica). Sem token bespoke.
  colaboradores: [],
};

function matchTaxonomy(table: TaxonomyTable, k: QueryKey): boolean {
  if (s0(k) === table || s1(k) === table) return true;
  return TAXONOMY_KEY_TOKENS[table].includes(s0(k));
}

// ---------------------------------------------------------------------------
// Tabelas de NEGÓCIO (high-churn) — SÓ as queryKeys de LISTA/canvas/kanban (não as de detalhe
// `["x", id]`, cobertas pelo colab por-registro). Match por `k[0] ∈ tokens` (prefixo exato).
// Cada token é conferido VIVO no anti-drift (grep em src/). Uma lista que lê 2+ tabelas (ex.:
// a lista de Serviços lê `producao_terceirizados` + `modelos`) é mapeada nas 2 — invalida em
// qualquer uma das duas mudar, o que é o correto.
export const BUSINESS_KEY_TOKENS: Record<BusinessTable, readonly string[]> = {
  modelos: [
    // Planejamento (canvas) + Desenvolvimento (kanban) e derivados de custo/MO/grade
    "modelos-planejamento", "modelos-desenvolvimento",
    "plan-custo-unit", "mo-resumo-list", "desenv-mo-resumo", "modelo-mo-resumo",
    "plan-grade-total", "plan-grade-real", "plan-cq-pronto",
    // listas de PCP/Expedição que pivotam por modelo
    "producao-terc-list", "producao-cq-list", "dir-list", "producao-terc-mo-resumo",
    // Lançamentos (cards de modelos prontos/lançados + custo)
    "lancamentos-cards", "lanc-custo-unit", "lanc-custo-real-total",
    // Explosão (lista de modelos a enviar ao corte)
    "producao-explosao-list",
    // Explosão › aviso "Baixa diferente da metragem" (Deploy B, plano D7): a baixa/metragem muda por outra pessoa → o chip da lista e do card acompanha ao vivo.
    "producao-explosao-baixa-diferente",
    // OTB (poder de venda / links de modelo). [leves L4, P-209 A + P-213 A] "otb-orcamento": o Realizado do OTB agora
    // depende do status_desenvolvimento E do status_planejamento (reprovado em qualquer um sai; volta ao sair de
    // Reprovado) — mudar o kanban/status em outra tela atualiza as vagas. "sidebar-badges": o selo de divergência do OTB
    // (sidebar_badges.otb_divergencia) segue o mesmo Realizado — sem isso esperava o refetch de 60 s.
    "otb-modelos-link", "otb-custo-lista", "otb-grade-lista", "otb-pv-poder", "otb-orcamento", "sidebar-badges",
    // P-146/P-155 B — a versão anterior do card (Sheet do Planejamento e Integração › Produtos): a anterior pode ser
    // repreçada/renomeada por outra pessoa. Key `["versao-anterior", loja, ...ids]` (k[1] é a LOJA, não um id de detalhe).
    "versao-anterior",
    // [F4a L1] O selo/Mover do kanban no card do Produto Acabado (T2) lê `modelos` (embed `modelo:modelo_id`) e as condições
    // (`["pa-kanban-cond", coleção, ids]`): mover/lançar o card no Dev ou em outra aba atualiza o selo por Realtime, não só no foco.
    // O mesmo vale p/ o Produto Importado (T4): `["produtos-importados", coleção]` (embed do modelo) e `["pi-kanban-cond", coleção, ids]`.
    "produtos-acabados", "pa-kanban-cond", "produtos-importados", "pi-kanban-cond",
    // [F4a T6] idem p/ o Plan. Tecido: condições em lote do selo/Mover (`["plan-tecido-kanban-cond", coleção, ids]`).
    "plan-tecido-kanban-cond",
    // [Deploy E, Task 10B, A1] idem p/ o quadro do Desenvolvimento: as condições do arraste (`["desenv-condicoes", ids]`) decidem a faixa "Para sair desta etapa, preencha: …",
    // o selo e o "Mover para…": outra pessoa preencher um campo obrigatório e salvar (mexe em `modelos`) atualiza o quadro ao vivo, não só no foco. O solte ainda confere o card FRESCO.
    "desenv-condicoes",
    // Mural em Estilo & Engenharia (Parte 1): o quadro lê `modelos` (cards) — `["mural-dados", loja, ids, textos]`; salvar/mover um card em outra aba atualiza o quadro ao vivo.
    "mural-dados",
    // [Deploy F, Tarefa 13] a lista PCP › CQ lê `modelos` (nome, categoria, foto, grade real, produto vinculado): mexer num card em outra aba refaz a lista ao vivo.
    "pcp-cq-list",
  ],
  ocs_tecido: ["ocs_tecido", "ocs_tecido_artigos", "ocs_tecido_qtd_recebida", "rolos", "estoque-tecidos", "plan-tecido-estoque-extra"],
  // "mural-dados": o quadro do Mural lê `colecoes` (nome/tipo da faixa). Só isso: as subcoleções e os lançamentos moram em `colecao_subcolecoes`/`colecao_semanas`,
  // que ESTE mapa não observa (mexer neles em outra aba só aparece no quadro no refetch de foco/recarga).
  colecoes: ["plan-tecido-colecoes", "plan-tecido-previa", "plan-tecido-estoque-extra", "otb-colecoes", "mural-dados"],
  // "mural-dados": o quadro do Mural lê os pedidos de troca PENDENTES e os RESULTADOS ainda não confirmados (o contorno da peça); pedir, cancelar, decidir ou CONFIRMAR o resultado (UPDATE de `visto_em`) em outra aba/pessoa refaz o quadro ao vivo.
  // "mural-pedidos": a aba Aprovações (uma chave por status: Esperando / Aprovados / Recusados) e o contador da aba.
  mural_pedidos_troca: ["mural-dados", "mural-pedidos"],
  // "mural-dados": o quadro lê as VAGAS (o lugar tracejado); criar, excluir ou usar uma vaga (virou card ou repetição) em outra aba/pessoa refaz o quadro ao vivo. A lista de vagas do Plan. Tecido (`mural-vagas-plano`) NÃO vem daqui:
  // ela é lida ao abrir o diálogo "Deseja criar este card?" e o servidor confere de novo ao criar.
  mural_vagas: ["mural-dados"],
  // "mural-dados": o quadro lê os ADESIVOS (a nota colada no painel ou na faixa); colar, editar, mover (muda de painel) ou excluir em outra aba/pessoa refaz o quadro ao vivo.
  mural_adesivos: ["mural-dados"],
  // "mural-dados": o quadro lê as fotos de referência SUBIDAS e o arranjo de cada painel (a ordem, as escondidas e o `rev`); subir, excluir, reordenar ou esconder (outra aba/pessoa) refaz o quadro ao vivo. Com a janela das fotos aberta e sem mudança, ela se refaz do dado novo.
  mural_referencias: ["mural-dados"],
  mural_referencias_arranjo: ["mural-dados"],
  // "mural-dados": o quadro lê a aparência de cada faixa e painel (cores, fonte, tamanho e o `rev`); salvar ou voltar ao padrão (outra aba/pessoa) refaz o quadro ao vivo. Com a janela de aparência aberta e sem mudança, ela se refaz do dado novo.
  mural_aparencia: ["mural-dados"],
  // "pcp-cq-list" (Deploy F, Tarefa 13): quem entra na lista PCP › CQ depende do `cqLiberado` (o recebimento confirmado na Expedição + os serviços pós-costura ativos).
  producao_terceirizados: ["producao-terc-list", "producao-terc-mo-resumo", "pcp-cq-list"],
  // Lançamentos também depende do CQ (prontos-para-lançar) → invalida seus cards quando o CQ muda.
  controle_qualidade: ["producao-cq-list", "lancamentos-cards", "pcp-cq-list"],
  // CQ do PCP (Deploy F, Tarefa 13): o registro das medidas (status pendente/confirmado) vem embutido na consulta da lista.
  // "sheet-cq-pcp-medidas" (pós-F, Task 2): o bloco SÓ LEITURA "Medidas do CQ do PCP" no fim da seção 1 do Sheet do Planejamento lê o registro do modelo (`["sheet-cq-pcp-medidas", modeloId]`);
  // salvar, confirmar ou reabrir o CQ (outra pessoa) refaz o bloco ao vivo. É token INEQUÍVOCO (o k[1] é o id do modelo, mas esta key não tem versão de "lista").
  producao_cq_pcp: ["pcp-cq-list", "sheet-cq-pcp-medidas"],
  // Fase 2 — OCs de compra (só keys de LISTA; detalhe = ["oc-*", id] fica de fora)
  ocs_aviamento: ["oc-avi", "ocs-avi-totals", "ocs_aviamento", "estoque-aviamentos", "dash-estoque"],
  ocs_etiqueta: ["etiquetas-oc-insumo", "ocs-insumo-totals", "ocs_etiqueta"],
  // [urg R13 T9] O produto saiu do cabeçalho da OC (vive nos ITENS): o chip "OC vinculada" do card PA/PI e o "tem pedido" dos
  // pickers vêm das keys de produto — sem elas, vincular/tirar um produto numa OC só aparece no refetch/foco.
  ocs_p_acabado: ["ocs_p_acabado", "estoque_p_acabado", "produtos-acabados"],
  ocs_importado: ["ocs_importado", "estoque_p_importado", "produtos-importados"],
  produtos_acabados: ["produtos-acabados", "produtos-acabados-estoque", "produto-acabado-variantes-estoque"],
  produtos_importados: ["produtos-importados", "produtos-importados-estoque", "produto-importado-variantes-estoque"],
  // Fase 2 — Financeiro (a pagar/receber + serviços). `parcelas` alimenta a lista de contas e
  // as pendências de recebimento; `servicos-financeiro` (com sub-escopo calendario/lista) vem das 2.
  parcelas: ["parcelas", "financeiro-pendencias-receb"],
  parcelas_servico: ["servicos-financeiro"],
  // Fase 2 (fechamento) — OSs + Cadastros. Só keys de LISTA (detalhe é estado local / token diferente).
  ordens_saida_tecido: ["os-tecido"],
  ordens_saida_aviamento: ["os-aviamento"],
  // "mural-dados": o quadro do Mural mostra o nome do tecido na fila (`artigos.nome`); renomear o tecido atualiza o quadro ao vivo.
  artigos: ["artigos", "variantes-thumb", "mural-dados"],
  aviamentos: ["aviamentos", "aviamentos-variantes"],
  empresas: ["empresas-multi"],
  representantes: ["representantes"],
  destinos_saida: ["destinos-saida"],
  etiquetas: ["etiquetas-cadastro", "planejamento-insumos-padrao"],
  // Realtime Onda 1 (Task 2) — filhas. SÓ keys de LISTA/opções (detalhe `["x", id]` fica com o colab/estado local).
  // Cadastro › Colaboradores: lista de tipos (abas) + nomes dos tipos (ResponsavelSelect/filtro) + mapa tipo→categoria (PCP Serviços).
  tipos_colaborador: ["tipos-colaborador", "tipos-colaborador-nomes"],
  // Cadastro › Serviço: vínculos empresa↔categoria (lista de fornecedores/serviço). O de serviço também alimenta o Select de
  // fornecedor do bloco do PCP Serviços (`empresas-servico-sel`, embed `empresa_categorias_servico`).
  empresa_categorias_fornecedor: ["empresa-categorias-links"],
  empresa_categorias_servico: ["empresa-categorias-servico-links", "empresas-servico-sel"],
  // Endereçamento de tecido: rollup por variante (RPC `enderecos_tecido`, coluna Endereço do Estoque) + a lista do editor.
  enderecamento_tecido: ["end-tecido-rollup", "estoque-tecidos", "end-tecido"],
  // Insumos: a lista do cadastro embeda `variantes_etiqueta(id, tamanho)` (nº de variantes/tamanhos) + o mapa de tamanho vinculado.
  variantes_etiqueta: ["etiquetas-cadastro", "insumos-tamanho-vinculado"],
  // Aviamentos: cor exibida no card/agrupamento do cadastro + 2º select (cor) da OS de aviamento.
  variantes_aviamento: ["aviamentos-variantes", "os-avi-variantes"],
};

// Tokens AMBÍGUOS: o mesmo `k[0]` nomeia a LISTA (`["token", [ids]]`, k[1] = array de ids) E o
// DETALHE do sheet aberto (`["token", modeloId]`, k[1] = string). Refetchar o detalhe por um evento
// global atrapalharia o merge do colab (flicker no badge de MO/custo enquanto se edita). Para esses,
// só casa quando k[1] NÃO é uma string de id. Os demais tokens são inequívocos (a string no k[1] de
// `["ocs_tecido","tab-counts"]` é um SUB-escopo de lista, não um id — esses casam sempre).
const BUSINESS_AMBIGUOUS = new Set([
  "plan-custo-unit", "modelo-mo-resumo",
  // OC Aviamento: `["oc-avi"]` (prefixo, invalida a lista) vs `["oc-avi", ocId]` (detalhe do sheet).
  "oc-avi",
]);

function matchBusiness(table: BusinessTable, k: QueryKey): boolean {
  if (!BUSINESS_KEY_TOKENS[table].includes(s0(k))) return false;
  if (BUSINESS_AMBIGUOUS.has(s0(k)) && typeof k[1] === "string") return false; // é key de DETALHE
  return true;
}

const BUSINESS_SET = new Set<string>(BUSINESS_TABLES);

/** Predicate de invalidação de uma tabela: recebe uma queryKey e diz se ela lê essa tabela. */
export function matchesTable(table: RealtimeTable, key: QueryKey): boolean {
  if (table === "tenant_config") return matchTenantConfig(key);
  if (BUSINESS_SET.has(table)) return matchBusiness(table as BusinessTable, key);
  return matchTaxonomy(table as TaxonomyTable, key);
}
