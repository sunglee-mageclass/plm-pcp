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
export const SUFIXOS_SEGUROS = ["aprovado", "reprovado", "pendente", "motivo", "servico", "quantidade", "quantidade pedida", "quantidade recebida", "cancelado", "artigo", "variante", "cor", "status", "rendimento", "rolos planejados", "cq aprovado", "cq alerta", "cq observacao"] as const;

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
  { tabela: "producao_terceirizados", campo: "nf_saida", sensivel: false },
  { tabela: "producao_terceirizados", campo: "nf_entrada", sensivel: false },
  { tabela: "producao_terceirizados", campo: "status", sensivel: false },
  { tabela: "producao_terceirizados", campo: "quantidade_recebida", sensivel: false },
  { tabela: "ocs_tecido", campo: "valor_previsto_total", sensivel: true },
  { tabela: "ocs_tecido", campo: "valor_real_total", sensivel: true },
  { tabela: "ocs_tecido", campo: "nfs", sensivel: false },
  { tabela: "ocs_tecido", campo: "nf_historico", sensivel: false },
  { tabela: "ocs_tecido", campo: "parcelas_recebimento", sensivel: false },
  { tabela: "ocs_aviamento", campo: "nfs", sensivel: false },
  { tabela: "ocs_etiqueta", campo: "parcelas_recebimento", sensivel: false },
  // itens da OC de tecido (640000): rendimento, plano de rolos e CQ do item não são dinheiro; o preço é
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · Rendimento", sensivel: false },
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · Rolos planejados", sensivel: false },
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · CQ aprovado", sensivel: false },
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · CQ alerta", sensivel: false },
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · CQ observação", sensivel: false },
  { tabela: "ocs_tecido", campo: "Cetim Rosa - Rosa · Preço", sensivel: true },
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
      "rev", "pt_data_saida", "pt_data_entrada", "pt_aprovacao", "peca_foto", "peca_foto_data", "mo_linha_id", "peca_foto_previsao", "nf_saida", "nf_entrada",
    ],
    sensiveis: ["preco_metro_unidade", "desconto_total", "multa_total"],
  },
};
/** Colunas SENSÍVEIS das tabelas `ocs_*` (o resto das colunas delas tem de estar na lista segura da função; o teste confere coluna a coluna). */
export const OCS_SENSIVEIS = [
  "valor_previsto_total", "valor_real_total", "preco", "valor_unitario", "desconto_pct", "valor_bruto", "valor_total_desconto", "valor_unitario_real",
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
  "nfs", "nf_historico", "parcelas_recebimento", "estoque_zerado", "cq_observacao", "cq_ok", "cq_alertar_estilo", "cq_estilo_ok", "cq_pendente_troca", "cq_alerta_status", "substitui_item_id", "rolos_planejados", "aviamento_id", "variante_aviamento_id",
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
  // Mural (20261231940000/950000/960000): toda tabela `mural_*` cai em planejamento (a _auditoria_area ensina o PREFIXO, na 950000; as tabelas das outras migrations do Mural entram pelo mesmo prefixo)
  mural_vagas: "planejamento", mural_pedidos_troca: "planejamento", mural_adesivos: "planejamento", mural_referencias: "planejamento", mural_referencias_arranjo: "planejamento", mural_aparencia: "planejamento",
  mix_padroes: "planejamento", produtos_acabados: "planejamento", produto_acabado_variantes: "planejamento", produtos_importados: "planejamento", produto_importado_variantes: "planejamento",
  // explosão
  cad: "explosao", cad_tecidos: "explosao", cad_tecido_variantes: "explosao", cad_grades: "explosao", cad_aviamentos: "explosao", cad_etiquetas: "explosao",
  // pcp e serviços
  producao_terceirizados: "pcp_servicos", producao_oficina: "pcp_servicos", producao_acabamento: "pcp_servicos",
  // CQ do PCP (999900/999920, Deploy F): a `_auditoria_area` manda `producao_cq_pcp` para a área dos serviços do PCP
  producao_cq_pcp: "pcp_servicos",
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
  tenants: "sistema", system_settings: "sistema", audit_log: "sistema", // audit_log: o registro da exportação do Excel (fica na própria Auditoria)
  // o que ninguém conhece cai em `outros` (nunca some)
  tabela_que_nao_existe: "outros", _bkp_qualquer: "outros", "": "outros",
};

