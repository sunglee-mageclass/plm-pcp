// Prontos de fábrica do Relatório personalizável (spec §6, grupos 1–6). Só-leitura: o usuário abre ou "Salva cópia" para
// personalizar. Cada pronto é uma ConfigRelatorio com SÓ chaves do catálogo; o teste unit prova que todos validam
// (validarConfig) — é a trava de que todo pronto é executável. Grupo 7 (Vendas) é futuro, depende da API.
import { EIXOS_TEMPO, type ConfigRelatorio, type Filtros, type Grafico } from "@/lib/relatorio/config";
import type { DimKey, MedidaKey } from "@/lib/relatorio/catalogo";
import type { BlocoRelatorio, DocumentoRelatorio } from "@/lib/relatorio/documento";

export type ProntoFabrica = { id: string; grupo: string; nome: string; descricao: string; config: ConfigRelatorio };

export const GRUPO_MIX = "Mix de produtos";
export const GRUPO_MATERIAL = "Material";
export const GRUPO_COR = "Cor";
export const GRUPO_CUSTO = "Custo e preço";
export const GRUPO_PROCESSO = "Processo e lead time";
export const GRUPO_PRODUCAO = "Produção (parcial)";
export const GRUPO_DOCUMENTOS = "Relatórios compostos (vários blocos)";

type Def = {
  id: string;
  grupo: string;
  nome: string;
  descricao: string;
  eixos: DimKey[];
  medidas: MedidaKey[];
  tipo: Grafico["tipo"];
  /** Medida do gráfico e da ordenação; padrão = 1ª medida. */
  destaque?: MedidaKey;
  top?: number;
  filtros?: Filtros;
};

function pronto(d: Def): ProntoFabrica {
  const destaque = d.destaque ?? d.medidas[0];
  // Eixo de tempo: sem ordenar_por/desc — cai na ordem natural da chave (cronológica); ordenar por valor embaralharia a série.
  const temTempo = d.eixos.some((e) => EIXOS_TEMPO.includes(e));
  return {
    id: d.id,
    grupo: d.grupo,
    nome: d.nome,
    descricao: d.descricao,
    config: {
      v: 1,
      eixos: d.eixos,
      medidas: d.medidas,
      filtros: d.filtros ?? {},
      periodo: { base: "mes_ano_card" },
      grafico: { tipo: d.tipo, medida: destaque, ...(d.top ? { top: d.top } : {}) },
      opcoes: temTempo
        ? { subtotais: d.eixos.length > 1 }
        : { ordenar_por: destaque, desc: true, subtotais: d.eixos.length > 1 },
    },
  };
}

const LEAD_ETAPAS: MedidaKey[] = [
  "leadtime_planejamento_dias",
  "leadtime_kanban_dias",
  "leadtime_cad_corte_dias",
  "leadtime_servicos_dias",
  "leadtime_cq_dias",
  "leadtime_direcionamento_dias",
  "leadtime_lancamento_dias",
  "leadtime_compra_dias",
  "leadtime_total_dias",
];
const LEAD_PRODUCAO: MedidaKey[] = ["leadtime_cad_corte_dias", "leadtime_servicos_dias", "leadtime_cq_dias"];
const NP: MedidaKey[] = ["n_produtos", "pecas_planejadas"];

