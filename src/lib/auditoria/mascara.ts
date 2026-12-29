// Máscara de custo da Auditoria (D4): o ESPELHO em TypeScript de `_auditoria_campo_sensivel(tabela, campo)` (migration 650000) e de `_pode_ver_custos()`.
// O banco já mascara a RPC `auditoria_listar` (e, na revisão, a `historico_modelo`); este espelho é a 2ª barreira do Histórico do produto (site novo com banco velho).
// FALHA FECHADO: campo vazio, tabela desconhecida ou coluna nova de tabela de dinheiro = sensível. As listas abaixo são cópia fiel do texto da função SQL e o teste
// `tests/unit/auditoria-mascara.test.ts` as compara com ela (e com a fixture `audit-campos-sensiveis.ts`): mexeu numa, mexe na outra.
// RODADA 1 DA REVISÃO (I-1): TODA linha do registro (criou, editou, excluiu, salvou) agora vem MASCARADA DO BANCO (`historico_modelo` aplica `_auditoria_dados_mascarados`; o site só mostra a marca `oculto`). Este espelho
// FICA como 2ª barreira (site novo com banco velho) e falha fechado como o banco revisado: (1) NOME da chave com palavra de dinheiro; (2) NÚMERO ou JSON só passa se a chave está na LISTA
// PERMITIDA (`_auditoria_numjson_ok`, copiada abaixo); (3) dinheiro escrito em TEXTO troca só o TRECHO por "[valor oculto]" (`semValorNoTexto`, a mesma regra da `_auditoria_sem_valor`; medida em cm/mm fica) — o campo não some.
// Puro: sem React, sem Supabase.

/** As 5 páginas que o banco confere em `_pode_ver_custos()`; basta UMA (admin e super admin passam pelo `canView`). */
export const CHAVES_VER_CUSTOS = [
  "criacao_planejamento:custos", "criacao_desenvolvimento:custos", "producao_terceirizados:precos", "dashboard_custos", "dashboard_comercial",
] as const;

/** Quem pode ver valores de custo/preço. `canView` é o do `useAuth` (admin e super admin já passam por ele). */
export function podeVerValoresDeCusto(canView: (pagina: string) => boolean): boolean {
  return CHAVES_VER_CUSTOS.some((k) => canView(k));
}

/** Tabelas de DINHEIRO de lista fechada (e todo `ocs_*`): só é seguro o que está na lista de colunas seguras. */
export const TABELAS_DINHEIRO = ["parcelas", "parcelas_servico", "modelo_servico_mo", "producao_terceirizados"] as const;
export const PREFIXO_TABELA_DINHEIRO = "ocs_";

/** Colunas SEGURAS das tabelas de dinheiro (o valor pode aparecer). Coluna que não está aqui = sensível. */
export const COLUNAS_SEGURAS_DINHEIRO = [
  "id", "tenant_id", "created_at", "updated_at", "rev", "tipo_oc", "oc_tecido_id", "oc_aviamento_id", "oc_etiqueta_id", "oc_p_acabado_id",
  "oc_importado_id", "oc_id", "producao_terceirizado_id", "empresa_id", "representante_id", "numero_parcela", "dias_offset", "data_vencimento",
  "data_pagamento", "comprovante_url", "vencimento_manual", "status", "numero_pedido", "numero", "responsavel_id", "responsavel_nome", "data_pedido",
  "data_prevista_entrega", "data_prevista", "data_entrega", "data_nota_entrada", "prazo_pagamento", "quantidade_prazos", "modelo_sugerido_url",
  "observacoes_entrega", "observacoes_defeitos", "anexo_pedido_url", "anexo_nf_url", "nf_url", "etiqueta_lavagem_urls", "etiqueta_lavagem_url_1",
  "etiqueta_lavagem_url_2", "is_rolo", "rolo_codigo", "rolo_origem_item_id", "rolo_rua", "rolo_prateleira", "recebimento_responsavel_id",
  "recebimento_responsavel_nome", "responsavel_recebimento_id", "entrada", "entrada_colecao_id", "entrada_colecao", "entrada_subcolecao",
  "entrada_mes", "entrada_ano", "produto_acabado_id", "produto_importado_id", "nome_produto", "grupo_id", "categoria_id", "subcategoria1_id",
  "subcategoria2_id", "ref_fornecedor", "composicao", "grade_proporcao", "grade_detalhe", "variantes", "qtd_total", "nota_fiscal", "devolucao",
  "revisao", "ordem", "rotulo", "base", "percentual", "parcelas_entrega", "artigo_id", "artigo_numero", "variante_tecido_id", "quantidade_pedida",
  "quantidade_recebida", "cancelado", "rendimento", "estoque_zerado", "cq_observacao", "cq_ok", "cq_alertar_estilo", "cq_estilo_ok",
  "cq_pendente_troca", "cq_alerta_status", "substitui_item_id", "rolos_planejados", "aviamento_id", "variante_aviamento_id", "etiqueta_id",
  "variante_etiqueta_id", "cad_id", "categoria_terceirizado_id", "ativo", "quantidade_enviada", "quantidade_defeito", "data_enviado",
  "data_entregue", "observacao", "aviamentos_enviados", "interno", "colaborador_id", "tecidos_enviados", "numero_parcelas", "aprovado", "detalhado",
  "pt_data_saida", "pt_data_entrada", "pt_aprovacao", "peca_foto", "peca_foto_data", "peca_foto_previsao", "mo_linha_id", "modelo_id",
  "motivo_reprovacao", "observacoes", "nfs", "nf_historico", "parcelas_recebimento", "nf_entrada", "nf_saida",
] as const;

