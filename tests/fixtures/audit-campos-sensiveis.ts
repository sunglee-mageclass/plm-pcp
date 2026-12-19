/**
 * Auditoria global (Deploy B, Task 4) — a REGRA DE MÁSCARA DE CUSTO e a de ÁREA em casos: a fixture que o banco (`_auditoria_campo_sensivel`, `_auditoria_area`) e o site
 * (Task 7: `src/lib/auditoria/areas.ts`, o texto "sem permissão para ver valores") leem para não se afastarem (anti-drift TS ⇄ SQL). DADOS PUROS: sem import de banco nem de `src`.
 *
 * Contrato da máscara (fail closed): `sensivel = true` → o VALOR do campo some para quem não é super admin, não é admin da loja e não enxerga custos; a CHAVE (nome do campo)
 * e o verbo continuam visíveis. A chave do de→para é um nome de COLUNA (linhas de gatilho) OU um RÓTULO em texto (linhas de seção: `Tecido 1 · perda (%)`, `Costura: aprovado`,
 * `<insumo> — a enviar`; separadores `·`, `—` e `: `).
 *   • Tabelas de DINHEIRO (lista fechada: `parcelas`, `parcelas_servico`, `modelo_servico_mo`, `producao_terceirizados` e todo `ocs_*`): só é seguro o que está na lista
 *     (`SEGURAS_DINHEIRO` por coluna, `SUFIXOS_SEGUROS` para o final do rótulo); coluna nova ou rótulo desconhecido = sensível.
 *   • As demais tabelas: palavra de dinheiro no nome (`PALAVRAS_DINHEIRO`) = sensível, menos `EXCECOES_DINHEIRO` (datas e nomes de fechamento).
 */

export const TABELAS_DINHEIRO = ["parcelas", "parcelas_servico", "modelo_servico_mo", "producao_terceirizados"] as const;
/** Todo `ocs_*` também é tabela de dinheiro (prefixo). */
export const PREFIXO_DINHEIRO = "ocs_";

/** Palavras (sem acento, minúsculas) que, no nome do campo fora das tabelas de dinheiro, o tornam sensível. Igual à regex de `_auditoria_campo_sensivel`. */
export const PALAVRAS_DINHEIRO = [
  "preco", "custo", "valor", "markup", "desconto", "multa", "frete", "moeda", "cotacao", "cambio", "taxa", "transporte", "orcamento", "margem", "landed", "tarifa", "imposto",
  "comissao", "poder_venda", "poder de venda", "mao_de_obra", "mao de obra", "mao_obra", "salario", "lucro", "faturamento",
] as const;

/** Datas e nomes de fechamento: citam "custo"/"preço" mas NÃO são valor. */
export const EXCECOES_DINHEIRO = [
  "custo_fechado_em", "custo_fechado_por_nome", "preco_varejo_fechado_em", "preco_varejo_fechado_por_nome", "preco_atacado_fechado_em", "preco_atacado_fechado_por_nome",
  "custo_terceirizados_aprovado",
] as const;

/** Finais de rótulo (depois de ` · `, ` — ` ou `: `) seguros nas tabelas de dinheiro. */
export const SUFIXOS_SEGUROS = ["aprovado", "reprovado", "pendente", "motivo", "servico", "quantidade", "quantidade pedida", "quantidade recebida", "cancelado", "artigo", "variante", "cor", "status"] as const;

export interface CasoCampo {
  tabela: string;
  campo: string;
  /** true = o valor some para quem não vê custo */
  sensivel: boolean;
}