const DEFS: Def[] = [
  // ── 1. Mix de produtos ──────────────────────────────────────────────────────────────────────────────────────────
  { id: "mix_grupo_categoria_sub", grupo: GRUPO_MIX, nome: "Produtos por Grupo › Categoria › Subcategorias",
    descricao: "Árvore do mix: grupo, categoria e as duas subcategorias, com nº de produtos e peças planejadas.",
    eixos: ["grupo", "categoria", "subcategoria1", "subcategoria2"], medidas: NP, tipo: "tabela" },
  { id: "mix_colecao_subcolecao_semana", grupo: GRUPO_MIX, nome: "Produtos por Coleção › Subcoleção › Lançamento",
    descricao: "Quantos produtos e peças entram em cada coleção, subcoleção e lançamento.",
    eixos: ["colecao", "subcolecao", "semana"], medidas: NP, tipo: "tabela" },
  { id: "mix_por_linha", grupo: GRUPO_MIX, nome: "Produtos e peças por Linha",
    descricao: "Ranking das linhas por nº de produtos e peças planejadas.",
    eixos: ["linha"], medidas: NP, tipo: "barras_horizontais", top: 15 },
  { id: "mix_linha_categoria", grupo: GRUPO_MIX, nome: "Linha × Categoria",
    descricao: "Como cada linha se divide em categorias (produtos e peças).",
    eixos: ["linha", "categoria"], medidas: NP, tipo: "barras_empilhadas" },
  { id: "mix_origem_colecao", grupo: GRUPO_MIX, nome: "Origem × Coleção",
    descricao: "Produtos por origem (interno, PL, revenda…) em cada coleção.",
    eixos: ["origem", "colecao"], medidas: ["n_produtos"], tipo: "barras_empilhadas" },
  { id: "mix_origem", grupo: GRUPO_MIX, nome: "Distribuição por Origem",
    descricao: "Participação de cada origem no total de produtos.",
    eixos: ["origem"], medidas: ["n_produtos"], tipo: "rosca" },
  { id: "mix_estilista_colecao", grupo: GRUPO_MIX, nome: "Estilista × Coleção",
    descricao: "Produtos e peças por estilista em cada coleção.",
    eixos: ["estilista", "colecao"], medidas: NP, tipo: "barras_empilhadas" },
  { id: "mix_modelista_colecao", grupo: GRUPO_MIX, nome: "Modelista × Coleção",
    descricao: "Produtos e peças por modelista em cada coleção.",
    eixos: ["modelista", "colecao"], medidas: NP, tipo: "barras_empilhadas" },
  { id: "mix_versoes_categoria", grupo: GRUPO_MIX, nome: "Versões por família × Categoria",
    descricao: "Média de versões por família e nº de famílias em cada categoria.",
    eixos: ["categoria"], medidas: ["n_versoes_medio", "n_familias"], tipo: "barras_horizontais", top: 15 },
  { id: "mix_tamanho_categoria", grupo: GRUPO_MIX, nome: "Tamanho em × Categoria",
    descricao: "Como os tamanhos (letra, número…) se distribuem pelas categorias.",
    eixos: ["tamanho_tipo", "categoria"], medidas: ["n_produtos"], tipo: "barras_empilhadas" },

  // ── 2. Material ─────────────────────────────────────────────────────────────────────────────────────────────────
  { id: "material_aviamento_grupo", grupo: GRUPO_MATERIAL, nome: "Aviamento mais usado por Grupo",
    descricao: "Em quantos produtos cada aviamento aparece, por grupo.",
    eixos: ["grupo", "aviamento"], medidas: ["n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_aviamento_categoria", grupo: GRUPO_MATERIAL, nome: "Aviamento mais usado por Categoria",
    descricao: "Em quantos produtos cada aviamento aparece, por categoria de produto.",
    eixos: ["categoria", "aviamento"], medidas: ["n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_aviamento_colecao", grupo: GRUPO_MATERIAL, nome: "Aviamento mais usado por Coleção",
    descricao: "Em quantos produtos cada aviamento aparece, por coleção.",
    eixos: ["colecao", "aviamento"], medidas: ["n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_aviamento_por_material", grupo: GRUPO_MATERIAL, nome: "Aviamento por Material",
    descricao: "Uso de aviamentos agrupado pelo material (metal, plástico…).",
    eixos: ["material_aviamento"], medidas: ["n_produtos"], tipo: "barras_horizontais", top: 15 },
  { id: "material_aviamento_por_categoria_aviamento", grupo: GRUPO_MATERIAL, nome: "Aviamento por Categoria do aviamento",
    descricao: "Uso de aviamentos agrupado pela categoria do próprio aviamento (botão, zíper…).",
    eixos: ["categoria_aviamento"], medidas: ["n_produtos"], tipo: "barras_horizontais", top: 15 },
  { id: "material_tecido_colecao", grupo: GRUPO_MATERIAL, nome: "Tecido mais usado por Coleção",
    descricao: "Tecido principal mais usado em cada coleção (nº de produtos e consumo previsto).",
    eixos: ["colecao", "tecido_principal"], medidas: ["n_produtos", "consumo_tecido_previsto_m"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_tecido_categoria", grupo: GRUPO_MATERIAL, nome: "Tecido mais usado por Categoria",
    descricao: "Tecido principal mais usado em cada categoria de produto.",
    eixos: ["categoria", "tecido_principal"], medidas: ["n_produtos", "consumo_tecido_previsto_m"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_categoria_tecido_categoria", grupo: GRUPO_MATERIAL, nome: "Categoria de tecido × Categoria de produto",
    descricao: "Que famílias de tecido sustentam cada categoria de produto.",
    eixos: ["categoria_tecido", "categoria"], medidas: ["n_produtos"], tipo: "barras_empilhadas" },
  { id: "material_fornecedor_tecido_colecao", grupo: GRUPO_MATERIAL, nome: "Fornecedor de tecido × Coleção",
    descricao: "Nº de produtos e consumo previsto de tecido por fornecedor, em cada coleção.",
    eixos: ["fornecedor_tecido", "colecao"], medidas: ["n_produtos", "consumo_tecido_previsto_m"], tipo: "barras_empilhadas" },
  { id: "material_consumo_artigo_colecao", grupo: GRUPO_MATERIAL, nome: "Consumo previsto por Artigo / Coleção",
    descricao: "Metros previstos de cada tecido (artigo) em cada coleção.",
    eixos: ["colecao", "tecido_principal"], medidas: ["consumo_tecido_previsto_m", "n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_insumo_tipo_produto", grupo: GRUPO_MATERIAL, nome: "Insumo mais usado por tipo de produto",
    descricao: "Insumos (etiquetas, embalagens…) mais usados em cada categoria de produto.",
    eixos: ["categoria", "insumo"], medidas: ["n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "material_sem_tecido_colecao", grupo: GRUPO_MATERIAL, nome: "Completude: produtos sem tecido principal",
    descricao: "Por coleção, quantos produtos não têm tecido principal (aparecem em “— (sem tecido)”).",
    eixos: ["colecao", "tecido_principal"], medidas: ["n_produtos"], tipo: "tabela" },
  { id: "material_sem_aviamento_colecao", grupo: GRUPO_MATERIAL, nome: "Completude: produtos sem aviamento",
    descricao: "Por coleção, quantos produtos não têm aviamento na BOM (aparecem em “— (sem aviamento)”).",
    eixos: ["colecao", "aviamento"], medidas: ["n_produtos"], tipo: "tabela" },

  // ── 3. Cor ──────────────────────────────────────────────────────────────────────────────────────────────────────
  { id: "cor_mais_usadas_colecao", grupo: GRUPO_COR, nome: "Cores mais usadas por Coleção",
    descricao: "Nº de produtos e peças planejadas de cada cor, por coleção.",
    eixos: ["colecao", "cor"], medidas: NP, tipo: "barras_empilhadas", top: 20 },
  { id: "cor_categoria", grupo: GRUPO_COR, nome: "Cores × Categoria",
    descricao: "Que cores aparecem em cada categoria de produto.",
    eixos: ["categoria", "cor"], medidas: ["n_produtos"], tipo: "barras_empilhadas", top: 20 },
  { id: "cor_base_apelido", grupo: GRUPO_COR, nome: "Cor base › Cor apelido",
    descricao: "Cada cor base e os apelidos usados por produtos.",
    eixos: ["cor_base", "cor_apelido"], medidas: ["n_produtos"], tipo: "tabela" },
  { id: "cor_distribuicao_base", grupo: GRUPO_COR, nome: "Distribuição por Cor base",
    descricao: "Participação de cada cor base no total de produtos.",
    eixos: ["cor_base"], medidas: ["n_produtos"], tipo: "rosca", top: 12 },
  { id: "cor_por_produto_linha", grupo: GRUPO_COR, nome: "Cores por produto (média) × Linha",
    descricao: "Quantas cores, em média, cada produto tem em cada linha.",
    eixos: ["linha"], medidas: ["n_cores_medio"], tipo: "barras_horizontais", top: 15 },
  { id: "cor_por_produto_categoria", grupo: GRUPO_COR, nome: "Cores por produto (média) × Categoria",
    descricao: "Quantas cores, em média, cada produto tem em cada categoria.",
    eixos: ["categoria"], medidas: ["n_cores_medio"], tipo: "barras_horizontais", top: 15 },
  { id: "cor_pecas_colecao", grupo: GRUPO_COR, nome: "Peças por Cor × Coleção",
    descricao: "Peças planejadas de cada cor em cada coleção.",
    eixos: ["cor", "colecao"], medidas: ["pecas_planejadas"], tipo: "barras_empilhadas", top: 20 },

  // ── 4. Custo e preço (medidas protegidas: o banco mascara sem a permissão) ─────────────────────────────────────
  { id: "custo_previsto_real_categoria", grupo: GRUPO_CUSTO, nome: "Custo previsto × real por Categoria",
    descricao: "Custo médio previsto, custo médio real e desvio em cada categoria.",
    eixos: ["categoria"], medidas: ["custo_previsto_medio", "custo_real_medio", "desvio_custo"], tipo: "barras_horizontais", top: 15 },
  { id: "custo_previsto_real_linha", grupo: GRUPO_CUSTO, nome: "Custo previsto × real por Linha",
    descricao: "Custo médio previsto, custo médio real e desvio em cada linha.",
    eixos: ["linha"], medidas: ["custo_previsto_medio", "custo_real_medio", "desvio_custo"], tipo: "barras_horizontais", top: 15 },
  { id: "custo_previsto_real_colecao", grupo: GRUPO_CUSTO, nome: "Custo previsto × real por Coleção",
    descricao: "Custo médio previsto, custo médio real e desvio em cada coleção.",
    eixos: ["colecao"], medidas: ["custo_previsto_medio", "custo_real_medio", "desvio_custo"], tipo: "barras_horizontais", top: 15 },
  { id: "custo_desvio_categoria", grupo: GRUPO_CUSTO, nome: "Desvio de custo por Categoria",
    descricao: "Onde o custo real mais se afasta do previsto.",
    eixos: ["categoria"], medidas: ["desvio_custo", "custo_previsto_total", "custo_real_total"], tipo: "barras_horizontais", top: 15 },
  { id: "preco_medio_categoria", grupo: GRUPO_CUSTO, nome: "Preço médio varejo/atacado por Categoria",
    descricao: "Preço de venda médio no varejo e no atacado em cada categoria.",
    eixos: ["categoria"], medidas: ["preco_varejo_medio", "preco_atacado_medio"], tipo: "barras_horizontais", top: 15 },
  { id: "preco_medio_linha", grupo: GRUPO_CUSTO, nome: "Preço médio varejo/atacado por Linha",
    descricao: "Preço de venda médio no varejo e no atacado em cada linha.",
    eixos: ["linha"], medidas: ["preco_varejo_medio", "preco_atacado_medio"], tipo: "barras_horizontais", top: 15 },
  { id: "preco_sobre_custo_linha", grupo: GRUPO_CUSTO, nome: "Preço ÷ custo por Linha",
    descricao: "Quantas vezes o preço cobre o custo em cada linha.",
    eixos: ["linha"], medidas: ["preco_sobre_custo"], tipo: "barras_horizontais", top: 15 },
  { id: "custo_composicao_categoria", grupo: GRUPO_CUSTO, nome: "Composição do custo por Categoria",
    descricao: "Custo médio de tecido, aviamento e mão de obra em cada categoria.",
    eixos: ["categoria"], medidas: ["custo_tecido_medio", "custo_aviamento_medio", "custo_mo_medio"], tipo: "barras_horizontais", top: 15 },

  // ── 5. Processo e lead time ─────────────────────────────────────────────────────────────────────────────────────
  { id: "dias_etapa_categoria", grupo: GRUPO_PROCESSO, nome: "Dias por etapa × Categoria",
    descricao: "Quantos dias, em média, cada categoria passa em cada etapa do processo.",
    eixos: ["categoria"], medidas: LEAD_ETAPAS, tipo: "barras_horizontais", destaque: "leadtime_total_dias", top: 15 },
  { id: "dias_etapa_linha", grupo: GRUPO_PROCESSO, nome: "Dias por etapa × Linha",
    descricao: "Quantos dias, em média, cada linha passa em cada etapa do processo.",
    eixos: ["linha"], medidas: LEAD_ETAPAS, tipo: "barras_horizontais", destaque: "leadtime_total_dias", top: 15 },
  { id: "dias_etapa_estilista", grupo: GRUPO_PROCESSO, nome: "Dias por etapa × Estilista",
    descricao: "Quantos dias, em média, os produtos de cada estilista passam em cada etapa.",
    eixos: ["estilista"], medidas: LEAD_ETAPAS, tipo: "barras_horizontais", destaque: "leadtime_total_dias", top: 15 },
  { id: "leadtime_total_colecao", grupo: GRUPO_PROCESSO, nome: "Lead time total × Coleção",
    descricao: "Lead time total médio em cada coleção.",
    eixos: ["colecao"], medidas: ["leadtime_total_dias", "n_produtos"], tipo: "barras_horizontais", top: 15 },
  { id: "leadtime_total_semana", grupo: GRUPO_PROCESSO, nome: "Lead time total × Lançamento",
    descricao: "Lead time total médio em cada lançamento.",
    eixos: ["semana"], medidas: ["leadtime_total_dias", "n_produtos"], tipo: "linha" },
  { id: "tempo_producao_categoria", grupo: GRUPO_PROCESSO, nome: "Tempo em produção × Categoria",
    descricao: "Dias em CAD/Corte, Serviços e CQ (a fase de produção) por categoria.",
    eixos: ["categoria"], medidas: LEAD_PRODUCAO, tipo: "barras_horizontais", top: 15 },
  { id: "funil_etapa_colecao", grupo: GRUPO_PROCESSO, nome: "Funil atual: Etapa × Coleção",
    descricao: "Onde estão hoje os produtos de cada coleção no Desenvolvimento.",
    eixos: ["etapa_kanban", "colecao"], medidas: ["n_produtos"], tipo: "barras_empilhadas" },
  { id: "reprovacao_por_categoria", grupo: GRUPO_PROCESSO, nome: "Reprovação × Categoria",
    descricao: "Nº de produtos e % reprovado em cada categoria (inclui os reprovados).",
    eixos: ["categoria"], medidas: ["pct_reprovados", "n_produtos"], tipo: "barras_horizontais", top: 15,
    filtros: { incluir_reprovados: true } },
  { id: "reprovacao_por_estilista", grupo: GRUPO_PROCESSO, nome: "Reprovação × Estilista",
    descricao: "Nº de produtos e % reprovado por estilista (inclui os reprovados).",
    eixos: ["estilista"], medidas: ["pct_reprovados", "n_produtos"], tipo: "barras_horizontais", top: 15,
    filtros: { incluir_reprovados: true } },
  { id: "reprovacao_por_colecao", grupo: GRUPO_PROCESSO, nome: "Reprovação × Coleção",
    descricao: "Nº de produtos e % reprovado por coleção (inclui os reprovados).",
    eixos: ["colecao"], medidas: ["pct_reprovados", "n_produtos"], tipo: "barras_horizontais", top: 15,
    filtros: { incluir_reprovados: true } },
  { id: "aderencia_lancados_colecao", grupo: GRUPO_PROCESSO, nome: "Aderência: lançados × não lançados por Coleção",
    descricao: "Quantos produtos de cada coleção já foram lançados e quantos não, com % lançado.",
    eixos: ["colecao", "lancado"], medidas: ["n_produtos", "pct_lancados"], tipo: "barras_empilhadas" },
  { id: "aderencia_lancados_semana", grupo: GRUPO_PROCESSO, nome: "Aderência: lançados × não lançados por Lançamento",
    descricao: "Quantos produtos de cada lançamento já foram lançados e quantos não, com % lançado.",
    eixos: ["semana", "lancado"], medidas: ["n_produtos", "pct_lancados"], tipo: "barras_empilhadas" },

  // ── 6. Produção (parcial) ───────────────────────────────────────────────────────────────────────────────────────
  { id: "producao_plan_real_categoria", grupo: GRUPO_PRODUCAO, nome: "Peças planejadas × reais por Categoria",
    descricao: "Peças planejadas contra as realmente liberadas no CQ, em cada categoria.",
    eixos: ["categoria"], medidas: ["pecas_planejadas", "pecas_reais"], tipo: "barras_horizontais", top: 15 },
  { id: "producao_plan_real_colecao", grupo: GRUPO_PRODUCAO, nome: "Peças planejadas × reais por Coleção",
    descricao: "Peças planejadas contra as realmente liberadas no CQ, em cada coleção.",
    eixos: ["colecao"], medidas: ["pecas_planejadas", "pecas_reais"], tipo: "barras_horizontais", top: 15 },
  { id: "producao_direcionadas_loja_categoria", grupo: GRUPO_PRODUCAO, nome: "Peças direcionadas por Loja × Categoria",
    descricao: "Quantas peças de cada categoria foram direcionadas a cada loja.",
    eixos: ["loja_direcionamento", "categoria"], medidas: ["pecas_direcionadas"], tipo: "barras_empilhadas" },
];

export const PRONTOS_FABRICA: ProntoFabrica[] = DEFS.map(pronto);

// ── Documentos de fábrica (relatório composto: N blocos) ────────────────────────────────────────────────────────────
// Os 53 prontos viram documentos de 1 bloco (periodo/filtros do documento = os do pronto; bloco herda). Os 3 compostos
// REUSAM as configs dos prontos (sem cruzamento novo). Bloco com filtro próprio (ex.: incluir_reprovados) NÃO herda,
// senão o filtro do documento o apagaria.
export type ItemFabrica = { id: string; grupo: string; nome: string; descricao: string; documento: DocumentoRelatorio };

const porId = new Map(PRONTOS_FABRICA.map((p) => [p.id, p]));

function configDe(id: string): ConfigRelatorio {
  const p = porId.get(id);
  if (!p) throw new Error(`pronto de fábrica inexistente: ${id}`);
  return structuredClone(p.config);
}

function docDe(p: ProntoFabrica): DocumentoRelatorio {
  return {
    v: 1,
    titulo: p.nome,
    periodo: structuredClone(p.config.periodo),
    filtros: structuredClone(p.config.filtros),
    blocos: [{ id: `${p.id}-b0`, herdaFiltros: true, config: structuredClone(p.config) }],
  };
}

function composto(slug: string, titulo: string, prontos: string[]): DocumentoRelatorio {
  const blocos: BlocoRelatorio[] = prontos.map((id, i) => {
    const config = configDe(id);
    const proprio = Object.keys(config.filtros).length > 0;
    return { id: `${slug}-b${i}`, titulo: porId.get(id)!.nome, herdaFiltros: !proprio, config };
  });
  return { v: 1, titulo, periodo: structuredClone(blocos[0].config.periodo), filtros: {}, blocos };
}

const COMPOSTOS: ItemFabrica[] = [
  { id: "doc_panorama_colecao", grupo: GRUPO_DOCUMENTOS, nome: "Panorama da coleção",
    descricao: "Mix de produtos, cores por coleção, custo previsto × real por linha e dias por etapa, num só relatório.",
    documento: composto("panorama", "Panorama da coleção",
      ["mix_grupo_categoria_sub", "cor_mais_usadas_colecao", "custo_previsto_real_linha", "dias_etapa_categoria"]) },
  { id: "doc_saude_custo", grupo: GRUPO_DOCUMENTOS, nome: "Saúde de custo",
    descricao: "Custo previsto × real e desvio por categoria, composição do custo e preço ÷ custo por linha.",
    documento: composto("saude-custo", "Saúde de custo",
      ["custo_previsto_real_categoria", "custo_desvio_categoria", "custo_composicao_categoria", "preco_sobre_custo_linha"]) },
  { id: "doc_producao_prazo", grupo: GRUPO_DOCUMENTOS, nome: "Produção & prazo",
    descricao: "Peças planejadas × reais, dias por etapa e reprovação por categoria.",
    documento: composto("producao-prazo", "Produção & prazo",
      ["producao_plan_real_categoria", "dias_etapa_categoria", "reprovacao_por_categoria"]) },
];

/** Lista da UI: compostos primeiro, depois os 53 prontos (cada um já como documento de 1 bloco), mantendo o `grupo`. */
export const ITENS_FABRICA: ItemFabrica[] = [
  ...COMPOSTOS,
  ...PRONTOS_FABRICA.map((p) => ({ id: p.id, grupo: p.grupo, nome: p.nome, descricao: p.descricao, documento: docDe(p) })),
];

/** Todos os documentos de fábrica: 53 de 1 bloco + 3 compostos. */
export const DOCUMENTOS_FABRICA: DocumentoRelatorio[] = [
  ...PRONTOS_FABRICA.map(docDe),
  ...COMPOSTOS.map((c) => c.documento),
];