export const SUFIXOS_SEGUROS_DINHEIRO = [
  "aprovado", "reprovado", "pendente", "motivo", "servico", "quantidade", "quantidade pedida", "quantidade recebida", "cancelado", "artigo",
  "variante", "cor", "status", "rendimento", "rolos planejados", "cq aprovado", "cq alerta", "cq observacao",
] as const;

export const EXCECOES_FECHAMENTO = [
  "custo_fechado_em", "custo_fechado_por_nome", "preco_varejo_fechado_em", "preco_varejo_fechado_por_nome", "preco_atacado_fechado_em",
  "preco_atacado_fechado_por_nome", "custo_terceirizados_aprovado",
] as const;

/** Tabelas em que a chave é o NOME DA PÁGINA e o valor é "sem acesso"/"ver"/"editar": nunca é valor de custo (saída antecipada da função SQL). */
export const TABELAS_SEM_VALOR_DE_CUSTO = ["user_permissions", "papeis", "papel_permissoes"] as const;

/**
 * LISTA PERMITIDA de NÚMERO/JSON (`_auditoria_numjson_ok`, coluna de gatilho `tabela.coluna`): fora dela o valor some para quem não vê custos (a regra por NOME falhava aberta:
 * `produtos_acabados.insumos_total` é dinheiro e não tem palavra de dinheiro no nome). Cópia do texto da função SQL VIGENTE (a da 999910 do CQ do PCP = a da 998800 dos campos obrigatórios + as 2 chaves do CQ do PCP no fim da lista; a 998800 é a da 991000 do Mural, que é a da 650000 + as 9 chaves do Mural + a condição da `Versão` do card no fim do RETURN (`ROTULO_VERSAO_DO_CARD`), + as 2 chaves dos campos obrigatórios no fim da lista); o teste compara.
 */