export const CASOS_CAMPO: CasoCampo[] = [
  // ── modelos (colunas de gatilho): palavra de dinheiro = sensível; fechamentos e nomes seguem visíveis
  { tabela: "modelos", campo: "custo_total", sensivel: true },
  { tabela: "modelos", campo: "custo_previsto", sensivel: true },
  { tabela: "modelos", campo: "preco_venda", sensivel: true },
  { tabela: "modelos", campo: "preco_atacado", sensivel: true },
  { tabela: "modelos", campo: "markup_editado", sensivel: true },
  { tabela: "modelos", campo: "custos_adicionais", sensivel: true },
  { tabela: "modelos", campo: "preco_varejo_fixo", sensivel: true },
  { tabela: "modelos", campo: "Preço de venda", sensivel: true },
  { tabela: "modelos", campo: "CUSTO", sensivel: true },
  { tabela: "modelos", campo: "custo_fechado_em", sensivel: false },
  { tabela: "modelos", campo: "custo_fechado_por_nome", sensivel: false },
  { tabela: "modelos", campo: "preco_varejo_fechado_em", sensivel: false },
  { tabela: "modelos", campo: "preco_atacado_fechado_por_nome", sensivel: false },
  { tabela: "modelos", campo: "custo_terceirizados_aprovado", sensivel: false },
  { tabela: "modelos", campo: "nome", sensivel: false },
  { tabela: "modelos", campo: "lacrado", sensivel: false },
  { tabela: "modelos", campo: "status_desenvolvimento", sensivel: false },
  // ── outras tabelas fora da lista fechada: palavra de dinheiro no nome
  { tabela: "artigos", campo: "preco_por_metro", sensivel: true },
  { tabela: "artigos", campo: "historico_precos", sensivel: true },
  { tabela: "artigos", campo: "nome", sensivel: false },
  { tabela: "producao_oficina", campo: "preco_por_peca", sensivel: true },
  { tabela: "tenant_config", campo: "markup_varejo", sensivel: true },
  { tabela: "colecoes", campo: "orcamento", sensivel: true },
  { tabela: "colecoes", campo: "poder_venda_meta", sensivel: true },
  { tabela: "categorias_terceirizado", campo: "valor_padrao", sensivel: true },
  { tabela: "variantes_tecido", campo: "preco", sensivel: true },
  { tabela: "variantes_tecido", campo: "cor_base", sensivel: false },
  // ── linhas de SEÇÃO (rótulo em texto): quem decide é a palavra de dinheiro no rótulo
  { tabela: "modelo_tecidos", campo: "Tecido 1 · perda (%)", sensivel: false },
  { tabela: "modelo_tecidos", campo: "Tecido 1 · consumo", sensivel: false },
  { tabela: "modelo_tecidos", campo: "Tecido 1 · artigo", sensivel: false },
  { tabela: "modelo_aviamentos", campo: "Aviamento Botão · consumo", sensivel: false },
  { tabela: "modelo_etiquetas", campo: "Etiqueta composição · consumo", sensivel: false },
  { tabela: "modelo_grades", campo: "Grade v1 PP", sensivel: false },
  { tabela: "cad", campo: "Tecido 1 · tamanho da folha", sensivel: false },
  { tabela: "cad", campo: "Tecido 1 v2 · qtd folhas", sensivel: false },
  { tabela: "cad", campo: "Tecido 1 v2 · metragem planejada", sensivel: false },
  { tabela: "cad", campo: "Observações do molde", sensivel: false },
  { tabela: "cad", campo: "Botão · a separar", sensivel: false },
  { tabela: "cad", campo: "Etiqueta — a enviar", sensivel: false },
  { tabela: "modelos", campo: "BRINCO ANNY (ACBR0339) #30fbd580", sensivel: false },
  { tabela: "modelos", campo: "Grade v1 · Preto · sobra confirmada", sensivel: false },
  // ── modelo_servico_mo (lista fechada): o VALOR vem em ` · adicionado`/` · removido`/` · valor`; a decisão não é valor
  { tabela: "modelo_servico_mo", campo: "Costura · adicionado", sensivel: true },
  { tabela: "modelo_servico_mo", campo: "Costura · removido", sensivel: true },
  { tabela: "modelo_servico_mo", campo: "Costura · valor", sensivel: true },
  { tabela: "modelo_servico_mo", campo: "valor", sensivel: true },
  { tabela: "modelo_servico_mo", campo: "Costura · aprovado", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "Costura · motivo", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "Costura · serviço", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "Costura: aprovado", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "Costura: reprovado", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "Costura: pendente", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "aprovado", sensivel: false },
  { tabela: "modelo_servico_mo", campo: "motivo_reprovacao", sensivel: false },
  // ── financeiro e compras (lista fechada)
  { tabela: "parcelas", campo: "valor", sensivel: true },
  { tabela: "parcelas", campo: "status", sensivel: false },
  { tabela: "parcelas", campo: "data_vencimento", sensivel: false },
  { tabela: "parcelas", campo: "data_pagamento", sensivel: false },
  { tabela: "parcelas", campo: "coluna_nova_qualquer", sensivel: true },
  { tabela: "parcelas_servico", campo: "valor_pago", sensivel: true },
  { tabela: "parcelas_servico", campo: "status", sensivel: false },
  { tabela: "producao_terceirizados", campo: "preco_metro_unidade", sensivel: true },
  { tabela: "producao_terceirizados", campo: "desconto_total", sensivel: true },
  { tabela: "producao_terceirizados", campo: "multa_total", sensivel: true },
  { tabela: "producao_terceirizados", campo: "nf_saida", sensivel: true },
  { tabela: "producao_terceirizados", campo: "status", sensivel: false },
  { tabela: "producao_terceirizados", campo: "quantidade_recebida", sensivel: false },
  { tabela: "ocs_tecido", campo: "valor_previsto_total", sensivel: true },
  { tabela: "ocs_tecido", campo: "valor_real_total", sensivel: true },
  { tabela: "ocs_tecido", campo: "nfs", sensivel: true },
  { tabela: "ocs_tecido", campo: "nf_historico", sensivel: true },
  { tabela: "ocs_tecido", campo: "parcelas_recebimento", sensivel: true },
  { tabela: "ocs_tecido", campo: "status", sensivel: false },
  { tabela: "ocs_tecido", campo: "data_pedido", sensivel: false },
  { tabela: "ocs_tecido_itens", campo: "preco", sensivel: true },
  { tabela: "ocs_tecido_itens", campo: "quantidade_pedida", sensivel: false },
  { tabela: "ocs_aviamento_itens", campo: "preco", sensivel: true },
  { tabela: "ocs_importado", campo: "transporte_m2", sensivel: true },
  { tabela: "ocs_importado", campo: "cotacao_final", sensivel: true },
  { tabela: "ocs_importado", campo: "moeda_compra", sensivel: true },
  { tabela: "ocs_importado", campo: "desconto_pct", sensivel: true },
  { tabela: "ocs_importado", campo: "custo_unitario_landed_real", sensivel: true },
  { tabela: "ocs_importado_itens", campo: "valor_unitario_m1", sensivel: true },
  { tabela: "ocs_p_acabado", campo: "valor_unitario", sensivel: true },
  { tabela: "ocs_p_acabado_itens", campo: "valor_bruto", sensivel: true },
  { tabela: "ocs_p_acabado_itens", campo: "qtd_total", sensivel: false },
  { tabela: "ocs_etiqueta_itens", campo: "preco", sensivel: true },
  { tabela: "ocs_etiqueta_itens", campo: "quantidade_recebida", sensivel: false },
  { tabela: "ocs_tecido", campo: "Item Crinol · quantidade", sensivel: false },
  { tabela: "ocs_tecido", campo: "Item Crinol · preço", sensivel: true },
  // ── entrada inválida: fail closed
  { tabela: "modelos", campo: "", sensivel: true },
  { tabela: "modelos", campo: "   ", sensivel: true },
];