/**
 * N3 (rodada 3): as colunas JSON PERMITIDAS (NUMJSON_SEGURAS) passam inteiras para quem não vê custos — só o NOME da chave de dentro é julgado (palavra de dinheiro). Uma chave de dinheiro
 * nova SEM palavra de dinheiro no nome ('total', 'vl_nf', 'liquido') passaria. O teste de deriva varre as chaves de dentro (qualquer profundidade) dos dados da cópia e do histórico da
 * Auditoria e reprova a que não estiver aqui: CONFIRA se é dinheiro (então tire a coluna de NUMJSON_SEGURAS ou ponha a palavra na regra do nome); se não for, acrescente na lista da coluna.
 * ⚠️ Só chave de PROPRIEDADE entra: chave que é DADO (uuid de variante, tamanho '34|PPP', 'PP', ordinal '1') é filtrada por JSON_CHAVE_DE_DADO. Nada de aspas duplas nos comentários (a leitura da lista usa as aspas).
 */
export const JSON_CHAVE_DE_DADO: string[] = [
  "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", // uuid de variante, cor, etiqueta
  "^[0-9]+$", // ordinal da variante, semana
  "^[0-9]+\\|.+$", // tamanho da grade, ex. 34 barra PPP
  "^(PPP|PP|P|M|G|GG|GGG|XG|UN)$", // tamanho solto
];

/** Colunas JSON permitidas cujas chaves são NOME escolhido pela loja (status do kanban, seção, rótulo): regra de passagem de etapa, nunca dinheiro — não se vigiam as chaves. */
export const JSON_CHAVEADAS_PELA_LOJA: string[] = [
  "tenant_config.campos_editaveis", "tenant_config.confeccao_prioridade", "tenant_config.etapas_acabamento", "tenant_config.etapas_pl_kanban", "tenant_config.etapas_pl_requisitos",
  "tenant_config.explosao_requisitos", "tenant_config.kanban_requisitos", "tenant_config.kanban_requisitos_excecoes", "tenant_config.kanban_transicoes", "tenant_config.pcp_etapas",
  "tenant_config.revenda_campos", "tenant_config.revenda_kanban_colunas", "tenant_config.revenda_kanban_requisitos", "tenant_config.revenda_kanban_transicoes", "tenant_config.status_kanban",
  "tenant_config.tab_labels", "tenant_config.tamanhos_grade", "tenant_config.tamanhos_sku",
];