export const NUMJSON_PERMITIDAS = [
  "artigos.largura_estimada", "artigos.rendimento", "artigos.rev", "aviamentos.largura_exata", "aviamentos.largura_exata_vazado",
  "cad.deficit_corte", "cad.proporcoes_replanejadas", "cad.rev", "categorias_produto.sla_oficina", "categorias_terceirizado.ordem",
  "colecoes.otb_rev", "colecoes.plan_rev", "controle_qualidade.datas_conserto_pos", "controle_qualidade.fotografado_variantes",
  "controle_qualidade.fotografado_variantes_pos", "controle_qualidade.pecas_faltantes", "controle_qualidade.pecas_incompletas",
  "controle_qualidade.pecas_sem_etiqueta", "controle_qualidade.rev", "controle_qualidade.shooting_variantes", "direcionamento.ecommerce",
  "direcionamento.ecommerce_total", "direcionamento.grade_real_total", "direcionamento.loja_fisica", "direcionamento.loja_fisica_total",
  "direcionamento.real", "direcionamento.variante_numero", "direcionamento_lojas.grades", "direcionamento_lojas.variante_numero",
  "estoque_peca_teste_baixas.quantidade", "estoque_tecido_baixas.quantidade", "lancamento_opcoes.numero", "lojas_direcionamento.ordem",
  "modelo_peca_teste_mini_linhas.a_enviar", "modelo_peca_teste_mini_linhas.b_a_enviar", "modelo_peca_teste_mini_linhas.b_baixado",
  "modelo_peca_teste_mini_linhas.b_consumo", "modelo_peca_teste_mini_linhas.b_faltou", "modelo_peca_teste_mini_linhas.b_fontes",
  "modelo_peca_teste_mini_linhas.b_loss_percent", "modelo_peca_teste_mini_linhas.b_necessaria", "modelo_peca_teste_mini_linhas.consumo",
  "modelo_peca_teste_mini_linhas.loss_percent", "modelo_peca_teste_tentativas.numero", "modelo_peca_teste_tentativas.rev", "modelos.altura_cm",
  "modelos.comprimento_cm", "modelos.largura_cm", "modelos.peso_kg", "modelos.proporcoes", "modelos.rev", "modelos.revisao_pendente",
  "modelos.versao", "ocs_aviamento.quantidade_prazos", "ocs_aviamento.rev", "ocs_aviamento_itens.quantidade_pedida",
  "ocs_aviamento_itens.quantidade_recebida", "ocs_etiqueta.quantidade_prazos", "ocs_etiqueta.rev", "ocs_etiqueta_itens.quantidade_pedida",
  "ocs_etiqueta_itens.quantidade_recebida",
  "ocs_importado.grade_detalhe", "ocs_importado.grade_proporcao", "ocs_importado.qtd_total", "ocs_importado.rev", "ocs_importado.variantes",
  "ocs_importado_itens.grade_detalhe", "ocs_importado_itens.grade_proporcao", "ocs_importado_itens.ordem", "ocs_importado_itens.qtd_total",
  "ocs_importado_itens.variantes", "ocs_p_acabado.grade_detalhe", "ocs_p_acabado.grade_proporcao", "ocs_p_acabado.parcelas_entrega",
  "ocs_p_acabado.qtd_total", "ocs_p_acabado.rev", "ocs_p_acabado.variantes", "ocs_p_acabado_itens.grade_detalhe",
  "ocs_p_acabado_itens.grade_proporcao", "ocs_p_acabado_itens.ordem", "ocs_p_acabado_itens.qtd_total", "ocs_p_acabado_itens.variantes",
  "ocs_tecido.entrada_mes", "ocs_tecido.quantidade_prazos", "ocs_tecido.rev", "ocs_tecido_itens.quantidade_pedida",
  "ocs_tecido_itens.quantidade_recebida", "ordens_saida_aviamento.numero", "ordens_saida_aviamento_itens.baixa",
  "ordens_saida_aviamento_itens.reserva", "ordens_saida_tecido.numero", "parcelas.dias_offset", "parcelas.numero_parcela",
  "parcelas_servico.numero_parcela", "producao_oficina.quantidade_defeito", "producao_oficina.quantidade_enviada",
  "producao_oficina.quantidade_recebida", "producao_terceirizados.aviamentos_enviados", "producao_terceirizados.grade_detalhe",
  "producao_terceirizados.numero_parcelas", "producao_terceirizados.quantidade_defeito", "producao_terceirizados.quantidade_enviada",
  "producao_terceirizados.quantidade_recebida", "producao_terceirizados.rev", "producao_terceirizados.tecidos_enviados",
  "produtos_acabados.grade_proporcao", "produtos_acabados.qtd_total", "produtos_acabados.rev", "produtos_importados.grade_proporcao",
  "produtos_importados.peso_kg", "produtos_importados.qtd_total", "produtos_importados.rev", "subcategorias1_produto.sla_oficina",
  "tenant_config.campos_editaveis", "tenant_config.confeccao_prioridade", "tenant_config.direcionamento_leitura",
  "tenant_config.direcionamento_regras", "tenant_config.estoque_critico_aviamento", "tenant_config.estoque_critico_threshold",
  "tenant_config.etapas_acabamento", "tenant_config.etapas_pl_kanban", "tenant_config.etapas_pl_requisitos", "tenant_config.explosao_requisitos",
  "tenant_config.insumos_padrao", "tenant_config.kanban_requisitos", "tenant_config.kanban_requisitos_excecoes", "tenant_config.kanban_transicoes",
  "tenant_config.leadtime", "tenant_config.loss_padrao", "tenant_config.modules", "tenant_config.pcp_etapas", "tenant_config.ref_config",
  "tenant_config.revenda_campos", "tenant_config.revenda_kanban_colunas", "tenant_config.revenda_kanban_requisitos",
  "tenant_config.revenda_kanban_transicoes", "tenant_config.sku_config", "tenant_config.status_kanban", "tenant_config.tab_labels",
  "tenant_config.tamanhos_grade", "tenant_config.tamanhos_sku", "variantes_tecido.enderecos",
  "armarios.colunas", "armarios.ordem", "artigos.etiqueta_lavagem_urls", "colecao_mixes.ordem", "colecao_subcolecoes.datas_semanas",
  "colecao_subcolecoes.ordem", "colecao_subcolecoes.semanas", "enderecamento_tecido.quantidade", "mix_padroes.rev", "modelo_etiquetas.consumo",
  "modelo_etiquetas.loss_percent", "modelo_etiquetas.numero", "modelo_observacoes.ordem", "modelos.fotos_modelo", "modelos.fotos_referencia",
  "modelos.tecidos_planejados", "ocs_aviamento.nfs", "ocs_aviamento.parcelas_recebimento", "ocs_etiqueta.nfs",
  "ocs_etiqueta.parcelas_recebimento", "ocs_tecido.etiqueta_lavagem_urls", "ocs_tecido.nf_historico", "ocs_tecido.nfs",
  "ocs_tecido.parcelas_recebimento", "ocs_tecido_itens.artigo_numero", "ocs_tecido_itens.rendimento", "ocs_tecido_itens.rolos_planejados",
  "producao_terceirizados.nf_entrada", "producao_terceirizados.nf_saida",
  // Mural (991000): a posição e o tamanho do adesivo e o registro das fotos de referência (contagem e listas de caminhos) NÃO são custo (decisão do dono, 22/dez)
  "mural_adesivos.x", "mural_adesivos.y", "mural_adesivos.largura", "mural_adesivos.altura",
  "mural_referencias_arranjo.fotos_na_ordem", "mural_referencias_arranjo.escondeu", "mural_referencias_arranjo.voltou_a_mostrar",
  "mural_referencias_arranjo.adicionou", "mural_referencias_arranjo.removeu",
  // Campos obrigatórios (998800, Task 8B): o mapa campo → coluna e a lista dos campos que a loja pode exigir NÃO são custo (decisão do coordenador). `tenant_config.obrig_exige_envio` (booleano) fica de fora: este crivo só julga número, JSON e lista.
  "tenant_config.obrig_colunas", "tenant_config_obrig_permitidos.campos",
  // CQ do PCP (999910, Deploy F): as medidas em centímetros (lista de linhas `[{chave, rotulo, manual, medidas: [{tam, cm}]}]`) e o contador de revisão NÃO são custo: aparecem a todos que veem a Auditoria e o Histórico do produto (mesma ordem da 999910).
  "producao_cq_pcp.linhas", "producao_cq_pcp.rev",
] as const;