/**
 * Colunas das tabelas de dinheiro CLASSIFICADAS uma a uma (o teste confere contra o catálogo: coluna nova numa destas tabelas sem entrar aqui reprova o teste).
 * `seguras` = o VALOR pode aparecer para quem não vê custo; `sensiveis` = some.
 */
export const COLUNAS_DINHEIRO: Record<string, { seguras: string[]; sensiveis: string[] }> = {
  parcelas: {
    seguras: ["id", "tenant_id", "tipo_oc", "oc_tecido_id", "oc_aviamento_id", "oc_etiqueta_id", "oc_p_acabado_id", "oc_importado_id", "empresa_id", "numero_parcela", "data_vencimento", "data_pagamento", "status", "comprovante_url", "created_at", "dias_offset", "vencimento_manual"],
    sensiveis: ["valor"],
  },
  parcelas_servico: {
    seguras: ["id", "tenant_id", "producao_terceirizado_id", "numero_parcela", "data_vencimento", "status", "data_pagamento", "created_at", "comprovante_url", "vencimento_manual"],
    sensiveis: ["valor_pago"],
  },
  modelo_servico_mo: {
    seguras: ["id", "tenant_id", "modelo_id", "categoria_terceirizado_id", "aprovado", "motivo_reprovacao", "observacoes", "created_at", "updated_at", "empresa_id"],
    sensiveis: ["valor"],
  },
  producao_terceirizados: {
    seguras: [
      "id", "cad_id", "tenant_id", "categoria_terceirizado_id", "ativo", "quantidade_enviada", "quantidade_recebida", "quantidade_defeito", "data_enviado", "data_prevista", "data_entregue", "status",
      "observacao", "aviamentos_enviados", "created_at", "interno", "colaborador_id", "tecidos_enviados", "numero_parcelas", "aprovado", "representante_id", "empresa_id", "detalhado", "grade_detalhe",
      "rev", "pt_data_saida", "pt_data_entrada", "pt_aprovacao", "peca_foto", "peca_foto_data", "mo_linha_id", "peca_foto_previsao",
    ],
    sensiveis: ["preco_metro_unidade", "desconto_total", "multa_total", "nf_saida", "nf_entrada"],
  },
};
/** Colunas SENSÍVEIS das tabelas `ocs_*` (o resto das colunas delas tem de estar na lista segura da função; o teste confere coluna a coluna). */
export const OCS_SENSIVEIS = [
  "valor_previsto_total", "valor_real_total", "nfs", "nf_historico", "parcelas_recebimento", "preco", "valor_unitario", "desconto_pct", "valor_bruto", "valor_total_desconto", "valor_unitario_real",
  "moeda_compra", "moeda_intermediaria", "valor_unitario_m1", "cotacao_ref", "peso_kg", "transporte_m2", "cotacao_final", "custo_unitario_landed_real", "cotacao",
] as const;