/** Nomes de propriedade conhecidos DENTRO de cada coluna JSON permitida vigiada (fora as chaves de dado). Coluna ausente = nenhuma chave de propriedade conhecida. */
export const JSON_CHAVES_INTERNAS: Record<string, string[]> = {
  "cad.deficit_corte": ["baixada", "deficit", "enviada", "numero", "ordem", "tipo", "variante"],
  "controle_qualidade.shooting_variantes": ["foto"],
  "modelos.revisao_pendente": ["cq", "direcionamento", "kanban", "lancamentos", "terceirizados"],
  "ocs_aviamento.nfs": ["data", "url"],
  "ocs_etiqueta.nfs": ["data", "url"],
  "ocs_tecido.nfs": ["data", "url"],
  "ocs_tecido.nf_historico": ["data", "url"],
  // CQ do PCP (999900): a lista de linhas do CQ, `[{chave, rotulo, manual, medidas: [{tam, cm}]}]` (o `tam` é o tamanho da grade; `cm` é a medida em centímetros)
  "producao_cq_pcp.linhas": ["chave", "cm", "manual", "medidas", "rotulo", "tam"],
  "producao_terceirizados.nf_entrada": ["data", "url"],
  "producao_terceirizados.nf_saida": ["data", "url"],
  "ocs_aviamento.parcelas_recebimento": ["data", "recebido"],
  "ocs_etiqueta.parcelas_recebimento": ["data", "recebido"],
  "ocs_tecido.parcelas_recebimento": ["data", "recebido"],
  "ocs_importado.grade_detalhe": ["defeito", "pedida", "recebida"],
  "ocs_importado_itens.grade_detalhe": ["defeito", "pedida", "recebida"],
  "ocs_p_acabado.grade_detalhe": ["defeito", "pedida", "recebida"],
  "ocs_p_acabado_itens.grade_detalhe": ["defeito", "pedida", "recebida"],
  "producao_terceirizados.grade_detalhe": ["cortada", "defeito", "enviada", "recebida"],
  "ocs_importado.variantes": ["_touched", "cor_apelido_id", "cor_id", "id", "ordem", "peso", "produto_importado_id", "qtd", "tenant_id"],
  "ocs_importado_itens.variantes": ["_touched", "cor_apelido_id", "cor_id", "id", "ordem", "peso", "produto_importado_id", "qtd", "tenant_id"],
  "ocs_p_acabado.variantes": ["cor_apelido_id", "cor_id", "ordem", "peso", "qtd"],
  "ocs_p_acabado_itens.variantes": ["cor_apelido_id", "cor_id", "ordem", "peso", "qtd"],
  "ocs_tecido_itens.rolos_planejados": ["cq_alerta", "cq_ok", "obs", "qtd"],
  "variantes_tecido.enderecos": ["prateleira", "rua"],
  // configuração da loja com chave FIXA (as de status/seção estão em JSON_CHAVEADAS_PELA_LOJA). 'margem' e 'markup' têm palavra de dinheiro no nome: a máscara os esconde mesmo sendo limiar/interruptor.
  "tenant_config.direcionamento_leitura": ["limiar", "margem", "opcao4x"],
  "tenant_config.direcionamento_regras": ["lojas", "min", "params", "pausada", "qtd", "soSeTodas", "teto", "tipo"],
  "tenant_config.insumos_padrao": ["consumo", "cor_id", "etiqueta_id"],
  "tenant_config.leadtime": ["etapas", "idealDias", "key", "slaServico", "tipo"],
  "tenant_config.modules": ["armario", "cadastro", "criacao", "dashboard", "distribuicao", "entrada_saida", "etapas_pl", "financeiro", "manual", "markup", "otb", "producao", "produto_acabado", "produto_importado", "visao_geral"],
  "tenant_config.ref_config": ["acabado", "importado", "interno", "num_digitos", "num_inicio", "partes", "sigla_familia", "sigla_taxonomia"],
  "tenant_config.sku_config": ["cor_no_nome", "partes", "separadores"],  // Campos obrigatórios (Deploy E, 998800): as chaves de fora (`proprio`, `comprado` e, desde a 999500, `inicio` = o ponto de partida por kanban, só nomes de coluna) e as 43 chaves do catálogo (OBRIG_CAMPOS; as 4 da Integração entraram na 999600). As 4 com 'preco' no nome (preco_venda/atacado/anterior/custo) a máscara
  // esconde pelo nome, uma a uma EM QUALQUER LUGAR, menos DENTRO deste mapa (999600, Task 16: isenção estreita, `OBRIG_CHAVES_DINHEIRO_ISENTAS`); as demais passam. Catálogo novo = o teste de auditoria-mascara reprova até a lista ser atualizada aqui.
  "tenant_config.obrig_colunas": ["anexo_croqui", "anexo_modelo", "ano_definido", "aviamento_definido", "categoria_definida", "colecao_preenchida", "comprado", "cor_apelido_definida", "cor_base_definida", "data_aprovacao", "data_desenho_tecnico", "data_lancamento_preenchida", "data_lancamento_real_preenchida", "descricao_produto_preenchida", "desenho_tecnico_anexado", "dimensoes_preenchidas", "estilista_definido", "ficha_medida_anexada", "fornecedor_definido", "fotos_referencia_anexadas", "grade_preenchida", "grade_todas_variantes", "inicio", "insumo_definido", "keywords_preenchidas", "lancamento_semana_preenchido", "linha_definida", "mes_definido", "modelista_definido", "molde_preenchido", "ncm_preenchido", "peso_preenchido", "piloteiro_definido", "preco_anterior_preenchido", "preco_atacado_preenchido", "preco_custo_calculado", "preco_venda_preenchido", "proprio", "ref_sku_definidos", "servico_mo_preenchido", "subcategoria1_definida", "subcategoria2_definida", "subcolecao_preenchida", "tecido_com_variante", "tecido_planejado", "titulo_pagina_preenchido"],
};