/** Finais de rótulo (depois de ` · `, ` — ` ou `: `; minúsculo, sem acento) cujo valor numérico é seguro: contagens, consumos, quantidades. Cópia da função SQL. */
export const ROTULOS_NUMERICOS_SEGUROS = [
  "consumo", "perda (%)", "qtd folhas", "metragem planejada", "tamanho da folha", "a enviar", "a separar", "enviada (m)", "baixada (m)", "falta (m)",
  "variantes", "processadas", "cads", "metros", "adiadas", "erros", "cads com falta", "produtos novos", "produtos relidos", "fotos descartadas",
  "fotos ausentes", "cards enviados", "cards pulados", "avisos",
  "quantidade pedida", "quantidade recebida", "rendimento", "rolos planejados",
  "linhas exportadas", "filtros usados",
] as const;

/** Rótulo `v1 PP` / `Grade v1 PP` (versão da grade): número seguro. Mesma expressão da função SQL, sobre o rótulo já sem acento e em minúsculo. */
export const RE_ROTULO_VERSAO_GRADE = /^(grade )?v[0-9]+ [^ ]+$/;
/** SKU (`... #1a2b3c4d`) só é seguro na tabela `modelo_skus`. */
export const RE_SKU_COM_HASH = /#[0-9a-f]{8}$/;
/**
 * Rótulo de AÇÃO cujo número é seguro só numa TABELA (991000, revisão final A-M1): o registro "Repetição criada pela vaga do Mural" grava o número da versão do card na chave `Versão` da tabela `modelos`.
 * Par EXATO tabela + chave (com acento e maiúscula, como o servidor grava), não um final de rótulo para qualquer tabela. Versão não é dinheiro.
 */
export const ROTULO_VERSAO_DO_CARD = { tabela: "modelos", chave: "Versão" } as const;
/**
 * A ficha do Histórico do produto só tem a ENTIDADE da linha, não a tabela: o registro da Repetição criada pela vaga chega como entidade `Mural` (`_audit_acao`), que `TABELA_POR_ENTIDADE` mapeia para a tabela dos
 * pedidos de troca. Para a chave `Versão` (e só ela) a tabela de verdade é `modelos` (a mesma que o banco usa na máscara): sem isto a 2ª barreira do site esconderia o número que o banco já liberou.
 */
export const ENTIDADE_DA_VERSAO_DO_CARD = "Mural";

const NUMJSON = new Set<string>(NUMJSON_PERMITIDAS);
const ROTULOS_NUM = new Set<string>(ROTULOS_NUMERICOS_SEGUROS);
const SEGURAS = new Set<string>(COLUNAS_SEGURAS_DINHEIRO);
const SUFIXOS = new Set<string>(SUFIXOS_SEGUROS_DINHEIRO);
const EXCECOES = new Set<string>(EXCECOES_FECHAMENTO);
/** Palavras de dinheiro (sem acento) nas tabelas que não são de lista fechada. Igual à regex da função SQL. */
const RE_DINHEIRO = /(preco|custo|valor|markup|desconto|multa|frete|moeda|cotacao|cambio|taxa|transporte|orcamento|margem|landed|tarifa|imposto|comissao|poder_venda|poder de venda|mao_de_obra|mao de obra|mao_obra|salario|lucro|faturamento)/;

// Mesmo `translate` do SQL: só as letras acentuadas do português.
const COM_ACENTO = "ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç";
const SEM_ACENTO = "AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc";
function semAcento(s: string): string {
  let out = "";
  for (const ch of s) {
    const i = COM_ACENTO.indexOf(ch);
    out += i >= 0 ? SEM_ACENTO[i] : ch;
  }
  return out;
}

/** `btrim` do Postgres: tira só o espaço comum (não tira tab nem quebra de linha). */
const aparar = (s: string) => s.replace(/^ +| +$/g, "");

/** Nome que o banco dá à "tabela" das chaves de DENTRO de uma coluna JSON de tabela de dinheiro (não é tabela de dinheiro: vale só a palavra de dinheiro no nome). */
const TABELA_DE_DENTRO_DO_JSON = "_json";