/** Colunas SEGURAS das `ocs_*` (cabeçalho e itens das 5 famílias; o catálogo da cópia manda). Coluna nova de `ocs_*` fora das duas listas reprova o teste: classifique-a aqui ou em `OCS_SENSIVEIS`. */
export const OCS_SEGURAS = [
  "numero_pedido", "numero", "responsavel_id", "responsavel_nome", "data_pedido", "data_prevista_entrega", "data_prevista", "data_entrega", "data_nota_entrada", "prazo_pagamento", "quantidade_prazos",
  "modelo_sugerido_url", "observacoes_entrega", "observacoes_defeitos", "anexo_pedido_url", "anexo_nf_url", "nf_url", "etiqueta_lavagem_urls", "etiqueta_lavagem_url_1", "etiqueta_lavagem_url_2",
  "is_rolo", "rolo_codigo", "rolo_origem_item_id", "rolo_rua", "rolo_prateleira", "recebimento_responsavel_id", "recebimento_responsavel_nome", "responsavel_recebimento_id", "entrada", "entrada_colecao_id",
  "entrada_colecao", "entrada_subcolecao", "entrada_mes", "entrada_ano", "produto_acabado_id", "produto_importado_id", "nome_produto", "grupo_id", "categoria_id", "subcategoria1_id", "subcategoria2_id",
  "ref_fornecedor", "composicao", "grade_proporcao", "grade_detalhe", "variantes", "qtd_total", "nota_fiscal", "devolucao", "revisao", "ordem", "rotulo", "base", "percentual", "data_vencimento",
  "oc_id", "oc_tecido_id", "oc_aviamento_id", "oc_etiqueta_id", "oc_importado_id", "artigo_id", "artigo_numero", "variante_tecido_id", "quantidade_pedida", "quantidade_recebida", "cancelado", "rendimento",
  "estoque_zerado", "cq_observacao", "cq_ok", "cq_alertar_estilo", "cq_estilo_ok", "cq_pendente_troca", "cq_alerta_status", "substitui_item_id", "rolos_planejados", "aviamento_id", "variante_aviamento_id",
  "etiqueta_id", "variante_etiqueta_id", "empresa_id", "representante_id", "status", "rev", "id", "tenant_id", "created_at", "updated_at", "parcelas_entrega",
] as const;

/** As 13 áreas (chaves ASCII). A Task 7 mapeia cada uma para o texto da tela. `outros` pega o que nenhuma regra conhece: nunca some. */
export const AREAS = [
  "planejamento", "explosao", "pcp_servicos", "cq_expedicao", "estoque", "compras", "financeiro", "cadastros", "usuarios", "configuracoes", "integracao", "sistema", "outros",
] as const;
export type AreaAudit = (typeof AREAS)[number];