// ───────────────────────── C1 (rodada 1 da revisão): número e JSON só aparecem para quem não vê custo se estiverem numa LISTA PERMITIDA ─────────────────────────
/**
 * Regra INVERTIDA para valor NÚMERO ou JSON no `dados` de uma linha de auditoria (a regra por NOME de coluna falha aberta: `insumos_total` não tem palavra de dinheiro e era dinheiro).
 * Quem não é super admin, não é admin da loja e não enxerga custos só recebe um número/JSON se a chave estiver aqui: `tabela.coluna` (linha de gatilho) ou o FIM do rótulo (linha de seção/ação).
 * Número ou JSON fora das listas = `{"de":null,"para":null,"oculto":true}`. Texto, data, uuid e booleano seguem a regra por nome (e o texto passa por `_auditoria_sem_valor`).
 * Anti-drift no catálogo (audg-leitura.test.ts): toda coluna numérica/JSON de tabela com o gatilho fn_audit tem de estar em UMA das duas listas; coluna nova = o teste reprova até alguém classificar.
 */
export const NUMJSON_SEGURAS: string[] = [
  "artigos.largura_estimada", "artigos.rendimento", "artigos.rev", "aviamentos.largura_exata", "aviamentos.largura_exata_vazado", "cad.deficit_corte",
  "cad.proporcoes_replanejadas", "cad.rev", "categorias_produto.sla_oficina", "categorias_terceirizado.ordem", "colecoes.otb_rev", "colecoes.plan_rev",
  "controle_qualidade.datas_conserto_pos", "controle_qualidade.fotografado_variantes", "controle_qualidade.fotografado_variantes_pos",
  "controle_qualidade.pecas_faltantes", "controle_qualidade.pecas_incompletas", "controle_qualidade.pecas_sem_etiqueta", "controle_qualidade.rev",
  "controle_qualidade.shooting_variantes", "direcionamento.ecommerce", "direcionamento.ecommerce_total", "direcionamento.grade_real_total", "direcionamento.loja_fisica",
  "direcionamento.loja_fisica_total", "direcionamento.real", "direcionamento.variante_numero", "direcionamento_lojas.grades", "direcionamento_lojas.variante_numero",
  "estoque_peca_teste_baixas.quantidade", "estoque_tecido_baixas.quantidade", "lancamento_opcoes.numero", "lojas_direcionamento.ordem",
  "modelo_peca_teste_mini_linhas.a_enviar", "modelo_peca_teste_mini_linhas.b_a_enviar", "modelo_peca_teste_mini_linhas.b_baixado",
  "modelo_peca_teste_mini_linhas.b_consumo", "modelo_peca_teste_mini_linhas.b_faltou", "modelo_peca_teste_mini_linhas.b_fontes",
  "modelo_peca_teste_mini_linhas.b_loss_percent", "modelo_peca_teste_mini_linhas.b_necessaria", "modelo_peca_teste_mini_linhas.consumo",
  "modelo_peca_teste_mini_linhas.loss_percent", "modelo_peca_teste_tentativas.numero", "modelo_peca_teste_tentativas.rev", "modelos.altura_cm", "modelos.comprimento_cm",
  "modelos.largura_cm", "modelos.peso_kg", "modelos.proporcoes", "modelos.rev", "modelos.revisao_pendente", "modelos.versao", "ocs_aviamento.quantidade_prazos",
  "ocs_aviamento.rev", "ocs_aviamento_itens.quantidade_pedida", "ocs_aviamento_itens.quantidade_recebida", "ocs_etiqueta.quantidade_prazos", "ocs_etiqueta.rev", "ocs_etiqueta_itens.quantidade_pedida", "ocs_etiqueta_itens.quantidade_recebida", "ocs_importado.grade_detalhe", "ocs_importado.grade_proporcao", "ocs_importado.qtd_total",
  "ocs_importado.rev", "ocs_importado.variantes", "ocs_importado_itens.grade_detalhe", "ocs_importado_itens.grade_proporcao", "ocs_importado_itens.ordem",
  "ocs_importado_itens.qtd_total", "ocs_importado_itens.variantes", "ocs_p_acabado.grade_detalhe", "ocs_p_acabado.grade_proporcao", "ocs_p_acabado.parcelas_entrega",
  "ocs_p_acabado.qtd_total", "ocs_p_acabado.rev", "ocs_p_acabado.variantes", "ocs_p_acabado_itens.grade_detalhe", "ocs_p_acabado_itens.grade_proporcao",
  "ocs_p_acabado_itens.ordem", "ocs_p_acabado_itens.qtd_total", "ocs_p_acabado_itens.variantes", "ocs_tecido.entrada_mes", "ocs_tecido.quantidade_prazos",
  "ocs_tecido.rev", "ocs_tecido_itens.quantidade_pedida", "ocs_tecido_itens.quantidade_recebida", "ordens_saida_aviamento.numero", "ordens_saida_aviamento_itens.baixa", "ordens_saida_aviamento_itens.reserva", "ordens_saida_tecido.numero",
  "parcelas.dias_offset", "parcelas.numero_parcela", "parcelas_servico.numero_parcela", "producao_oficina.quantidade_defeito", "producao_oficina.quantidade_enviada",
  "producao_oficina.quantidade_recebida", "producao_terceirizados.aviamentos_enviados", "producao_terceirizados.grade_detalhe", "producao_terceirizados.numero_parcelas",
  "producao_terceirizados.quantidade_defeito", "producao_terceirizados.quantidade_enviada", "producao_terceirizados.quantidade_recebida", "producao_terceirizados.rev",
  "producao_terceirizados.tecidos_enviados", "produtos_acabados.grade_proporcao", "produtos_acabados.qtd_total", "produtos_acabados.rev",
  "produtos_importados.grade_proporcao", "produtos_importados.peso_kg", "produtos_importados.qtd_total", "produtos_importados.rev", "subcategorias1_produto.sla_oficina",
  "tenant_config.campos_editaveis", "tenant_config.confeccao_prioridade", "tenant_config.direcionamento_leitura", "tenant_config.direcionamento_regras",
  "tenant_config.estoque_critico_aviamento", "tenant_config.estoque_critico_threshold", "tenant_config.etapas_acabamento", "tenant_config.etapas_pl_kanban",
  "tenant_config.etapas_pl_requisitos", "tenant_config.explosao_requisitos", "tenant_config.insumos_padrao", "tenant_config.kanban_requisitos",
  "tenant_config.kanban_requisitos_excecoes", "tenant_config.kanban_transicoes", "tenant_config.leadtime", "tenant_config.loss_padrao", "tenant_config.modules",
  "tenant_config.pcp_etapas", "tenant_config.ref_config", "tenant_config.revenda_campos", "tenant_config.revenda_kanban_colunas",
  "tenant_config.revenda_kanban_requisitos", "tenant_config.revenda_kanban_transicoes", "tenant_config.sku_config", "tenant_config.status_kanban",
  "tenant_config.tab_labels", "tenant_config.tamanhos_grade", "tenant_config.tamanhos_sku", "variantes_tecido.enderecos",
  // rodada 2: o que NÃO é dinheiro e sumia (arquivos, plano de rolos, parcelas de ENTREGA, NFs como arquivo, quantidades, ordem, rev)
  "armarios.colunas", "armarios.ordem", "artigos.etiqueta_lavagem_urls", "colecao_mixes.ordem", "colecao_subcolecoes.datas_semanas", "colecao_subcolecoes.ordem", "colecao_subcolecoes.semanas", "enderecamento_tecido.quantidade", "mix_padroes.rev", "modelo_etiquetas.consumo", "modelo_etiquetas.loss_percent", "modelo_etiquetas.numero", "modelo_observacoes.ordem", "modelos.fotos_modelo", "modelos.fotos_referencia", "modelos.tecidos_planejados", "ocs_aviamento.nfs", "ocs_aviamento.parcelas_recebimento", "ocs_etiqueta.nfs", "ocs_etiqueta.parcelas_recebimento", "ocs_tecido.etiqueta_lavagem_urls", "ocs_tecido.nf_historico", "ocs_tecido.nfs", "ocs_tecido.parcelas_recebimento", "ocs_tecido_itens.artigo_numero", "ocs_tecido_itens.rendimento", "ocs_tecido_itens.rolos_planejados", "producao_terceirizados.nf_entrada", "producao_terceirizados.nf_saida",
  // Mural (991000): a posição e o tamanho do adesivo NÃO são custo (decisão do dono, 22/dez). São COLUNAS do catálogo (o teste de deriva as exige lá).
  "mural_adesivos.x", "mural_adesivos.y", "mural_adesivos.largura", "mural_adesivos.altura",
  // Campos obrigatórios (998800): o mapa campo → coluna (`jsonb`) e a lista dos campos que a loja pode exigir (`text[]`) NÃO são custo (decisão do coordenador, Task 8). `tenant_config.obrig_exige_envio` é booleano: este crivo não o julga, fica fora.
  "tenant_config.obrig_colunas", "tenant_config_obrig_permitidos.campos",
  // CQ do PCP (999910, Deploy F): as medidas em centímetros por linha e tamanho (`linhas`) e o contador de revisão (`rev`) NÃO são custo. São COLUNAS do catálogo (o teste de deriva as exige lá).
  "producao_cq_pcp.linhas", "producao_cq_pcp.rev",
];
/**
 * Chaves do registro `Fotos de referência reorganizadas` do Mural (`_audit_acao` na tabela `mural_referencias_arranjo`; 991000): a contagem e as listas de CAMINHOS das fotos. NÃO são colunas da tabela, por isso ficam
 * FORA de `NUMJSON_SEGURAS` (o teste de deriva exige que toda entrada dessa lista exista no catálogo); a função SQL e o espelho do site as permitem junto das demais (o teste unitário une as duas listas).
 */
