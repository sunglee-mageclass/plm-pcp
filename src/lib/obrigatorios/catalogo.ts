/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — catálogo do cliente, ESPELHO do banco.
 *
 * ⚠️ `OBRIG_CAMPOS` ≡ `_obrig_catalogo()`, `OBRIG_UNIDADES` ≡ `_obrig_unidades()` e `OBRIG_NA_COMPRADO` ≡ `_obrig_na_comprado()`
 * (migration 20261231994000). O anti-drift (tests/integration/obrig-anti-drift.test.ts) compara os três com o banco: ao mudar um lado,
 * mude o outro. Plano: docs/superpowers/plans/2026-12-24-campos-obrigatorios.md, seção 7.4 (rótulo = nome do campo na tela).
 *
 * Zero React, zero Supabase.
 */
import { CONDICAO_BY_KEY } from "../kanban-condicoes";

/** O aviso que o catálogo do kanban já tem na Subcategoria 2 (kanban-condicoes.ts): vale igual na Subcategoria 1. */
const AVISO_SUBCATEGORIA2 = CONDICAO_BY_KEY.get("subcategoria2_definida")?.aviso;

/** Avisos curtos das 4 condições da Integração (o `InfoHover` da lista do super admin e da Config da Loja). */
const AVISO_REF_SKU =
  "Igual à Integração: REF, SKU de cada cor e tamanho, SKU atualizado e “Tamanho em”. Vale a partir da coluna em que a REF nasce. Card com SKU desatualizado salva, mas não sai da coluna até alguém clicar Regerar e salvar.";
const AVISO_PRECO_CUSTO = "Confere o custo previsto. Depois do corte, a Integração usa o custo real. Não impede o Salvar; impede sair da coluna sem custo previsto.";
const AVISO_COR = "Vem do cadastro do tecido (produto interno) ou das variantes do produto (comprado).";
const AVISO_COR_APELIDO = "A Integração não exige o apelido.";

/**
 * `integracao: true` = a Integração (API do ERP) também exige este dado (selo "Integração" na lista do super admin). A equivalência com os campos da Integração (`src/lib/integracao/campos.ts`,
 * `obrigatorio: true`) está fixada no teste `obrigatorios-ref-sku-regra.test.ts` (bloco do selo): Dimensões = Comprimento + Largura + Altura; Descrição = Descrição + Metatag; Grade = Tamanho; Foto do Modelo = Foto.
 * Fora do selo: Nome (o card sempre exige) e Cor apelido (a Integração NÃO confere o apelido).
 */
export type CampoObrigatorio = { key: string; rotulo: string; aviso?: string; integracao?: true };

