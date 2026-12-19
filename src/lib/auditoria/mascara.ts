// Máscara de custo da Auditoria (D4): o ESPELHO em TypeScript de `_auditoria_campo_sensivel(tabela, campo)` (migration 650000) e de `_pode_ver_custos()`.
// O banco já mascara a RPC `auditoria_listar`; este espelho serve ao que NÃO passa por ela: a ficha do EXCLUÍDO no Histórico do produto (`historico_modelo` não filtra custo).
// FALHA FECHADO: campo vazio, tabela desconhecida ou coluna nova de tabela de dinheiro = sensível. As listas abaixo são cópia fiel do texto da função SQL e o teste
// `tests/unit/auditoria-mascara.test.ts` as compara com ela (e com a fixture `audit-campos-sensiveis.ts`): mexeu numa, mexe na outra.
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
};

/** A tabela da entidade; desconhecida = `null` (quem chama trata como tabela de dinheiro, falha fechado). */
export function tabelaDaEntidade(entidade: string | null | undefined): string | null {
  if (typeof entidade !== "string" || !Object.prototype.hasOwnProperty.call(TABELA_POR_ENTIDADE, entidade)) return null;
  return TABELA_POR_ENTIDADE[entidade];
}

/** O valor deste campo na ficha do EXCLUÍDO deve ser escondido? Entidade que o site não conhece = tabela de dinheiro (esconde o que não está na lista segura). */
export function valorSensivelNaFicha(entidade: string | null | undefined, campo: string | null | undefined): boolean {
  return campoSensivel(tabelaDaEntidade(entidade) ?? TABELAS_DINHEIRO[0], campo);
}
