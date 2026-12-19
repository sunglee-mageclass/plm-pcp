// Máscara de custo da Auditoria (D4): o ESPELHO em TypeScript de `_auditoria_campo_sensivel(tabela, campo)` (migration 650000) e de `_pode_ver_custos()`.
// O banco já mascara a RPC `auditoria_listar` (e, na revisão, a `historico_modelo`); este espelho é a 2ª barreira do Histórico do produto (site novo com banco velho).
// FALHA FECHADO: campo vazio, tabela desconhecida ou coluna nova de tabela de dinheiro = sensível. As listas abaixo são cópia fiel do texto da função SQL e o teste
// `tests/unit/auditoria-mascara.test.ts` as compara com ela (e com a fixture `audit-campos-sensiveis.ts`): mexeu numa, mexe na outra.
// RODADA 1 DA REVISÃO (I-1): TODA linha do registro (criou, editou, excluiu, salvou) agora vem MASCARADA DO BANCO (`historico_modelo` aplica `_auditoria_dados_mascarados`; o site só mostra a marca `oculto`). Este espelho
// FICA como 2ª barreira (site novo com banco velho) e falha fechado como o banco revisado: (1) NOME da chave com palavra de dinheiro; (2) NÚMERO ou JSON só passa se a chave está na LISTA
// PERMITIDA (`_auditoria_numjson_ok`, copiada abaixo); (3) texto com palavra de dinheiro seguida de número esconde o CAMPO INTEIRO (o banco só raspa o trecho; aqui não se reescreve a raspagem).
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
  "motivo_reprovacao", "observacoes",
] as const;

export const SUFIXOS_SEGUROS_DINHEIRO = [
  "aprovado", "reprovado", "pendente", "motivo", "servico", "quantidade", "quantidade pedida", "quantidade recebida", "cancelado", "artigo",
  "variante", "cor", "status",
] as const;

export const EXCECOES_FECHAMENTO = [
  "custo_fechado_em", "custo_fechado_por_nome", "preco_varejo_fechado_em", "preco_varejo_fechado_por_nome", "preco_atacado_fechado_em",
  "preco_atacado_fechado_por_nome", "custo_terceirizados_aprovado",
] as const;

/** Tabelas em que a chave é o NOME DA PÁGINA e o valor é "sem acesso"/"ver"/"editar": nunca é valor de custo (saída antecipada da função SQL). */
export const TABELAS_SEM_VALOR_DE_CUSTO = ["user_permissions", "papeis", "papel_permissoes"] as const;

/**
 * LISTA PERMITIDA de NÚMERO/JSON (`_auditoria_numjson_ok`, coluna de gatilho `tabela.coluna`): fora dela o valor some para quem não vê custos (a regra por NOME falhava aberta:
 * `produtos_acabados.insumos_total` é dinheiro e não tem palavra de dinheiro no nome). Cópia do texto da função SQL; o teste compara.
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
  "modelos.versao", "ocs_aviamento.quantidade_prazos", "ocs_aviamento.rev", "ocs_etiqueta.quantidade_prazos", "ocs_etiqueta.rev",
  "ocs_importado.grade_detalhe", "ocs_importado.grade_proporcao", "ocs_importado.qtd_total", "ocs_importado.rev", "ocs_importado.variantes",
  "ocs_importado_itens.grade_detalhe", "ocs_importado_itens.grade_proporcao", "ocs_importado_itens.ordem", "ocs_importado_itens.qtd_total",
  "ocs_importado_itens.variantes", "ocs_p_acabado.grade_detalhe", "ocs_p_acabado.grade_proporcao", "ocs_p_acabado.parcelas_entrega",
  "ocs_p_acabado.qtd_total", "ocs_p_acabado.rev", "ocs_p_acabado.variantes", "ocs_p_acabado_itens.grade_detalhe",
  "ocs_p_acabado_itens.grade_proporcao", "ocs_p_acabado_itens.ordem", "ocs_p_acabado_itens.qtd_total", "ocs_p_acabado_itens.variantes",
  "ocs_tecido.entrada_mes", "ocs_tecido.quantidade_prazos", "ocs_tecido.rev", "ordens_saida_aviamento.numero", "ordens_saida_aviamento_itens.baixa",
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
] as const;

/** Finais de rótulo (depois de ` · `, ` — ` ou `: `; minúsculo, sem acento) cujo valor numérico é seguro: contagens, consumos, quantidades. Cópia da função SQL. */
export const ROTULOS_NUMERICOS_SEGUROS = [
  "consumo", "perda (%)", "qtd folhas", "metragem planejada", "tamanho da folha", "a enviar", "a separar", "enviada (m)", "baixada (m)", "falta (m)",
  "variantes", "processadas", "cads", "metros", "adiadas", "erros", "cads com falta", "produtos novos", "produtos relidos", "fotos descartadas",
  "fotos ausentes", "cards enviados", "cards pulados", "avisos",
] as const;