/** As 43 condições que a loja pode exigir, na ORDEM do catálogo do banco (é a ordem em que o banco devolve as faltas). */
export const OBRIG_CAMPOS: readonly CampoObrigatorio[] = [
  { key: "categoria_definida", rotulo: "Categoria" },
  { key: "subcategoria1_definida", rotulo: "Subcategoria 1", aviso: AVISO_SUBCATEGORIA2 },
  { key: "subcategoria2_definida", rotulo: "Subcategoria 2", aviso: AVISO_SUBCATEGORIA2 },
  { key: "estilista_definido", rotulo: "Estilista" },
  { key: "linha_definida", rotulo: "Linha" },
  { key: "colecao_preenchida", rotulo: "Coleção" },
  { key: "subcolecao_preenchida", rotulo: "Subcoleção" },
  { key: "lancamento_semana_preenchido", rotulo: "Lançamento" },
  { key: "mes_definido", rotulo: "Mês" },
  { key: "ano_definido", rotulo: "Ano" },
  { key: "ncm_preenchido", rotulo: "NCM", integracao: true },
  { key: "titulo_pagina_preenchido", rotulo: "Título para a página", integracao: true },
  { key: "keywords_preenchidas", rotulo: "Keywords (SEO)", integracao: true },
  { key: "descricao_produto_preenchida", rotulo: "Descrição do produto", integracao: true },
  { key: "peso_preenchido", rotulo: "Peso", integracao: true },
  { key: "dimensoes_preenchidas", rotulo: "Dimensões (C × L × A)", aviso: "Conta só com as três medidas.", integracao: true },
  { key: "fornecedor_definido", rotulo: "Fornecedor", aviso: "No produto interno, o fornecedor vem do cadastro do Tecido 1." },
  { key: "tecido_planejado", rotulo: "Tecido planejado" },
  { key: "preco_venda_preenchido", rotulo: "Preço para venda", integracao: true },
  { key: "preco_atacado_preenchido", rotulo: "Preço de atacado" },
  { key: "preco_anterior_preenchido", rotulo: "Preço anterior", integracao: true },
  { key: "data_lancamento_preenchida", rotulo: "Data de Lançamento (planejada)" },
  { key: "data_lancamento_real_preenchida", rotulo: "Data de Lançamento Real" },
  { key: "servico_mo_preenchido", rotulo: "Mão de obra (valor)" },
  { key: "modelista_definido", rotulo: "Modelista" },
  { key: "molde_preenchido", rotulo: "Molde" },
  { key: "piloteiro_definido", rotulo: "Piloteiro" },
  { key: "data_desenho_tecnico", rotulo: "Data do Desenho Técnico" },
  { key: "data_aprovacao", rotulo: "Data de Aprovação" },
  { key: "grade_preenchida", rotulo: "Grade", integracao: true },
  { key: "grade_todas_variantes", rotulo: "Grade (todas as cores)" },
  { key: "tecido_com_variante", rotulo: "Tecido com cor" },
  { key: "aviamento_definido", rotulo: "Aviamento" },
  { key: "insumo_definido", rotulo: "Insumo" },
  { key: "anexo_croqui", rotulo: "Croqui" },
  { key: "desenho_tecnico_anexado", rotulo: "Desenho Técnico (anexo)" },
  { key: "anexo_modelo", rotulo: "Foto do Modelo", integracao: true },
  { key: "fotos_referencia_anexadas", rotulo: "Fotos de referência" },
  { key: "ficha_medida_anexada", rotulo: "Ficha de Medida" },
  // As 4 da Integração (migration 20261231999600): NÃO são condição do kanban (não entram no seletor de requisitos) e nascem desmarcadas em toda loja.
  { key: "ref_sku_definidos", rotulo: "REF / SKU", aviso: AVISO_REF_SKU, integracao: true },
  { key: "preco_custo_calculado", rotulo: "Preço de custo", aviso: AVISO_PRECO_CUSTO, integracao: true },
  { key: "cor_base_definida", rotulo: "Cor base", aviso: AVISO_COR, integracao: true },
  { key: "cor_apelido_definida", rotulo: "Cor apelido", aviso: `${AVISO_COR} ${AVISO_COR_APELIDO}` },
];

/** As 2 condições DERIVADAS (999600): ninguém as digita, o sistema as calcula depois do Salvar; por isso NÃO impedem o Salvar (`veredito` as tira dos exigidos, ≡ `_obrig_veredito`), mas impedem sair da coluna e os envios. */
export const OBRIG_DERIVADAS: readonly string[] = ["ref_sku_definidos", "preco_custo_calculado"];

/**
 * As 4 condições da Integração (999600): o SERVIDOR as calcula (SKU, custo previsto e cadastro da cor moram fora do rascunho da tela). A tela NUNCA decide por elas num rascunho: se uma unidade delas
 * mudou no Salvar, valem como CUMPRIDAS na prévia e o banco decide (Regra 12: a tela nunca recusa o que o banco aceitaria).
 */
export const OBRIG_CALCULADAS_NO_SERVIDOR: readonly string[] = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];

/** O rótulo com a ORIGEM para Cor base / Cor apelido: produto fabricado = cadastro do tecido; comprado = variantes do produto. Outra chave (ou origem desconhecida) = o rótulo de sempre. */
export function rotuloObrigComOrigem(key: string, comprado: boolean | null | undefined): string {
  const r = OBRIG_ROTULO.get(key) ?? key;
  if (key !== "cor_base_definida" && key !== "cor_apelido_definida") return r;
  if (comprado === true) return `${r} (nas variantes do produto)`;
  if (comprado === false) return `${r} (no cadastro do tecido)`;
  return r;
}