/**
 * Campos obrigatórios (999600, Task 16): as 4 chaves do catálogo que têm palavra de dinheiro no nome. Marcar ou desmarcar um campo na lista é CONFIGURAÇÃO, não valor de custo (decisão do dono, E-a4): dentro do mapa
 * campo → coluna `tenant_config.obrig_colunas` (e SÓ ali, e só abaixo do 1º nível) elas deixam de ser escondidas. Cópia da lista `ARRAY[...]` de `_auditoria_dados_mascarados` na 999600 (anti-drift: `auditoria-mascara.test.ts`).
 */
export const OBRIG_CHAVES_DINHEIRO_ISENTAS = ["preco_venda_preenchido", "preco_atacado_preenchido", "preco_anterior_preenchido", "preco_custo_calculado"] as const;
/** A tabela (par EXATO com a coluna abaixo) e a coluna cujo conteúdo desce com a pseudo-tabela `_obrig_json`. */
export const OBRIG_MAPA_NA_CONFIG = { tabela: "tenant_config", coluna: "obrig_colunas" } as const;
/** Nome que o banco dá à "tabela" das chaves de DENTRO do mapa `obrig_colunas`: só `_auditoria_dados_mascarados` a produz; vale a palavra de dinheiro no nome, menos as 4 chaves acima. */
const TABELA_OBRIG_JSON = "_obrig_json";

function ehTabelaDeDinheiro(tabela: string): boolean {
  return (TABELAS_DINHEIRO as readonly string[]).includes(tabela) || tabela.startsWith(PREFIXO_TABELA_DINHEIRO);
}

/**
 * Espelho de `_auditoria_campo_sensivel`: `true` = o VALOR desse campo some para quem não vê custos (o nome do campo e o verbo ficam).
 * `campo` é o nome de uma coluna OU o rótulo em texto das linhas de seção ("Tecido 1 · perda (%)", "Costura: aprovado", "Etiqueta — a enviar").
 */
export function campoSensivel(tabela: string | null | undefined, campo: string | null | undefined): boolean {
  if (tabela === null || tabela === undefined || campo === null || campo === undefined || aparar(campo) === "") return true;
  if ((TABELAS_SEM_VALOR_DE_CUSTO as readonly string[]).includes(tabela)) return false;
  const c = semAcento(aparar(campo)).toLowerCase();
  const n = c.replace(/\u00b7/g, "|").replace(/\u2014/g, "|");
  let sufixo = n;
  if (n.includes("|")) sufixo = aparar(/\|([^|]*)$/.exec(n)?.[1] ?? "");
  else if (n.includes(": ")) sufixo = aparar(/:\s([^:]*)$/.exec(n)?.[1] ?? "");
  if (ehTabelaDeDinheiro(tabela)) return !(SEGURAS.has(c) || SUFIXOS.has(sufixo));
  if (EXCECOES.has(c)) return false;
  return RE_DINHEIRO.test(n);
}

/**
 * Nome da tela (`audit_log.entidade`) → tabela. É o que liga a ficha do Histórico do produto (que só traz a entidade) à regra acima. Duas fontes: os registros de seção do
 * card (`_audit_evento_secao`) e o `CASE` do gravador `fn_audit` (migration 620000). O teste confere as duas contra o texto das migrations.
 */
