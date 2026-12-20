// Catálogo do Relatório personalizável (Dashboard) — fonte ÚNICA do lado TS. O espelho SQL é `public._relatorio_catalogo()`
// (migration 20261125100000_relatorio_personalizavel.sql); o teste de integração tests/integration/relatorio-catalogo.test.ts
// garante SQL == TS (anti-drift). É a WHITELIST de segurança: o cliente só manda CHAVES; nenhuma string do cliente vira SQL
// (a chave seleciona um fragmento fixo do motor no banco). Spec: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md §4.

export type DimKey =
  | "grupo" | "categoria" | "subcategoria1" | "subcategoria2" | "linha" | "colecao" | "subcolecao"
  | "semana" | "mes" | "ano" | "estilista" | "modelista" | "origem" | "etapa_kanban" | "etapa_planejamento"
  | "lancado" | "mes_lancamento" | "tamanho_tipo" | "versao" | "tecido_principal" | "tecido_qualquer"
  | "categoria_tecido" | "subcategoria_tecido" | "fornecedor_tecido" | "aviamento" | "categoria_aviamento"
  | "material_aviamento" | "cor_aviamento" | "insumo" | "tipo_insumo" | "cor" | "cor_base" | "cor_apelido"
  | "tonalidade" | "loja_direcionamento";

export type MedidaKey =
  | "n_produtos" | "n_familias" | "pecas_planejadas" | "pecas_reais" | "pecas_direcionadas" | "n_cores_medio"
  | "n_versoes_medio" | "consumo_tecido_previsto_m" | "custo_previsto_medio" | "custo_real_medio"
  | "custo_previsto_total" | "custo_real_total" | "desvio_custo" | "custo_tecido_medio" | "custo_aviamento_medio"
  | "custo_mo_medio" | "preco_varejo_medio" | "preco_atacado_medio" | "preco_sobre_custo"
  | "leadtime_planejamento_dias" | "leadtime_kanban_dias" | "leadtime_cad_corte_dias" | "leadtime_servicos_dias"
  | "leadtime_cq_dias" | "leadtime_direcionamento_dias" | "leadtime_lancamento_dias" | "leadtime_compra_dias"
  | "leadtime_total_dias" | "pct_reprovados" | "pct_lancados";

/** `card: 2` = dimensão 1:N (um produto pode cair em várias linhas: expande e conta DISTINCT). */
export type Dimensao = {
  key: DimKey;
  rotulo: string;
  tipo: "produto" | "material" | "cor" | "tempo" | "processo";
  card: 1 | 2;
};

export type Medida = {
  key: MedidaKey;
  rotulo: string;
  gate: "nenhum" | "custo" | "preco_varejo" | "preco_atacado" | "preco_ambos";
};

export const DIMENSOES: Dimensao[] = [
  { key: "grupo", rotulo: "Grupo", tipo: "produto", card: 1 },
  { key: "categoria", rotulo: "Categoria", tipo: "produto", card: 1 },
  { key: "subcategoria1", rotulo: "Subcategoria 1", tipo: "produto", card: 1 },
  { key: "subcategoria2", rotulo: "Subcategoria 2", tipo: "produto", card: 1 },
  { key: "linha", rotulo: "Linha", tipo: "produto", card: 1 },
  { key: "colecao", rotulo: "Coleção", tipo: "produto", card: 1 },
  { key: "subcolecao", rotulo: "Subcoleção", tipo: "produto", card: 1 },
  { key: "semana", rotulo: "Lançamento", tipo: "tempo", card: 1 }, // a CHAVE segue "semana" (relatórios salvos guardam só chaves); o rótulo é o do campo Lançamento
  { key: "mes", rotulo: "Mês", tipo: "tempo", card: 1 },
  { key: "ano", rotulo: "Ano", tipo: "tempo", card: 1 },
  { key: "estilista", rotulo: "Estilista", tipo: "processo", card: 1 },
  { key: "modelista", rotulo: "Modelista", tipo: "processo", card: 1 },
  { key: "origem", rotulo: "Origem", tipo: "produto", card: 1 },
  { key: "etapa_kanban", rotulo: "Etapa (Desenvolvimento)", tipo: "processo", card: 1 },
  { key: "etapa_planejamento", rotulo: "Etapa (Planejamento)", tipo: "processo", card: 1 },
  { key: "lancado", rotulo: "Lançado", tipo: "processo", card: 1 },
  { key: "mes_lancamento", rotulo: "Mês de lançamento", tipo: "tempo", card: 1 },
  { key: "tamanho_tipo", rotulo: "Tamanho em", tipo: "produto", card: 1 },
  { key: "versao", rotulo: "Versão", tipo: "produto", card: 1 },
  { key: "tecido_principal", rotulo: "Tecido principal", tipo: "material", card: 1 },
  { key: "tecido_qualquer", rotulo: "Tecido/Forro/Entretela", tipo: "material", card: 2 },
  { key: "categoria_tecido", rotulo: "Categoria do tecido", tipo: "material", card: 1 },
  { key: "subcategoria_tecido", rotulo: "Subcategoria do tecido", tipo: "material", card: 1 },
  { key: "fornecedor_tecido", rotulo: "Fornecedor do tecido", tipo: "material", card: 1 },
  { key: "aviamento", rotulo: "Aviamento", tipo: "material", card: 2 },
  { key: "categoria_aviamento", rotulo: "Categoria do aviamento", tipo: "material", card: 2 },
  { key: "material_aviamento", rotulo: "Material do aviamento", tipo: "material", card: 2 },
  { key: "cor_aviamento", rotulo: "Cor do aviamento", tipo: "cor", card: 2 },
  { key: "insumo", rotulo: "Insumo", tipo: "material", card: 2 },
  { key: "tipo_insumo", rotulo: "Tipo de insumo", tipo: "material", card: 2 },
  { key: "cor", rotulo: "Cor do produto", tipo: "cor", card: 2 },
  { key: "cor_base", rotulo: "Cor base", tipo: "cor", card: 2 },
  { key: "cor_apelido", rotulo: "Cor apelido", tipo: "cor", card: 2 },
  { key: "tonalidade", rotulo: "Tonalidade", tipo: "cor", card: 2 },
  { key: "loja_direcionamento", rotulo: "Loja (direcionamento)", tipo: "processo", card: 2 },
];