/** chave → rótulo (o nome do campo na tela). */
export const OBRIG_ROTULO: ReadonlyMap<string, string> = new Map(OBRIG_CAMPOS.map((c) => [c.key, c.rotulo]));

/**
 * Unidade de dado → condições que ela preenche (≡ `_obrig_unidades()`): `col:` = coluna de modelos, `tab:` = tabela filha do card, `pa:`/`pi:` = coluna do
 * Produto Acabado / Importado que o Salvar do produto copia para o card. `[]` = "outra mudança" (mudar essa unidade não cumpre nenhum obrigatório).
 * Cada lista segue a ordem do catálogo.
 */
export const OBRIG_UNIDADES: Readonly<Record<string, readonly string[]>> = {
  "col:altura_cm": ["dimensoes_preenchidas"],
  "col:ano_id": ["ano_definido"],
  "col:categoria_principal_id": ["categoria_definida"],
  "col:colecao": ["colecao_preenchida"],
  "col:colecao_id": ["colecao_preenchida"],
  "col:comprimento_cm": ["dimensoes_preenchidas"],
  "col:conjunto_id": [],
  "col:croqui_url": ["anexo_croqui"],
  "col:custos_adicionais": [],
  "col:data_aprovacao": ["data_aprovacao"],
  "col:data_desenho_tecnico": ["data_desenho_tecnico"],
  "col:data_lancamento": ["colecao_preenchida", "subcolecao_preenchida", "lancamento_semana_preenchido", "data_lancamento_preenchida"],
  "col:data_lancamento_real": ["data_lancamento_real_preenchida"],
  "col:descricao_produto": ["descricao_produto_preenchida"],
  "col:desenho_tecnico_url": ["desenho_tecnico_anexado"],
  "col:estilista_id": ["estilista_definido"],
  "col:ficha_medida_url": ["ficha_medida_anexada"],
  "col:fotos_modelo": ["anexo_modelo"],
  "col:fotos_referencia": ["fotos_referencia_anexadas"],
  "col:keywords": ["keywords_preenchidas"],
  "col:largura_cm": ["dimensoes_preenchidas"],
  "col:linha_id": ["linha_definida"],
  "col:mes_id": ["mes_definido"],
  "col:molde": ["molde_preenchido"],
  "col:ncm": ["ncm_preenchido"],
  "col:nome": [],
  "col:observacoes_gerais": [],
  "col:observacoes_mao_obra": [],
  "col:observacoes_tecnicas": [],
  "col:origem": [],
  "col:peso_kg": ["peso_preenchido"],
  "col:preco_anterior": ["preco_anterior_preenchido"],
  "col:preco_atacado": ["preco_atacado_preenchido"],
  "col:preco_venda": ["preco_venda_preenchido"],
  "col:semana": ["lancamento_semana_preenchido"],
  "col:subcategoria1_id": ["subcategoria1_definida"],
  "col:subcategoria2_id": ["subcategoria2_definida"],
  "col:subcolecao": ["subcolecao_preenchida"],
  "col:tamanho_tipo": ["ref_sku_definidos"],
  "col:tecidos_planejados": ["fornecedor_definido", "tecido_planejado", "grade_todas_variantes", "tecido_com_variante"],
  "col:titulo_pagina": ["titulo_pagina_preenchido"],
  "col:versao": [],
  "pa:categoria_id": ["categoria_definida"],
  "pa:categoria_tecido_id": [],
  "pa:colecao_id": [],
  "pa:composicao": [],
  "pa:desconto_pct": [],
  "pa:empresa_id": ["fornecedor_definido"],
  "pa:foto_url": ["anexo_modelo"],
  "pa:grade_proporcao": [],
  "pa:grupo_id": [],
  "pa:linha_id": ["linha_definida"],
  "pa:markup_atacado": ["preco_atacado_preenchido"],
  "pa:markup_varejo": ["preco_venda_preenchido"],
  "pa:material_aviamento_id": [],
  "pa:nome": [],
  "pa:preco_atacado_fixo": ["preco_atacado_preenchido"],
  "pa:preco_varejo_fixo": ["preco_venda_preenchido"],
  "pa:ref_fornecedor": [],
  "pa:representante_id": [],
  "pa:semana": [],
  "pa:subcategoria1_id": ["subcategoria1_definida"],
  "pa:subcategoria2_id": ["subcategoria2_definida"],
  "pa:subcolecao": [],
  "pa:tamanho_tipo": ["ref_sku_definidos"],
  "pa:valor_unitario": ["preco_custo_calculado"],
  "pi:categoria_id": [],
  "pi:categoria_tecido_id": [],
  "pi:colecao_id": [],
  "pi:composicao": [],
  "pi:cotacao_final": [],
  "pi:cotacao_ref": [],
  "pi:data_entrega": [],
  "pi:data_pedido": [],
  "pi:data_prevista": [],
  "pi:desconto_pct": [],
  "pi:empresa_id": ["fornecedor_definido"],
  "pi:foto_url": ["anexo_modelo"],
  "pi:grade_proporcao": [],
  "pi:grupo_id": [],
  "pi:linha_id": ["linha_definida"],
  "pi:markup_atacado": ["preco_atacado_preenchido"],
  "pi:markup_varejo": ["preco_venda_preenchido"],
  "pi:material_aviamento_id": [],
  "pi:moeda_compra": [],
  "pi:moeda_intermediaria": [],
  "pi:nome": [],
  "pi:peso_kg": [],
  "pi:preco_atacado_fixo": ["preco_atacado_preenchido"],
  "pi:preco_varejo_fixo": ["preco_venda_preenchido"],
  "pi:ref_fornecedor": [],
  "pi:representante_id": [],
  "pi:semana": [],
  "pi:subcategoria1_id": [],
  "pi:subcategoria2_id": [],
  "pi:subcolecao": [],
  "pi:tamanho_tipo": ["ref_sku_definidos"],
  "pi:transporte_m2": [],
  "pi:valor_unitario": [],
  "pi:valor_unitario_m1": ["preco_custo_calculado"],
  "tab:modelo_aviamentos": ["aviamento_definido"],
  "tab:modelo_colaboradores": ["modelista_definido", "piloteiro_definido"],
  "tab:modelo_etiquetas": ["insumo_definido"],
  "tab:modelo_grades": ["grade_preenchida", "grade_todas_variantes", "ref_sku_definidos", "cor_base_definida", "cor_apelido_definida"],
  "tab:modelo_servico_mo": ["servico_mo_preenchido"],
  "tab:modelo_tecidos": ["fornecedor_definido", "tecido_planejado", "grade_todas_variantes", "tecido_com_variante", "ref_sku_definidos", "cor_base_definida", "cor_apelido_definida"],
  "tab:produto_acabado_variantes": ["ref_sku_definidos", "cor_base_definida", "cor_apelido_definida"],
  "tab:produto_importado_variantes": ["ref_sku_definidos", "cor_base_definida", "cor_apelido_definida"],
};

/**
 * Condições que NÃO SE APLICAM ao card comprado (revenda/importado) — nunca exigidas no fluxo "comprado" (≡ `_obrig_na_comprado()`): as 7 de
 * `_kanban_cond_na_comprado()` + as que o card comprado não tem (BOM fabricado, equipe, seções do Desenvolvimento).
 */
export const OBRIG_NA_COMPRADO: readonly string[] = [
  "tecido_planejado", "tecido_com_variante", "grade_todas_variantes", "cad_preenchido",
  "enviado_cad", "grade_cortada_lancada", "molde_preenchido",
  "aviamento_definido", "insumo_definido", "servico_mo_preenchido", "modelista_definido",
  "piloteiro_definido", "data_desenho_tecnico", "data_aprovacao", "anexo_croqui",
  "desenho_tecnico_anexado", "fotos_referencia_anexadas", "ficha_medida_anexada",
];

/** As condições de uma unidade (nome de unidade desconhecido = nenhuma; `hasOwn` para nome como `constructor` não achar a do protótipo). */
export function condicoesDaUnidade(unidade: string): readonly string[] {
  return Object.prototype.hasOwnProperty.call(OBRIG_UNIDADES, unidade) ? OBRIG_UNIDADES[unidade] : [];
}