export const NUMJSON_SEGURAS_ACAO: string[] = [
  "mural_referencias_arranjo.fotos_na_ordem", "mural_referencias_arranjo.escondeu", "mural_referencias_arranjo.voltou_a_mostrar", "mural_referencias_arranjo.adicionou", "mural_referencias_arranjo.removeu",
];
/**
 * Chaves de ROTULO (linha de ação, não coluna) cujo número é seguro só numa TABELA (991000, revisão final A-M1): o registro "Repetição criada pela vaga do Mural" grava o número da versão do card em `Versão` na tabela
 * `modelos`. Par EXATO tabela + chave (com acento e maiúscula). Não entra em `NUMJSON_SEGURAS` (não é coluna) nem na lista de finais de rótulo (valeria para qualquer tabela): a função SQL e o espelho do site têm uma condição própria.
 */
export const NUMJSON_ROTULOS_POR_TABELA: { tabela: string; chave: string }[] = [{ tabela: "modelos", chave: "Versão" }];
/** Colunas numéricas/JSON de tabelas auditadas que são DINHEIRO (ou têm palavra de dinheiro no nome): o valor some. */
export const NUMJSON_DINHEIRO: string[] = [
  "artigos.historico_precos", "artigos.preco", "artigos.preco_por_metro", "aviamentos.preco", "categorias_terceirizado.valor_padrao", "colecoes.orcamento",
  "colecoes.perda_markup", "colecoes.poder_venda_meta", "linhas.markup", "linhas.markup_max", "linhas.markup_min", "modelos.custo_aviamento_total",
  "modelos.custo_entretela_total", "modelos.custo_forro_total", "modelos.custo_peca_previsto", "modelos.custo_simulado", "modelos.custo_tecido_total",
  "modelos.custo_terceirizados_previsto", "modelos.custos_adicionais", "modelos.markup_editado", "modelos.preco_anterior", "modelos.preco_atacado",
  "modelos.preco_venda", "ocs_aviamento_itens.preco", "ocs_etiqueta_itens.preco",
  "ocs_importado.cotacao_final", "ocs_importado.cotacao_ref", "ocs_importado.custo_unitario_landed_real", "ocs_importado.desconto_pct", "ocs_importado.peso_kg",
  "ocs_importado.transporte_m2", "ocs_importado.valor_bruto", "ocs_importado.valor_total_desconto", "ocs_importado.valor_unitario_m1",
  "ocs_importado.valor_unitario_real", "ocs_importado_itens.custo_unitario_landed_real", "ocs_importado_itens.desconto_pct", "ocs_importado_itens.peso_kg",
  "ocs_importado_itens.transporte_m2", "ocs_importado_itens.valor_bruto", "ocs_importado_itens.valor_total_desconto", "ocs_importado_itens.valor_unitario_m1",
  "ocs_importado_itens.valor_unitario_real", "ocs_p_acabado.desconto_pct", "ocs_p_acabado.valor_bruto", "ocs_p_acabado.valor_total_desconto",
  "ocs_p_acabado.valor_unitario", "ocs_p_acabado.valor_unitario_real", "ocs_p_acabado_itens.desconto_pct", "ocs_p_acabado_itens.valor_bruto",
  "ocs_p_acabado_itens.valor_total_desconto", "ocs_p_acabado_itens.valor_unitario", "ocs_p_acabado_itens.valor_unitario_real",
  "ocs_tecido.valor_previsto_total", "ocs_tecido.valor_real_total", "ocs_tecido_itens.preco", "parcelas.valor", "parcelas_servico.valor_pago",
  "producao_oficina.preco_por_peca", "producao_terceirizados.desconto_total", "producao_terceirizados.multa_total",
  "producao_terceirizados.preco_metro_unidade", "produtos_acabados.desconto_pct", "produtos_acabados.insumos_total",
  "produtos_acabados.markup_atacado", "produtos_acabados.markup_varejo", "produtos_acabados.preco_atacado_fixo", "produtos_acabados.preco_varejo_fixo",
  "produtos_acabados.valor_unitario", "produtos_importados.cotacao_final", "produtos_importados.cotacao_ref", "produtos_importados.desconto_pct",
  "produtos_importados.markup_atacado", "produtos_importados.markup_varejo", "produtos_importados.preco_atacado_fixo", "produtos_importados.preco_varejo_fixo",
  "produtos_importados.transporte_m2", "produtos_importados.valor_unitario_m1", "variantes_aviamento.historico_precos", "variantes_aviamento.preco",
  "variantes_tecido.historico_precos", "variantes_tecido.preco", "etiquetas.preco", "variantes_etiqueta.preco", "modelo_etiquetas.custo_previsto",
  // Mural (950000): NAO sao dinheiro, mas seguem escondidas (a 991000 so ensinou a funcao as 4 colunas de posicao e tamanho do adesivo e as 5 chaves do registro das fotos, `NUMJSON_SEGURAS` e `NUMJSON_SEGURAS_ACAO`): a versao (`rev`) e, no arranjo de fotos, `ordem` e `escondidas` (escrita direta no banco; pela RPC a Auditoria usa as chaves de acao).
  "mural_adesivos.rev", "mural_aparencia.rev", "mural_referencias_arranjo.escondidas", "mural_referencias_arranjo.ordem", "mural_referencias_arranjo.rev",
];
/**
 * Tabelas que a 630000 (Task 3) liga (ou pode ligar) ao gatilho de auditoria: os itens das 3 OCs (gatilho próprio, não o fn_audit) e as de insumo. O teste de deriva confere as colunas delas
 * MESMO antes de o gatilho existir, para o dia em que ele chegar não acusar coluna que já era conhecida (quantidade pedida/recebida, rendimento, artigo_numero e plano de rolos = seguras; preço = dinheiro).
 */