/** Tabela (nome técnico) → área. Inclui as tabelas das Tasks 3/5 (OCs, itens, papéis, variantes, coleções…): têm de cair numa área própria, não em `outros`. */
export const AREAS_POR_TABELA: Record<string, AreaAudit> = {
  // planejamento / desenvolvimento
  modelos: "planejamento", modelo_tecidos: "planejamento", modelo_aviamentos: "planejamento", modelo_etiquetas: "planejamento", modelo_grades: "planejamento", modelo_servico_mo: "planejamento",
  modelo_skus: "planejamento", modelo_peca_teste_mini: "planejamento", modelo_peca_teste_mini_linhas: "planejamento", modelo_peca_teste_mini_tentativas: "planejamento",
  plan_tecido_slots: "planejamento", colecoes: "planejamento", colecao_semanas: "planejamento", colecao_subcolecoes: "planejamento", colecao_pv_itens: "planejamento", otb_simulacoes: "planejamento",
  mix_padroes: "planejamento", produtos_acabados: "planejamento", produto_acabado_variantes: "planejamento", produtos_importados: "planejamento", produto_importado_variantes: "planejamento",
  // explosão
  cad: "explosao", cad_tecidos: "explosao", cad_tecido_variantes: "explosao", cad_grades: "explosao", cad_aviamentos: "explosao", cad_etiquetas: "explosao",
  // pcp e serviços
  producao_terceirizados: "pcp_servicos", producao_oficina: "pcp_servicos", producao_acabamento: "pcp_servicos",
  // cq e expedição
  controle_qualidade: "cq_expedicao", cq_variantes: "cq_expedicao", cq_pos_variantes: "cq_expedicao", direcionamento: "cq_expedicao", direcionamento_lojas: "cq_expedicao", direcionamento_controle: "cq_expedicao",
  lancamentos: "cq_expedicao", loja_direcionamento_base_linha: "cq_expedicao",
  // estoque
  estoque_tecido_baixas: "estoque", estoque_peca_teste_baixas: "estoque", estoque_mov_log: "estoque", ordens_saida_tecido: "estoque", ordens_saida_aviamento: "estoque", ordens_saida_aviamento_itens: "estoque",
  armarios: "estoque", armario_itens: "estoque", enderecamento_tecido: "estoque", destinos_saida: "estoque",
  // compras
  ocs_tecido: "compras", ocs_tecido_itens: "compras", ocs_aviamento: "compras", ocs_aviamento_itens: "compras", ocs_etiqueta: "compras", ocs_etiqueta_itens: "compras",
  ocs_p_acabado: "compras", ocs_p_acabado_itens: "compras", ocs_importado: "compras", ocs_importado_itens: "compras", ocs_importado_etapas: "compras",
  // financeiro
  parcelas: "financeiro", parcelas_servico: "financeiro",
  // cadastros
  artigos: "cadastros", artigo_categorias_tecido: "cadastros", variantes_tecido: "cadastros", variantes_aviamento: "cadastros", aviamentos: "cadastros", etiquetas: "cadastros", colaboradores: "cadastros",
  empresas: "cadastros", empresa_categorias_fornecedor: "cadastros", representantes: "cadastros", cores: "cadastros", cores_apelido: "cadastros", linhas: "cadastros", categorias_terceirizado: "cadastros",
  categorias_tecido: "cadastros", lojas_direcionamento: "cadastros", lancamento_opcoes: "cadastros", tipos_colaborador: "cadastros", tipos_insumo: "cadastros",
  // usuários e permissões
  users: "usuarios", user_roles: "usuarios", user_permissions: "usuarios", papeis: "usuarios", papel_permissoes: "usuarios",
  // configurações
  tenant_config: "configuracoes", markup_faixas: "configuracoes", markup_arquitetura: "configuracoes",
  // integração
  integracao_config: "integracao", integracao_produtos: "integracao", integracao_linhas: "integracao", integracao_chaves: "integracao",
  // sistema
  tenants: "sistema", system_settings: "sistema",
  // o que ninguém conhece cai em `outros` (nunca some)
  tabela_que_nao_existe: "outros", _bkp_qualquer: "outros", "": "outros",
};