/** Rótulo `v1 PP` / `Grade v1 PP` (versão da grade): número seguro. Mesma expressão da função SQL, sobre o rótulo já sem acento e em minúsculo. */
export const RE_ROTULO_VERSAO_GRADE = /^(grade )?v[0-9]+ [^ ]+$/;
/** SKU (`... #1a2b3c4d`) só é seguro na tabela `modelo_skus`. */
export const RE_SKU_COM_HASH = /#[0-9a-f]{8}$/;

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
  // ações com verbo (`_audit_acao`, 640000): o registro dos itens da OC é gravado no id da OC (que o histórico do produto alcança pelas OCs de tecido vinculadas)
  "Itens da OC de Tecido": "ocs_tecido", "Itens da OC de Aviamento": "ocs_aviamento", "Itens da OC de Insumo": "ocs_etiqueta", "Faltas do corte": "cad",
  "Integração": "integracao_acessos", "Plan. Tecido": "plan_tecido",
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
 * chave de RÓTULO (linha de seção/ação) pelo FINAL do rótulo, pela versão da grade, ou pelo SKU (só em `modelo_skus`). Vazia = não.
 */
export function numeroOuJsonPermitido(tabela: string | null | undefined, chave: string | null | undefined): boolean {
  if (tabela === null || tabela === undefined || chave === null || chave === undefined || aparar(chave) === "") return false;
  const k = aparar(chave);
  if (/^[a-z_][a-z0-9_]*$/.test(k)) return NUMJSON.has(`${tabela}.${k}`);
  const n = semAcento(k).toLowerCase().replace(/\u00b7/g, "|").replace(/\u2014/g, "|");
  let sufixo = n;
  if (n.includes("|")) sufixo = aparar(/\|([^|]*)$/.exec(n)?.[1] ?? "");
  else if (n.includes(": ")) sufixo = aparar(/:\s([^:]*)$/.exec(n)?.[1] ?? "");
  return ROTULOS_NUM.has(sufixo) || RE_ROTULO_VERSAO_GRADE.test(n) || (tabela === "modelo_skus" && RE_SKU_COM_HASH.test(k));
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

/** Chave aninhada com palavra de dinheiro (o banco confere a chave em TODOS os níveis; o par `de`/`para` não é chave de negócio). */
function chaveAninhadaSensivel(tabela: string, v: unknown, nivel = 0): boolean {
  if (nivel >= PROFUNDIDADE_MAXIMA) return true;
  if (Array.isArray(v)) return v.some((x) => chaveAninhadaSensivel(tabela, x, nivel + 1));
  if (!ehObjeto(v)) return false;
  return Object.entries(v).some(([k, x]) => (k !== "de" && k !== "para" && campoSensivel(tabela, k)) || chaveAninhadaSensivel(tabela, x, nivel + 1));
}

// Dinheiro escrito em texto. NÃO é a raspagem do banco (`_auditoria_sem_valor` troca só o trecho): aqui só se DETECTA, e quem detecta esconde o campo inteiro (falha fechado).
const RE_MOEDA_NUMERO = /(r\$|us\$|u\$|\u20ac|\$)\s*-?\d/i;
const RE_PALAVRA_DE_DINHEIRO_NUMERO = /\b(preco|custo|valor|markup|desconto|multa|frete|margem|moeda)s?\b[^0-9]{0,60}\d/i;
const RE_NUMERO_MOEDA = /\d\s*(reais|real|dolares|dolar|usd|brl|eur|euros)\b/i;

/** O texto traz dinheiro (símbolo de moeda + número, palavra de dinheiro seguida de número, número + palavra de moeda)? */
export function textoComDinheiro(t: string): boolean {
  const n = semAcento(t);
  return RE_MOEDA_NUMERO.test(n) || RE_PALAVRA_DE_DINHEIRO_NUMERO.test(n) || RE_NUMERO_MOEDA.test(n);
}

function algumTextoComDinheiro(v: unknown, nivel = 0): boolean {
  if (typeof v === "string") return textoComDinheiro(v);
  if (nivel >= PROFUNDIDADE_MAXIMA) return true;
  if (Array.isArray(v)) return v.some((x) => algumTextoComDinheiro(x, nivel + 1));
  if (ehObjeto(v)) return Object.values(v).some((x) => algumTextoComDinheiro(x, nivel + 1));
  return false;
}

/**
 * O valor deste campo na linha do Histórico do produto (qualquer ação do registro) deve ser escondido de quem não vê custos? `d` é o que a ficha guarda do campo (normalmente `{de, para}`). Os 3 crivos do banco, em falha fechado:
 * (1) nome da chave (e chaves de dentro) com palavra de dinheiro; (2) número ou JSON fora da lista permitida; (3) texto com dinheiro (esconde o campo inteiro).
 * Entidade desconhecida = tabela de dinheiro. Booleano e texto sem dinheiro passam (como no banco). Quem VÊ custos não chama isto.
 */
export function valorEscondidoNaFicha(entidade: string | null | undefined, campo: string | null | undefined, d: unknown): boolean {
  const tabela = tabelaDaEntidade(entidade) ?? TABELAS_DINHEIRO[0];
  if (campoSensivel(tabela, campo)) return true;
  if (chaveAninhadaSensivel(tabela, d)) return true;
  if ((temNumero(d) || ehJson(d)) && !numeroOuJsonPermitido(tabela, campo)) return true;
  return algumTextoComDinheiro(d);
}