export const TABELA_POR_ENTIDADE: Record<string, string> = {
  // registros de seção do card (`_audit_evento_secao`)
  "Tecidos": "modelo_tecidos", "Aviamentos": "modelo_aviamentos", "Insumos": "modelo_etiquetas", "Grade": "modelo_grades", "Grade (revenda)": "modelo_grades",
  "Grade programada": "modelo_grades", "Mão de obra": "modelo_servico_mo", "Explosão": "cad",
  // gatilho de campo (`fn_audit`)
  "OC de Tecido": "ocs_tecido", "OC de Aviamento": "ocs_aviamento", "Ordem de Saída (Tecido)": "ordens_saida_tecido",
  "Ordem de Saída (Aviamento)": "ordens_saida_aviamento", "Item de Ordem de Saída (Aviamento)": "ordens_saida_aviamento_itens", "Modelo": "modelos",
  "CAD": "cad", "Controle de Qualidade": "controle_qualidade", "Baixa de Estoque": "estoque_tecido_baixas", "Parcela (a pagar)": "parcelas",
  "Parcela de Serviço": "parcelas_servico", "Lançamento": "lancamentos", "Produção de Serviços": "producao_terceirizados", "Oficina": "producao_oficina",
  "Acabamento": "producao_acabamento", "Direcionamento": "direcionamento", "Tecido": "artigos", "Aviamento": "aviamentos", "Colaborador": "colaboradores",
  "Empresa": "empresas", "Representante": "representantes", "Configuração da Loja": "tenant_config", "Usuário": "users",
  "Permissões de Usuário": "user_permissions", "Papel de Usuário": "user_roles", "Loja": "tenants", "Identidade do Sistema": "system_settings",
  "Coleção": "colecoes", "OC de Insumo": "ocs_etiqueta", "OC de Produto Acabado": "ocs_p_acabado", "OC de Importado": "ocs_importado",
  "Item da OC de Tecido": "ocs_tecido_itens", "Item da OC de Aviamento": "ocs_aviamento_itens", "Item da OC de Insumo": "ocs_etiqueta_itens",
  "Item da OC de Produto Acabado": "ocs_p_acabado_itens", "Item da OC de Importado": "ocs_importado_itens", "Produto Acabado": "produtos_acabados",
  "Produto Importado": "produtos_importados", "Papel": "papeis", "Permissões do Papel": "papel_permissoes", "Cor do Tecido": "variantes_tecido",
  "Cor do Aviamento": "variantes_aviamento", "Cor do Insumo": "variantes_etiqueta", "Mão de Obra (Serviço)": "modelo_servico_mo", "Cor": "cores",
  "Apelido de Cor": "cores_apelido", "Categoria de Tecido": "categorias_tecido", "Categoria de Aviamento": "categorias_aviamento",
  "Categoria de Produto": "categorias_produto", "Categoria de Fornecedor": "categorias_fornecedor", "Categoria de Serviço": "categorias_terceirizado",
  "Subcategoria de Tecido": "subcategorias_tecido", "Subcategoria de Aviamento": "subcategorias_aviamento",
  "Subcategoria 1 de Produto": "subcategorias1_produto", "Subcategoria 2 de Produto": "subcategorias2_produto", "Tipo de Colaborador": "tipos_colaborador",
  "Tipo de Insumo": "tipos_insumo", "Grupo de Produto": "grupos_produto", "Linha": "linhas", "Material de Aviamento": "materiais_aviamento",
  // ações com verbo (`_audit_acao`, 630000/640000/650000): o registro dos itens da OC é gravado no id da OC (que o histórico do produto alcança pelas OCs de tecido vinculadas)
  "Itens da OC de Tecido": "ocs_tecido", "Itens da OC de Aviamento": "ocs_aviamento", "Itens da OC de Insumo": "ocs_etiqueta", "Faltas do corte": "cad",
  "Integração": "integracao_acessos", "Plan. Tecido": "plan_tecido", "Auditoria": "audit_log",
  "Categorias da Empresa": "empresas", "Categorias do Tecido": "artigos", "Itens do Armário": "armarios",
  "Linhas do Padrão do Mix": "mix_padroes", "Markup": "markup_arquitetura", "Poder de Venda": "colecoes", "Semanas do OTB": "colecoes",
  // Mural em Estilo & Engenharia (Parte 3): o pedido de troca de lançamento (`mural_pedir_troca`/`mural_decidir_troca`, via `_audit_acao`)
  "Mural": "mural_pedidos_troca",
  // CQ do PCP (Deploy F, 999900/999920): o Salvar, o Confirmar, o Reabrir e a Expedição desfeita (`_audit_acao`, entidade "CQ do PCP", tabela `producao_cq_pcp`)
  "CQ do PCP": "producao_cq_pcp",
  // Comentários de "Ajustes na Prova" (pós-F, 999940): o `fn_audit` grava o NOME CRU da tabela como entidade (não está no `CASE` dele); sem esta linha a ficha trataria a tabela como de dinheiro e esconderia o texto do comentário
  "modelo_prova_comentarios": "modelo_prova_comentarios",
};

/** A tabela da entidade; desconhecida = `null` (quem chama trata como tabela de dinheiro, falha fechado). */
export function tabelaDaEntidade(entidade: string | null | undefined): string | null {
  if (typeof entidade !== "string" || !Object.prototype.hasOwnProperty.call(TABELA_POR_ENTIDADE, entidade)) return null;
  return TABELA_POR_ENTIDADE[entidade];
}

/** O valor deste campo na ficha do registro (qualquer ação) deve ser escondido? Entidade que o site não conhece = tabela de dinheiro (esconde o que não está na lista segura). */
export function valorSensivelNaFicha(entidade: string | null | undefined, campo: string | null | undefined): boolean {
  return campoSensivel(tabelaDaEntidade(entidade) ?? TABELAS_DINHEIRO[0], campo);
}

// ───────────────────────── crivos 2 e 3 (rodada 1 da revisão, I-1) ─────────────────────────

type Obj = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const PROFUNDIDADE_MAXIMA = 8;

/**
 * Espelho de `_auditoria_numjson_ok(tabela, chave)`: o NÚMERO ou JSON desta chave pode aparecer para quem não vê custos? Chave de COLUNA (`[a-z_][a-z0-9_]*`) só se `tabela.coluna` está na lista;
 * chave de RÓTULO (linha de seção/ação) pelo FINAL do rótulo, pela versão da grade, pelo SKU (só em `modelo_skus`) ou pela `Versão` do card (só em `modelos`, 991000). Vazia = não.
 */