export const MEDIDAS: Medida[] = [
  { key: "n_produtos", rotulo: "Nº de produtos", gate: "nenhum" },
  { key: "n_familias", rotulo: "Nº de produtos (famílias)", gate: "nenhum" },
  { key: "pecas_planejadas", rotulo: "Peças planejadas", gate: "nenhum" },
  { key: "pecas_reais", rotulo: "Peças reais (CQ liberado)", gate: "nenhum" },
  { key: "pecas_direcionadas", rotulo: "Peças direcionadas", gate: "nenhum" },
  { key: "n_cores_medio", rotulo: "Cores por produto (média)", gate: "nenhum" },
  { key: "n_versoes_medio", rotulo: "Versões por família (média)", gate: "nenhum" },
  { key: "consumo_tecido_previsto_m", rotulo: "Consumo previsto de tecido (m)", gate: "nenhum" },
  { key: "custo_previsto_medio", rotulo: "Custo previsto (média)", gate: "custo" },
  { key: "custo_real_medio", rotulo: "Custo real (média)", gate: "custo" },
  { key: "custo_previsto_total", rotulo: "Custo previsto (total)", gate: "custo" },
  { key: "custo_real_total", rotulo: "Custo real (total)", gate: "custo" },
  { key: "desvio_custo", rotulo: "Desvio real − previsto", gate: "custo" },
  { key: "custo_tecido_medio", rotulo: "Custo de tecido (média)", gate: "custo" },
  { key: "custo_aviamento_medio", rotulo: "Custo de aviamento (média)", gate: "custo" },
  { key: "custo_mo_medio", rotulo: "Custo de mão de obra (média)", gate: "custo" },
  { key: "preco_varejo_medio", rotulo: "Preço de venda (média)", gate: "preco_varejo" },
  { key: "preco_atacado_medio", rotulo: "Preço de atacado (média)", gate: "preco_atacado" },
  { key: "preco_sobre_custo", rotulo: "Preço ÷ custo", gate: "preco_ambos" },
  { key: "leadtime_planejamento_dias", rotulo: "Dias em Planejamento (média)", gate: "nenhum" },
  { key: "leadtime_kanban_dias", rotulo: "Dias em Desenvolvimento (média)", gate: "nenhum" },
  { key: "leadtime_cad_corte_dias", rotulo: "Dias em CAD/Corte (média)", gate: "nenhum" },
  { key: "leadtime_servicos_dias", rotulo: "Dias em Serviços (média)", gate: "nenhum" },
  { key: "leadtime_cq_dias", rotulo: "Dias em CQ (média)", gate: "nenhum" },
  { key: "leadtime_direcionamento_dias", rotulo: "Dias em Direcionamento (média)", gate: "nenhum" },
  { key: "leadtime_lancamento_dias", rotulo: "Dias em Lançamento (média)", gate: "nenhum" },
  { key: "leadtime_compra_dias", rotulo: "Dias em Compra (média)", gate: "nenhum" },
  { key: "leadtime_total_dias", rotulo: "Lead time total (média)", gate: "nenhum" },
  { key: "pct_reprovados", rotulo: "% reprovados", gate: "nenhum" },
  { key: "pct_lancados", rotulo: "% lançados", gate: "nenhum" },
];

export const DIM_BY_KEY: Record<DimKey, Dimensao> = Object.fromEntries(
  DIMENSOES.map((d) => [d.key, d]),
) as Record<DimKey, Dimensao>;

export const MEDIDA_BY_KEY: Record<MedidaKey, Medida> = Object.fromEntries(
  MEDIDAS.map((m) => [m.key, m]),
) as Record<MedidaKey, Medida>;