export const TABELAS_AUDITORIA_PENDENTE: string[] = ["ocs_tecido_itens", "ocs_aviamento_itens", "ocs_etiqueta_itens", "etiquetas", "variantes_etiqueta"];
/** Finais de rótulo (depois de ` · `, ` — ` ou `: `; minúsculo, sem acento) cujo valor numérico é seguro: contagens, quantidades, consumos, perdas. */
export const ROTULOS_NUMERICOS_SEGUROS = [
  "consumo", "perda (%)", "qtd folhas", "metragem planejada", "tamanho da folha", "a enviar", "a separar", "enviada (m)", "baixada (m)", "falta (m)",
  "variantes", "processadas", "cads", "metros", "adiadas", "erros", "cads com falta", "produtos novos", "produtos relidos", "fotos descartadas", "fotos ausentes", "cards enviados", "cards pulados", "avisos",
  "quantidade pedida", "quantidade recebida", // itens das 3 OCs: o final do rótulo que a 640000 grava (material - cor, ponto médio, Quantidade pedida)
  "rendimento", "rolos planejados", // itens da OC de tecido (640000): rendimento e plano de rolos não são dinheiro; o Preço continua de fora
  "linhas exportadas", "filtros usados", // o registro do Excel da Auditoria (650000, auditoria_registrar_exportacao): quantas linhas saíram e os filtros usados - nenhum dos dois é dinheiro
] as const;