export function numeroOuJsonPermitido(tabela: string | null | undefined, chave: string | null | undefined): boolean {
  if (tabela === null || tabela === undefined || chave === null || chave === undefined || aparar(chave) === "") return false;
  const k = aparar(chave);
  if (/^[a-z_][a-z0-9_]*$/.test(k)) return NUMJSON.has(`${tabela}.${k}`);
  const n = semAcento(k).toLowerCase().replace(/\u00b7/g, "|").replace(/\u2014/g, "|");
  let sufixo = n;
  if (n.includes("|")) sufixo = aparar(/\|([^|]*)$/.exec(n)?.[1] ?? "");
  else if (n.includes(": ")) sufixo = aparar(/:\s([^:]*)$/.exec(n)?.[1] ?? "");
  return ROTULOS_NUM.has(sufixo) || RE_ROTULO_VERSAO_GRADE.test(n) || (tabela === "modelo_skus" && RE_SKU_COM_HASH.test(k))
    || (tabela === ROTULO_VERSAO_DO_CARD.tabela && k === ROTULO_VERSAO_DO_CARD.chave);
}

/** Há algum NÚMERO em qualquer ponto do valor (`$.** ? (@.type() == "number")`)? */
function temNumero(v: unknown, nivel = 0): boolean {
  if (typeof v === "number") return true;
  if (nivel >= PROFUNDIDADE_MAXIMA) return true; // fundo demais para conferir: trata como se tivesse (falha fechado)
  if (Array.isArray(v)) return v.some((x) => temNumero(x, nivel + 1));
  if (ehObjeto(v)) return Object.values(v).some((x) => temNumero(x, nivel + 1));
  return false;
}

/** O valor é JSON (lista, ou objeto com filho objeto/lista)? Mesma condição da função SQL. */
function ehJson(v: unknown): boolean {
  if (Array.isArray(v)) return true;
  return ehObjeto(v) && Object.values(v).some((x) => Array.isArray(x) || ehObjeto(x));
}

/**
 * Chave aninhada com palavra de dinheiro (o banco confere a chave em TODOS os níveis; o par `de`/`para` não é chave de negócio). A LISTA FECHADA das tabelas de dinheiro vale só para a
 * chave do registro (o campo); as chaves de DENTRO de uma coluna JSON (id de variante, tamanho, cortada, recebida…) não são colunas: o banco usa a tabela `_json` para elas
 * (`_auditoria_dados_mascarados`, `v_t`) e só a palavra de dinheiro no nome esconde. Quem chama passa `"_json"` no lugar da tabela de dinheiro (ver `valorEscondidoNaFicha`).
 */
function chaveAninhadaSensivel(tabela: string, v: unknown, nivel = 0): boolean {
  if (nivel >= PROFUNDIDADE_MAXIMA) return true;
  if (Array.isArray(v)) return v.some((x) => chaveAninhadaSensivel(tabela, x, nivel + 1));
  if (!ehObjeto(v)) return false;
  return Object.entries(v).some(([k, x]) => (k !== "de" && k !== "para" && campoSensivel(tabela, k) && !chaveIsentaDoMapaObrig(tabela, k)) || chaveAninhadaSensivel(tabela, x, nivel + 1));
}

/** As 4 chaves de dinheiro do catálogo DENTRO do mapa da config (só com a pseudo-tabela `_obrig_json`): espelho do `AND NOT (_tabela = '_obrig_json' AND _nivel > 0 AND v_k = ANY (...))` do banco (aqui o nível 0 é o `{de, para}`, sem chave de negócio). */
const chaveIsentaDoMapaObrig = (tabela: string, k: string): boolean => tabela === TABELA_OBRIG_JSON && (OBRIG_CHAVES_DINHEIRO_ISENTAS as readonly string[]).includes(k);

// Dinheiro escrito em TEXTO LIVRE. Mesma regra da `_auditoria_sem_valor` do banco (650000): troca SÓ O TRECHO por "[valor oculto]" (o resto do texto fica), nunca o campo inteiro.
// Três trocas, nesta ordem (como o banco): (1) símbolo de moeda + número; (2) palavra de dinheiro (até 2 palavras no meio) + número, com o número inteiro (milhar, decimal e
// "/unidade" junto), poupando só o que tem FORMA DE DATA (decidida ANTES do número) e a MEDIDA (número + cm/mm, em qualquer palavra da lista: "margem 1,5cm" fica); (3) número +
// palavra de moeda. Idempotente: texto que o banco já mascarou ("custo [valor oculto], tamanho 38") volta igual. Diferenças de motor: `\m`/`\M` do banco = `\b` aqui (em ARE do
// Postgres o `\b` é "backspace"; no JS é fronteira de palavra) e `[:punct:]` = os 32 sinais ASCII.
export const TEXTO_TRECHO_OCULTO = "[valor oculto]";
const PONTUACAO_ASCII = "!-\\/:-@\\[-`{-~";
const PALAVRA_NO_MEIO = `[^\\s\\d${PONTUACAO_ASCII}]{1,20}`;
const FORMA_DE_DATA = "(0?[1-9]|[12][0-9]|3[01])\\/(0?[1-9]|1[0-2])(\\/([0-9]{4}|[0-9]{2}))?(?![0-9/]|[.,][0-9])";
const FORMA_DE_MEDIDA = "-?\\d+([.,]\\d+)?\\s*(cm|mm)\\b";
const FORMA_DE_CONTAGEM = "-?\\d+([.,]\\d+)?\\s*(pe[c\\u00e7]as|pcs|p\\u00e7s|rolos|caixas)\\b";
const RE_TROCA_SIMBOLO_NUMERO = new RegExp("(R\\$|US\\$|U\\$|\\u20ac|\\$)\\s*-?\\d[0-9.,]*", "gi");
const RE_TROCA_PALAVRA_NUMERO = new RegExp(
  `\\b(pre[c\\u00e7\\u00c7]o|custo|valor|markup|desconto|multa|frete|margem|moeda)s?\\b(\\s+(de|do|da|para|em|${PALAVRA_NO_MEIO})){0,2}\\s*([:=\\u2013\\u2014-]\\s*){0,2}[(\\[]?\\s*(?!${FORMA_DE_DATA})(?!${FORMA_DE_MEDIDA})-?\\d[0-9.,]*(\\/[^\\s;)]*)?((\\s+(para|a|por|e)\\s+|\\s*(\\/|->|=>|\\u2192)\\s*)(?!${FORMA_DE_DATA})(?!${FORMA_DE_MEDIDA})(?!${FORMA_DE_CONTAGEM})-?\\d[0-9.,]*(\\/[^\\s;)]*)?){0,3}`,
  "gi",
);
const RE_TROCA_NUMERO_MOEDA = new RegExp("-?\\d[0-9.,]*\\s*(reais|real|dolares|dolar|usd|brl|eur|euros)\\b", "gi");

/** O TEXTO sem o dinheiro escrito nele: cada trecho com valor vira "[valor oculto]" (o resto fica). Mesma regra da `_auditoria_sem_valor`; texto sem dinheiro volta idêntico. */
export function semValorNoTexto(t: string): string {
  return t.replace(RE_TROCA_SIMBOLO_NUMERO, TEXTO_TRECHO_OCULTO).replace(RE_TROCA_PALAVRA_NUMERO, TEXTO_TRECHO_OCULTO).replace(RE_TROCA_NUMERO_MOEDA, TEXTO_TRECHO_OCULTO);
}

/** O texto traz dinheiro (a troca acima mudaria alguma coisa)? */
export function textoComDinheiro(t: string): boolean {
  return semValorNoTexto(t) !== t;
}

/**
 * O valor da ficha (`de`/`para`/valor solto, texto ou JSON) com o dinheiro escrito em TEXTO trocado por "[valor oculto]" em qualquer nível (o banco faz o mesmo em todo texto).
 * Número, booleano e nulo passam como vieram (quem decide sobre número é o 2º crivo); fundo demais para conferir = o texto todo vira "[valor oculto]" (falha fechado).
 */
export function textoDaFichaSemValor(v: unknown, nivel = 0): unknown {
  if (typeof v === "string") return semValorNoTexto(v);
  if (v === null || typeof v !== "object") return v;
  if (nivel >= PROFUNDIDADE_MAXIMA) return TEXTO_TRECHO_OCULTO;
  if (Array.isArray(v)) return v.map((x) => textoDaFichaSemValor(x, nivel + 1));
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, textoDaFichaSemValor(x, nivel + 1)]));
}

/**
 * O valor deste campo na linha do Histórico do produto (qualquer ação do registro) deve ser escondido de quem não vê custos? `d` é o que a ficha guarda do campo (normalmente `{de, para}`). Os 3 crivos do banco, em falha fechado:
 * (1) nome da chave (e chaves de dentro) com palavra de dinheiro; (2) número ou JSON fora da lista permitida. O 3º crivo (dinheiro dentro de TEXTO) NÃO esconde o campo: troca só o
 * trecho por "[valor oculto]" (`textoDaFichaSemValor`, que a tela aplica ao que sobra). Entidade desconhecida = tabela de dinheiro. Booleano e texto passam (como no banco). Quem VÊ custos não chama isto.
 */
export function valorEscondidoNaFicha(entidade: string | null | undefined, campo: string | null | undefined, d: unknown): boolean {
  const tabela = tabelaDaEntidade(entidade) ?? TABELAS_DINHEIRO[0];
  if (campoSensivel(tabela, campo)) return true;
  const tabelaDeDentro = tabela === OBRIG_MAPA_NA_CONFIG.tabela && campo === OBRIG_MAPA_NA_CONFIG.coluna ? TABELA_OBRIG_JSON : ehTabelaDeDinheiro(tabela) ? TABELA_DE_DENTRO_DO_JSON : tabela;
  if (chaveAninhadaSensivel(tabelaDeDentro, d)) return true;
  // a `Versão` da Repetição do Mural: entidade `Mural` no site, tabela `modelos` no banco (ver `ENTIDADE_DA_VERSAO_DO_CARD`); nenhuma outra chave da entidade `Mural` muda de tabela
  const tabelaDoNumero = entidade === ENTIDADE_DA_VERSAO_DO_CARD && campo === ROTULO_VERSAO_DO_CARD.chave ? ROTULO_VERSAO_DO_CARD.tabela : tabela;
  if ((temNumero(d) || ehJson(d)) && !numeroOuJsonPermitido(tabelaDoNumero, campo)) return true;
  return false;
}
