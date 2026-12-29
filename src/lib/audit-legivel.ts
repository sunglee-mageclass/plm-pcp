// Helpers PUROS de formatação legível do audit_log (F5-3 Task 5).
// Extraídos de `src/routes/_authenticated/admin/auditoria.tsx` para que a tela /admin/auditoria
// e a timeline do Histórico do produto usem a MESMA fonte (não duplicar).
// Sem React, sem Supabase, sem hooks: só texto/Set/regex. (`import type` some na compilação.)
import type { StatusTone } from "@/components/shared/StatusBadge";
import { nomeMesPt } from "@/lib/meses-pt";
import { valorDoRegistroDaBaixa } from "@/lib/explosao-baixa";
import { rotuloStatusPlanejamento } from "@/lib/status-planejamento";
import { rotuloTonalidade } from "@/lib/tonalidade";
import { STORE_TIMEZONE } from "@/lib/timezone";
import { MURAL_ADESIVO_COR } from "@/lib/chart-colors";
import { FONTES_TITULO } from "@/lib/mural/aparencia";
import { OBRIG_ROTULO } from "@/lib/obrigatorios/catalogo";
import { resumirObrigColunas } from "@/lib/obrigatorios/config-tela";

// Tom §Q9 por tipo de ação (campanha StatusBadge, ago/2026). "Resetou" (reset de loja,
// bem mais destrutivo que um "editou" comum) fica no mesmo tom danger de "Excluiu" — a
// paleta tem 5 tons só, sem um 6º pra diferenciar as duas ações destrutivas; o LABEL
// segue distinguindo ("Excluiu" vs "Resetou").
export const ACAO_META: Record<string, { label: string; tone: StatusTone }> = {
  criar: { label: "Criou", tone: "success" },
  editar: { label: "Editou", tone: "warning" },
  excluir: { label: "Excluiu", tone: "danger" },
  resetar: { label: "Resetou", tone: "danger" },
  // Regerar todos os SKUs da loja (migration 20261201120000): 1 linha por página gravada, `dados` = {"<produto> (<REF>) #<id>": {de: {...}, para: {...}}}.
  regerar_skus_loja: { label: "Regerou SKUs", tone: "warning" },
  // Confirmar a SOBRA pela proporção (E1, delta da sobra, migration 20261231176000 `_e1_audit_sobra`): 1 linha por COR confirmada — entidade 'Grade' (card) ou 'Plan. Tecido' (vaga sem card),
  // `dados` = {"Grade v{n} · {cor} · sobra confirmada": {para: "total {T} · sobram {S} · grade a/b/c/…"}}; achável por pessoa e período na Auditoria (ação "Confirmou sobra").
  confirmar_sobra: { label: "Confirmou sobra", tone: "info" },
  // Registro de SEÇÃO da Auditoria global (dez/2026): 1 linha por Salvar de uma seção do card (`acao = 'salvar'`, ver `_audit_verbo`). Sem isso o selo caía no texto cru "salvar".
  salvar: { label: "Salvou", tone: "info" },
};

/**
 * O que a Auditoria mostra no lugar do valor de custo/preço para quem não pode vê-lo (D4): o banco manda o par `{de: null, para: null, oculto: true}` e o Histórico do
 * produto (ficha do excluído) usa o MESMO texto. Fonte única: não repetir a frase nas telas.
 */
export const TEXTO_VALOR_OCULTO = "sem permissão para ver valores";

/** `{oculto: true}`: o marcador que o banco deixa no lugar do valor escondido. Qualquer outro valor (inclusive objeto comum) não é oculto. */
export function ehValorOculto(v: unknown): boolean {
  return v !== null && typeof v === "object" && !Array.isArray(v) && (v as { oculto?: unknown }).oculto === true;
}

/** A marca EXATA do banco (`_auditoria_dados_mascarados`): `{"de":null,"para":null,"oculto":true}` e nenhuma outra chave. Objeto comum que só tem a chave `oculto` não conta. */
export function ehMarcaOcultaDoBanco(v: unknown): boolean {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const chaves = Object.keys(o);
  return o.oculto === true && o.de === null && o.para === null && chaves.length === 3;
}

/**
 * Há a marca do banco em QUALQUER ponto do valor? O banco esconde por chave também DENTRO de objetos e listas (par `de`/`para` com JSON, itens de lista), então o campo pode vir
 * com a marca no fundo. Quem mostra o valor deve tratar o campo inteiro como escondido (falha fechado). Só a forma exata da marca vale: um JSON de negócio com a chave `oculto` não.
 */
export function contemMarcaOcultaDoBanco(v: unknown, nivel = 0): boolean {
  if (nivel > 12 || v === null || typeof v !== "object") return false;
  if (ehMarcaOcultaDoBanco(v)) return true;
  const itens = Array.isArray(v) ? v : Object.values(v as Record<string, unknown>);
  return itens.some((x) => contemMarcaOcultaDoBanco(x, nivel + 1));
}

// Rótulos PT p/ os campos do diff (nomes crus de coluna são incompreensíveis p/ o leigo).
// Fallback: prettify (tira _id, troca _ por espaço, capitaliza).
export const CAMPO_LABEL: Record<string, string> = {
  nome: "Nome", codigo_nome: "Nome", ref: "Referência", numero_pedido: "Nº do pedido",
  numero_os: "Nº da OS", numero: "Número", preco: "Preço", preco_venda: "Preço de venda",
  quantidade: "Quantidade", status: "Status", ativo: "Ativo", role: "Papel",
  observacoes: "Observações", composicao: "Composição", ncm: "NCM", sigla_sku: "Código SKU", tonalidade: "Tonalidade",
  categoria_principal_id: "Categoria", categoria_secundaria_id: "Categoria secundária",
  subcategoria1_id: "Subcategoria 1", subcategoria2_id: "Subcategoria 2",
  grupo_id: "Grupo", linha_id: "Linha", cor_id: "Cor", cor_apelido_id: "Cor apelido",
  cor_base_id: "Cor base", empresa_id: "Fornecedor", representante_id: "Representante",
  material_aviamento_id: "Material", categoria_aviamento_id: "Categoria",
  modo_oc_rolo: "Modo OC/Rolo", modo_baixa_estoque: "Modo de baixa", timezone: "Fuso horário", loss_padrao: "% Loss padrão",
  // Corvo (fase 2): o "pode ir para" por coluna da Configuração da Loja (o gatilho `audit_tenant_config` grava `{de, para}` do mapa inteiro). Mesmos rótulos de `rotuloColuna`.
  kanban_transicoes: "Pode ir para (kanban)", revenda_kanban_transicoes: "Fluxo de Revenda — pode ir para",
  // Campos obrigatórios em 2 níveis (Deploy E, Task 8): o nível 2 da loja (`tenant_config`) e a lista que o super admin libera (`tenant_config_obrig_permitidos.campos`; só essa tabela grava a chave `campos`).
  obrig_colunas: "Campos obrigatórios (coluna de cada um)", obrig_exige_envio: "Exigir também ao enviar (Explosão e PCP)", campos: "Campos obrigatórios da loja",
  nasce_dev_pp: "Nascer no Desenvolvimento — PP (Produção Própria)",
  nasce_dev_pa: "Nascer no Desenvolvimento — PA (Produto Acabado)",
  nasce_dev_pi: "Nascer no Desenvolvimento — PI (Produto Importado)",
  // CQ do PCP (Deploy F, Task 12): os 4 interruptores da Configuração da Loja (iguais aos de `rotuloColuna`, `config-loja-colab.ts`; teste de paridade em `audit-legivel-cq-pcp.test.ts`) e as colunas da ficha do CQ do PCP excluído
  // (`confirmado_em`/`reaberto_em` saem como data e hora no fuso da loja — ver `CAMPOS_DATA_HORA_NEGOCIO` —, e os ids `confirmado_por`/`reaberto_por` ficam escondidos — ver `CAMPOS_OCULTOS_SO_NA_EXIBICAO`; o NOME de quem fez está em `*_por_nome`).
  cq_pcp_pp: "CQ do PCP — PP (Produção Própria)",
  cq_pcp_pa: "CQ do PCP — PA (Produto Acabado)",
  cq_pcp_pi: "CQ do PCP — PI (Produto Importado)",
  cq_pcp_acessorios: "CQ do PCP — Acessórios",
  confirmado_em: "Confirmado em", confirmado_por_nome: "Confirmado por", reaberto_em: "Reaberto em", reaberto_por_nome: "Reaberto por",
  data_prevista_entrega: "Data prevista", data_entrega: "Data de entrega",
  data_lancamento: "Data de lançamento (planejada)", data_lancamento_real: "Data de lançamento real",
  // Entrada da OC de Tecido (dez/2026): o texto livre e o que foi ESCOLHIDO nas sugestões. O mês é gravado como a ORDEM 1..12 e sai pelo nome em português (ver `valLegivel`);
  // `entrada_colecao_id` (a FK do OTB) é OCULTO: o nome da coleção já aparece em `entrada_colecao`.
  entrada: "Entrada", entrada_colecao: "Entrada · Coleção", entrada_subcolecao: "Entrada · Subcoleção",
  entrada_mes: "Entrada · Mês", entrada_ano: "Entrada · Ano",
  data_vencimento: "Vencimento", data_pagamento: "Pagamento", valor: "Valor", pago: "Pago",
  markup: "Markup", sla_oficina: "SLA (dias)", lancado: "Lançado", foto_url: "Foto",
  // Status/Lacrado/Molde (dez/2026): `lacrado` (peça lacrada, Sim/Não) NÃO é o `lancado` (Lançado) do kanban — não confundir.
  status_planejamento: "Status", lacrado: "Lacrado", molde: "Molde",
  // Lacrado vira botão Fechar/Reabrir (dez/2026): o histórico do card também mostra QUANDO (data e hora no fuso da loja — `CAMPOS_DATA_HORA_NEGOCIO`) e QUEM lacrou.
  lacrado_em: "Lacrado em", lacrado_por_nome: "Lacrado por",
  // Histórico do produto (T12, lote 61): a etapa do kanban de Desenvolvimento e os totais que o SISTEMA recalcula (ver `ehRecalculoAutomatico`).
  status_desenvolvimento: "Etapa (Desenvolvimento)",
  custo_peca_previsto: "Custo previsto da peça", custo_tecido_total: "Custo de tecido", custo_forro_total: "Custo de forro",
  custo_entretela_total: "Custo de entretela", custo_aviamento_total: "Custo de aviamentos",
  custo_terceirizados_aprovado: "Mão de obra aprovada", custo_terceirizados_previsto: "Mão de obra prevista",
  // Único `*_at` de NEGÓCIO que a auditoria do card guarda (quando a Ordem de Criação foi enviada): com rótulo ele APARECE (ver `ehCampoOculto`).
  ordem_criacao_enviada_at: "Ordem de Criação enviada em",
  // Mural em Estilo & Engenharia (Task 17): aparência da faixa/painel, fotos de referência e pedido de troca de lançamento (as chaves que `mural_*` grava na Auditoria).
  cor_fundo: "Cor de fundo", cor_titulo: "Cor do título", fonte_titulo: "Fonte do título", tamanho_titulo: "Tamanho do título", alvo: "Parte do quadro",
  colecao_id: "Coleção", subcolecao_id: "Subcoleção", fotos_na_ordem: "Fotos na ordem", escondeu: "Escondeu do Mural", voltou_a_mostrar: "Voltou a mostrar", adicionou: "Adicionou", removeu: "Removeu",
  pedido_por_nome: "Pedido por", decidido_por_nome: "Decidido por", mesma_pessoa: "Quem pediu também decidiu", motivo_decisao: "Motivo da decisão",
  // O MESMO campo `mesma_pessoa` quer dizer outra coisa na linha do "Confirmar o resultado" (`campoNaLinha`): quem confirma é quem pediu.
  mesma_pessoa_confirmou: "Quem confirmou é quem pediu",
  // `motivo` = o motivo do PEDIDO de troca (o `motivo_decisao` acima é o da decisão). `automatico`: a linha "Resultado da troca de lançamento confirmado ao pedir de novo" (o sistema confirmou o resultado sozinho quando a mesma
  // pessoa fez um pedido novo) é Sim/Não (`CAMPOS_SIM_NAO`). `novo_pedido` (o código do pedido novo) e `pedido_id` (o do antigo, também na linha do "Confirmar") são ids técnicos: ficam escondidos (`CAMPOS_OCULTOS_SO_NA_EXIBICAO`).
  motivo: "Motivo", automatico: "Automático",
  // As COLUNAS das tabelas do Mural que o gatilho `fn_audit` cobre (adesivo, vaga, foto de referência, aparência): ele grava o nome técnico da coluna, e na lista, no detalhe, no Histórico e no Excel o nome sai por este mapa.
  // O mapa é por CHAVE, não por tabela: `ordem` e `semana` também existem em outras tabelas (a `ordem` é número em 8 delas; `semana` é o Lançamento do card), por isso ficam com o nome que o "prettify" já dava ("Ordem", "Semana") e o das
  // outras tabelas não muda. Os demais só existem nas tabelas do Mural. `artigo_id` (tecido) também está em `variantes_tecido` e `ocs_tecido_itens`: o mesmo nome serve (o id sai pelo nome do tecido; ver `CAMPO_DO_RESOLVEDOR`).
  // `tests/unit/audit-legivel-mural.test.ts` lê as migrations e exige rótulo ou "escondido" para CADA coluna dessas tabelas.
  x: "Posição horizontal", y: "Posição vertical", largura: "Largura", altura: "Altura", texto: "Texto", cor: "Cor",
  autor_nome: "Autor", criado_por_nome: "Criado por", enviado_por_nome: "Enviado por", atualizado_por_nome: "Atualizado por",
  nome_provisorio: "Nome provisório", semana: "Semana", grupo: "Grupo", artigo_id: "Tecido",
  path: "Foto", ordem: "Ordem", escondidas: "Fotos escondidas",
};

/**
 * O nome do campo NESTA linha. `mesma_pessoa` é gravado por duas ações do Mural com sentidos diferentes: ao DECIDIR a troca (aprovar/recusar) é "quem pediu também decidiu" e a linha traz `decidido_por_nome`; ao CONFIRMAR o resultado é "quem confirmou
 * é quem pediu" e a linha NÃO traz `decidido_por_nome` (só `pedido_id`, `status` e `mesma_pessoa`; migrations 970000 e 980000). Com a linha à mão, o confirmar ganha o nome próprio `mesma_pessoa_confirmou`; o valor (Sim/Não) é o mesmo e já estava certo.
 * `chavesDaLinha` = as chaves do `dados` da linha INTEIRA (a Auditoria e o Histórico do produto usam a mesma regra). Qualquer outro campo volta como veio.
 */
export function campoNaLinha(campo: string, chavesDaLinha: readonly string[]): string {
  return campo === "mesma_pessoa" && !chavesDaLinha.includes("decidido_por_nome") ? "mesma_pessoa_confirmou" : campo;
}

/**
 * `fn_audit` grava o NOME DA TABELA quando não conhece a entidade, e as tabelas do Mural que ela cobre (adesivo, vaga, fotos) caem nesse caso: "Criou mural_adesivos". Aqui cada uma ganha o nome que a pessoa entende. Tabela do Mural
 * que não está aqui fica como veio (nunca some). O mapa do banco (o `CASE` de `fn_audit`) é o das outras tabelas e não muda por aqui.
 */
export const NOME_DA_TABELA_DO_MURAL: Readonly<Record<string, string>> = {
  mural_adesivos: "Adesivo do Mural",
  mural_vagas: "Vaga do Mural",
  mural_referencias: "Foto de referência do Mural",
  mural_referencias_arranjo: "Fotos de referência do Mural",
  mural_aparencia: "Aparência do Mural",
  mural_pedidos_troca: "Pedido de troca de lançamento",
};

/** A entidade que as ações do Mural gravam por `_audit_acao` (aparência, fotos de referência, pedido de troca, card criado pela vaga): a ENTIDADE é só "Mural" e a TABELA diz qual ação foi. */
export const ENTIDADE_DO_MURAL = "Mural";

/**
 * `fn_audit` grava o NOME DA TABELA quando não conhece a entidade; a lista do nível 1 dos Campos obrigatórios (`tenant_config_obrig_permitidos`, migration 993000) cai nesse caso:
 * "Editou tenant_config_obrig_permitidos". Aqui ela ganha o nome do card da Config da Loja. O nível 2 grava em `tenant_config` ("Configuração da Loja") e não precisa de nome.
 */
export const NOME_DA_TABELA_DE_CONFIG: Readonly<Record<string, string>> = {
  tenant_config_obrig_permitidos: "Campos obrigatórios da loja",
};

/**
 * CQ do PCP (Deploy F, migrations 999900 e 999920). A tabela é `producao_cq_pcp`; as ações (`salvar_cq_pcp`, `reabrir_cq_pcp` e a Expedição desfeita) gravam por `_audit_acao` com a entidade já escrita "CQ do PCP",
 * e a exclusão (apagar o produto apaga o CQ do PCP em cascata) sai pelo gatilho de campo, que grava o NOME DA TABELA ("Excluiu producao_cq_pcp"): aqui ela ganha o nome que a pessoa entende.
 */
export const TABELA_CQ_PCP = "producao_cq_pcp";
export const ENTIDADE_CQ_PCP = "CQ do PCP";

/**
 * As 4 frases FIXAS que as funções do CQ do PCP gravam na `descricao` (só ASCII: mensagem de banco não leva acento) → o texto que a tela mostra no selo da ação, no título do grupo e na coluna Ação do Excel.
 * Verbo e ação do banco são `editou`/`editar` (Confirmar, Reabrir, Expedição desfeita) e `salvou`/`editar` (rascunho): sem esta frase os 3 leitores do rótulo escreveriam "Editou". FRASE INTEIRA, nunca palavra solta.
 */
export const DESCRICAO_DO_CQ_PCP: Readonly<Record<string, string>> = {
  "Salvou CQ do PCP": "Salvou CQ do PCP",
  "Confirmou CQ do PCP": "Confirmou CQ do PCP",
  "Reabriu CQ do PCP": "Reabriu CQ do PCP",
  "Reabriu CQ do PCP (Expedicao desfeita)": "Reabriu CQ do PCP (Expedição desfeita)",
};

/**
 * O texto da ação de uma linha do CQ do PCP ("Confirmou CQ do PCP", "Reabriu CQ do PCP (Expedição desfeita)"…), ou `null` quando a linha NÃO é uma das 4 ações dele (outra tabela, exclusão, frase que o site não conhece):
 * aí vale o rótulo de sempre, sem mudança para nenhuma outra tabela. É a ÚNICA função que os 3 leitores do rótulo da ação chamam (`tituloDoGrupo`, a coluna Ação do Excel e o selo do detalhe).
 */
export function rotuloDaAcaoCqPcp(l: { tabela?: string | null; descricao?: string | null }): string | null {
  if (l.tabela !== TABELA_CQ_PCP || typeof l.descricao !== "string") return null;
  return Object.prototype.hasOwnProperty.call(DESCRICAO_DO_CQ_PCP, l.descricao) ? DESCRICAO_DO_CQ_PCP[l.descricao] : null;
}

/**
 * A mesma frase da ação para o HISTÓRICO DO PRODUTO, cuja RPC (`historico_modelo`) NÃO manda `tabela` nem `descricao`: só `entidade` ("CQ do PCP"), `acao` (sempre 'editar' nas 4 ações) e `dados`. A frase sai do que mudou:
 * `motivo` = `expedicao_desfeita` → "Reabriu CQ do PCP (Expedição desfeita)"; `status.para` = `confirmado` → "Confirmou CQ do PCP"; `status.para` = `pendente` → "Reabriu CQ do PCP"; sem `status` e com `linhas` → "Salvou CQ do PCP"
 * (o rascunho nunca grava o estado). `null` = não é uma das 4 ações (outra entidade, a tabela crua do gatilho, dados fora do desenho, estado que o site não lê): vale o rótulo de sempre. Nunca afirma "Salvou" quando há
 * `status` que não se lê (poderia ser um Confirmar).
 */
export function rotuloDaAcaoCqPcpPorDados(entidade: string | null | undefined, dados: unknown): string | null {
  if (entidade !== ENTIDADE_CQ_PCP || dados === null || typeof dados !== "object" || Array.isArray(dados)) return null;
  const d = dados as Record<string, unknown>;
  const tem = (campo: string) => Object.prototype.hasOwnProperty.call(d, campo);
  /** O valor de DEPOIS do campo (`{de, para}`; ou o valor solto de uma linha de ação). */
  const depois = (campo: string): unknown => {
    const v = d[campo];
    return v !== null && typeof v === "object" && !Array.isArray(v) && "para" in v ? (v as { para: unknown }).para : v;
  };
  if (tem("motivo") && depois("motivo") === "expedicao_desfeita") return DESCRICAO_DO_CQ_PCP["Reabriu CQ do PCP (Expedicao desfeita)"];
  if (tem("status")) {
    const estado = depois("status");
    if (estado === "confirmado") return DESCRICAO_DO_CQ_PCP["Confirmou CQ do PCP"];
    if (estado === "pendente") return DESCRICAO_DO_CQ_PCP["Reabriu CQ do PCP"];
    return null;
  }
  return tem("linhas") ? DESCRICAO_DO_CQ_PCP["Salvou CQ do PCP"] : null;
}

/** O estado do CQ do PCP como o banco grava (`status` da tabela, só estes 2) e como a tela escreve. */
const NOME_DO_ESTADO_CQ_PCP: Readonly<Record<string, string>> = { pendente: "Pendente", confirmado: "Confirmado" };
/** O motivo que a Expedição desfeita grava no registro de "Reabriu CQ do PCP (Expedicao desfeita)" (migration 999920). */
const NOME_DO_MOTIVO_CQ_PCP: Readonly<Record<string, string>> = { expedicao_desfeita: "Expedição desfeita" };

/**
 * O valor de `status` ou `motivo` de uma linha do CQ do PCP em texto de tela, ou `null` quando o site não conhece o valor (quem chama usa o texto de sempre). Só vale com a TABELA do CQ do PCP: `status` é a
 * coluna de muitas tabelas (parcela, OC…) e `motivo` é texto livre no Mural, e nenhum deles muda. Ausente (`null`/`undefined`) = "—".
 */
export function valorDoCqPcp(campo: string, v: unknown): string | null {
  if (v === null || v === undefined) return "—";
  if (typeof v !== "string") return null;
  const nomes = campo === "status" ? NOME_DO_ESTADO_CQ_PCP : campo === "motivo" ? NOME_DO_MOTIVO_CQ_PCP : null;
  return nomes !== null && Object.prototype.hasOwnProperty.call(nomes, v) ? nomes[v] : null;
}

/**
 * O nome de uma entidade da Auditoria. Tabela do Mural escrita pelo gatilho (`mural_adesivos`) vira o nome amigável. A entidade `Mural` das ações gravadas por `_audit_acao` (a linha traz a
 * `tabela`) vira o nome da ação: `mural_aparencia` → "Aparência do Mural", `mural_referencias_arranjo` → "Fotos de referência do Mural", `mural_pedidos_troca` → "Pedido de troca de lançamento".
 * `Mural` com outra tabela (o card criado pela vaga grava na `modelos`) e qualquer outra entidade (o nome que o banco já escreveu) voltam como vieram.
 */
export function nomeDaEntidade(entidade: string | null | undefined, tabela?: string | null): string {
  const e = typeof entidade === "string" ? entidade : "";
  if (e === TABELA_CQ_PCP) return ENTIDADE_CQ_PCP;
  if (Object.prototype.hasOwnProperty.call(NOME_DA_TABELA_DO_MURAL, e)) return NOME_DA_TABELA_DO_MURAL[e];
  if (Object.prototype.hasOwnProperty.call(NOME_DA_TABELA_DE_CONFIG, e)) return NOME_DA_TABELA_DE_CONFIG[e];
  if (e === ENTIDADE_DO_MURAL && typeof tabela === "string" && Object.prototype.hasOwnProperty.call(NOME_DA_TABELA_DO_MURAL, tabela)) return NOME_DA_TABELA_DO_MURAL[tabela];
  return e;
}

/** Num texto livre (a descrição da linha: "Criou mural_adesivos"), troca cada nome de tabela do Mural pelo nome amigável. Resto do texto, e `mural_*` que não conhecemos, ficam como estão. */
export function textoComNomesDoMural(texto: string): string {
  return texto
    .replace(/\bmural_[a-z_]+\b/g, (t) => (Object.prototype.hasOwnProperty.call(NOME_DA_TABELA_DO_MURAL, t) ? NOME_DA_TABELA_DO_MURAL[t] : t))
    .replace(/\btenant_config_obrig_permitidos\b/g, NOME_DA_TABELA_DE_CONFIG.tenant_config_obrig_permitidos)
    .replace(/\bproducao_cq_pcp\b/g, ENTIDADE_CQ_PCP);
}

/**
 * As frases FIXAS que as funções do Mural gravam na `descricao` por `_audit_acao` (migrations 940000 a 980000). O banco escreve só ASCII (mensagem de banco não leva acento), então a
 * exibição devolve o acento. É FRASE INTEIRA, nunca palavra solta: texto de fora do Mural ("lancamento" digitado por alguém) não muda. Frase nova do Mural sem entrada aqui é pega por
 * `tests/unit/audit-legivel-mural.test.ts` (lê as migrations). Frase que já está certa em ASCII ("Card criado pela vaga do Mural") não precisa de entrada.
 */
export const DESCRICAO_DO_MURAL: Readonly<Record<string, string>> = {
  "Repeticao criada pela vaga do Mural": "Repetição criada pela vaga do Mural",
  "Fotos de referencia do Mural reorganizadas": "Fotos de referência do Mural reorganizadas",
  "Aparencia do Mural alterada": "Aparência do Mural alterada",
  "Aparencia do Mural voltou ao padrao": "Aparência do Mural voltou ao padrão",
  "Pedido de troca de lancamento": "Pedido de troca de lançamento",
  "Pedido de troca de lancamento cancelado": "Pedido de troca de lançamento cancelado",
  "Pedido de troca de lancamento cancelado: o card mudou por outro caminho": "Pedido de troca de lançamento cancelado: o card mudou por outro caminho",
  "Troca de lancamento recusada": "Troca de lançamento recusada",
  "Troca de lancamento aprovada": "Troca de lançamento aprovada",
  "Resultado da troca de lancamento confirmado": "Resultado da troca de lançamento confirmado",
  "Resultado da troca de lancamento confirmado ao pedir de novo": "Resultado da troca de lançamento confirmado ao pedir de novo",
};

/** A descrição da linha pronta para a tela e para o Excel: a frase do Mural ganha o acento (só se for exatamente uma das frases conhecidas, com ou sem " — detalhe" depois) e as tabelas do Mural ganham o nome amigável. Qualquer outro texto passa como veio. */
export function descricaoLegivel(texto: string): string {
  // CQ do PCP: a frase inteira (a 4ª ganha o acento de "Expedição"); texto parecido de outra origem passa como veio
  if (Object.prototype.hasOwnProperty.call(DESCRICAO_DO_CQ_PCP, texto)) return DESCRICAO_DO_CQ_PCP[texto];
  const i = texto.indexOf(" — ");
  const inicio = i < 0 ? texto : texto.slice(0, i);
  const acentuada = Object.prototype.hasOwnProperty.call(DESCRICAO_DO_MURAL, inicio) ? DESCRICAO_DO_MURAL[inicio] + texto.slice(inicio.length) : texto;
  return textoComNomesDoMural(acentuada);
}
export const campoLabel = (k: string) =>
  CAMPO_LABEL[k] ??
  k.replace(/_id$/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

// ── Legibilidade do diff (ago/2026): UUID→nome, fotos, arrays ──────────────
// O audit guarda valores CRUS. Sem tratamento a tela mostra UUID
// ("Estilista: — → 301cb509-…"), path de storage e JSON — indecifrável.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Campos que o RPC audit_resolver_referencias sabe resolver (FK → nome). Os de
// array (tecidos_planejados) são achatados item a item. Mantido em sincronia com
// o _map do RPC (migration 20260831190000).
export const CAMPOS_FK = new Set([
  "estilista_id", "modelista_id", "piloteiro1_id", "piloteiro2_id", "piloteiro3_id",
  "recebimento_responsavel_id", "linha_id", "subcategoria1_id", "subcategoria2_id",
  "categoria_principal_id", "categoria_secundaria_id", "categoria_tecido_id",
  "categoria_aviamento_id", "subcategoria_aviamento_id", "colecao_id", "cor_id",
  "cor_apelido_id", "empresa_id", "representante_id", "material_aviamento_id",
  "conjunto_id", "mes_id", "ano_id", "tecidos_planejados",
]);

// Campos cujo id o resolvedor do banco conhece por OUTRO nome de campo. `artigo_id` (o tecido: `mural_vagas`, `variantes_tecido`, `ocs_tecido_itens`) é resolvido como `tecidos_planejados` (`artigos.nome`).
// `coletarPares` pergunta ao banco pelo nome do resolvedor e `valLegivel` mostra o nome achado; sem o alias o id sairia cru. (O banco não muda: o `_map` já tem `tecidos_planejados`.)
const CAMPO_DO_RESOLVEDOR: Readonly<Record<string, string>> = { artigo_id: "tecidos_planejados" };
const campoDoResolvedor = (campo: string): string => (Object.prototype.hasOwnProperty.call(CAMPO_DO_RESOLVEDOR, campo) ? CAMPO_DO_RESOLVEDOR[campo] : campo);

// Campos que guardam path(s) de storage — mostrar rótulo amigável, nunca o path.
export const CAMPOS_FOTO = new Set([
  "croqui_url", "desenho_tecnico_url", "logo_url", "foto_url", "anexo_pedido_url",
  "comprovante_url", "nf_url", "fotos_modelo", "fotos_referencia",
  "etiqueta_lavagem_urls", "nfs", "nf_historico", "fotografado_variantes",
  // `mural_referencias.path` = o caminho da foto de referência do Mural no storage (só essa tabela grava a chave `path`).
  "path",
]);

// Ruído técnico — não mostrar no diff (decisão do dono: só ruído puro).
export const CAMPOS_OCULTOS = new Set(["tenant_id", "rev", "ref_auto"]);
// `*_at` é, em regra, carimbo técnico (created_at/updated_at…) e some; MAS o `*_at` que tem rótulo em CAMPO_LABEL é campo de negócio
// (ex.: ordem_criacao_enviada_at) e aparece — senão o evento que a RPC manteve por causa dele sairia como "Editou Modelo" SEM detalhe.
// Escondidos SÓ NA EXIBIÇÃO (a FK/o id que a tela já mostra por outro campo). Ficam FORA de `CAMPOS_OCULTOS` DE PROPÓSITO: aquele conjunto é o ruído técnico
// espelhado no `v_ruido` do SQL `historico_modelo` (anti-drift `tests/unit/historico-ruido-antidrift.test.ts`) — pô-los lá obrigaria a redefinir a RPC.
//  • `entrada_colecao_id` (OC de Tecido › Entrada): o NOME da coleção já aparece em `entrada_colecao` ("Entrada · Coleção").
//  • `pedido_id` (Mural › pedido de troca, linhas "Confirmar o resultado" e "…ao pedir de novo"): o id do pedido é técnico (nada o traduz em nome) e a linha já diz qual pedido é (card, status e quem). Só o Mural grava essa chave.
//  • `novo_pedido` (Mural › linha "Resultado da troca confirmado ao pedir de novo"): o valor é o UUID do pedido novo, sem nome que o traduza; a linha já diz o resto (status e que foi automático).
//  • Colunas das tabelas do Mural que o gatilho `fn_audit` cobre e que são id ou carimbo técnico (revisão final, rodada 5): `autor_id`, `criado_por`, `enviado_por`, `atualizado_por` (o id da pessoa; o NOME vai em `autor_nome`, `criado_por_nome`,
//    `enviado_por_nome`, `atualizado_por_nome`) e `criado_em`/`atualizado_em` (o carimbo de gravação: o `fn_audit` só tira `created_at`/`updated_at` do diff, e o `atualizado_em` mudava junto com TODA edição do adesivo, em ISO cru).
//    Só as tabelas do Mural têm essas colunas entre as que o `fn_audit` cobre (conferido em `information_schema` na cópia local). `id` e `tenant_id`: o banco já os tira da ficha (`_audit_ficha`) e um UPDATE não os muda.
//  • `subcolecao_id` (Mural › aparência, fotos, adesivo, vaga): é um UUID e NADA o traduz em nome (não está em `CAMPOS_FK` nem no `_map` do resolvedor do banco). Escondido até o banco resolver o nome. Só as tabelas do Mural gravam esta chave.
//  • `obrig_criacao_ate` e `obrig_criacao_por` (`modelos`, migration 995700 — campos obrigatórios): o marcador técnico de criação do card (até quando vale a janela de criação e quem criou). Só o servidor os escreve
//    (`fn_modelo_obrig_criacao`), e o gatilho `fn_audit` os grava na ficha do evento "Criou"; não têm significado para quem lê (a data sairia em ISO cru e a pessoa como id). Não terminam em `_at`, então a regra automática não os pega.
export const CAMPOS_OCULTOS_SO_NA_EXIBICAO = new Set([
  "entrada_colecao_id", "pedido_id", "novo_pedido",
  "autor_id", "criado_por", "enviado_por", "atualizado_por", "criado_em", "atualizado_em", "subcolecao_id",
  "obrig_criacao_ate", "obrig_criacao_por",
  //  • `confirmado_por` e `reaberto_por` (CQ do PCP, ficha do excluído; migration 999900): o id da pessoa, sem nome que o traduza; o NOME vem em `confirmado_por_nome`/`reaberto_por_nome`. Só a tabela do CQ do PCP tem estas colunas entre as que o `fn_audit` cobre (conferido em `information_schema` na cópia local).
  "confirmado_por", "reaberto_por",
]);
export const ehCampoOculto = (k: string) =>
  CAMPOS_OCULTOS.has(k) || CAMPOS_OCULTOS_SO_NA_EXIBICAO.has(k) || (/_at$/.test(k) && !Object.prototype.hasOwnProperty.call(CAMPO_LABEL, k));

/**
 * dd/mm/aaaa hh:mm NO FUSO da loja (formatToParts: independe de como o ICU junta data e hora). `fuso` ausente ou inválido cai no fuso padrão da loja
 * (`STORE_TIMEZONE`) — nunca lança. Texto que não é uma data = "" (quem chama decide o que mostrar). Fonte única do Histórico do card
 * (`fmtQuandoHistorico`) e do valor dos campos `*_at` de negócio (`valLegivel`).
 */
export function fmtDataHoraFuso(iso: string, fuso: string = STORE_TIMEZONE): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  const formatar = (timeZone: string) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t);
  let partes: Intl.DateTimeFormatPart[];
  try { partes = formatar(fuso || STORE_TIMEZONE); } catch { partes = formatar(STORE_TIMEZONE); } // fuso que o Intl não conhece (RangeError)
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? "";
  return `${p("day")}/${p("month")}/${p("year")} ${p("hour")}:${p("minute")}`;
}

// Booleanos de NEGÓCIO que o histórico mostra como Sim/Não (o `false` NÃO some). Os outros booleanos seguem como texto cru.
const CAMPOS_SIM_NAO = new Set(["lacrado", "custo_terceirizados_aprovado", "ordem_criacao_enviada", "mesma_pessoa", "mesma_pessoa_confirmou", "automatico", "obrig_exige_envio", "nasce_dev_pp", "nasce_dev_pa", "nasce_dev_pi", "cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios"]);
// Datas de NEGÓCIO que NÃO terminam em `_at` e também saem como data e hora no fuso da loja (nunca o ISO cru). `confirmado_em`/`reaberto_em`: a ficha do CQ do PCP excluído.
const CAMPOS_DATA_HORA_NEGOCIO = new Set(["lacrado_em", "confirmado_em", "reaberto_em"]);

// Mural: o banco grava o grupo da vaga, a cor do adesivo e a fonte do título em minúsculas e sem acento (o CHECK das tabelas `mural_*`); a Auditoria mostra o nome que a tela mostra.
// Fonte de verdade: a cor é `MURAL_ADESIVO_COR` (o nome do botão de cor do adesivo) e a fonte é `FONTES_TITULO` (o nome da janela de Aparência); o grupo não tem constante (a tela escreve "Novidade"/"Repetição" no lugar).
// Valor que não está na lista passa como veio. Só as tabelas do Mural gravam estas 3 chaves. Anti-drift: `tests/unit/audit-legivel-mural.test.ts` (lê as listas do CHECK nas migrations).
export const NOME_DO_GRUPO_DA_VAGA: Readonly<Record<string, string>> = { novidade: "Novidade", repeticao: "Repetição" };
const VALORES_DO_MURAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  grupo: NOME_DO_GRUPO_DA_VAGA,
  cor: Object.fromEntries(Object.entries(MURAL_ADESIVO_COR).map(([chave, c]) => [chave, c.nome])),
  fonte_titulo: Object.fromEntries(FONTES_TITULO.map((f) => [f.chave, f.nome])),
};
function valorDoMural(campo: string, v: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(VALORES_DO_MURAL, campo)) return null;
  const nomes = VALORES_DO_MURAL[campo];
  return Object.prototype.hasOwnProperty.call(nomes, v) ? nomes[v] : null;
}

// Coleta os pares {campo, id} de UUID (escalar OU dentro de array) de um diff,
// só p/ campos FK — alimenta a chamada única do RPC por página.
export function coletarPares(dados: Record<string, { de: unknown; para: unknown }>): { campo: string; id: string }[] {
  const out: { campo: string; id: string }[] = [];
  for (const [chave, d] of Object.entries(dados)) {
    const campo = campoDoResolvedor(chave);
    if (!CAMPOS_FK.has(campo)) continue;
    for (const v of [d?.de, d?.para]) {
      if (typeof v === "string" && UUID_RE.test(v)) out.push({ campo, id: v });
      else if (Array.isArray(v)) for (const it of v) if (typeof it === "string" && UUID_RE.test(it)) out.push({ campo, id: it });
    }
  }
  return out;
}

/**
 * `tenant_config.obrig_colunas` como o banco o entrega a quem não vê custo (998800): `{ proprio: { <campo>: coluna | marca }, comprado: {...} }`, onde a MARCA `{de:null, para:null, oculto:true}` toma o lugar da
 * coluna das chaves com palavra de dinheiro (os 3 `preco_*_preenchido`). Devolve o resumo "Próprios: NCM → Em ajuste, Preço para venda → sem permissão para ver valores · Comprados: nenhum", ou `null` quando NÃO é esse desenho:
 * sem nenhuma entrada escondida (o resumo comum cuida), valor inteiro escondido, ou marca em QUALQUER outro lugar (o fluxo inteiro, chave fora do catálogo, nível mais fundo) — então o chamador esconde o campo todo.
 * O `inicio` (ponto de partida padrão por kanban, 999500: `{ proprio?: coluna, comprado?: coluna }`) NÃO é entrada escondida nem desenho estranho: são só nomes de coluna, que o banco nunca esconde. Ele fica em `resto`
 * (sem marca = passa) e `resumirObrigColunas` o escreve ("Exigir a partir de: <coluna> (cards fabricados)"); uma marca DENTRO dele cairia na falha fechado acima, como em qualquer outro lugar.
 */
function resumoDoMapaObrigComEscondidas(v: unknown): string | null {
  if (v === null || typeof v !== "object" || Array.isArray(v) || ehValorOculto(v)) return null;
  const mapa = v as Record<string, unknown>;
  const escondidas = { proprio: new Set<string>(), comprado: new Set<string>() };
  const resto: Record<string, unknown> = { ...mapa };
  for (const fluxo of ["proprio", "comprado"] as const) {
    const nivel = mapa[fluxo];
    if (nivel === null || typeof nivel !== "object" || Array.isArray(nivel)) continue;
    const sobra: Record<string, unknown> = {};
    for (const [chave, x] of Object.entries(nivel as Record<string, unknown>)) {
      if (OBRIG_ROTULO.has(chave) && ehValorOculto(x)) escondidas[fluxo].add(chave);
      else sobra[chave] = x;
    }
    resto[fluxo] = sobra;
  }
  if (escondidas.proprio.size === 0 && escondidas.comprado.size === 0) return null;
  // falha fechado: sobrou marca que o resumo não mostra (ou valor escondido em outro formato) → o campo inteiro fica escondido
  if (contemMarcaOcultaDoBanco(resto)) return null;
  return resumirObrigColunas(mapa, undefined, { ...escondidas, texto: TEXTO_VALOR_OCULTO });
}

// Um valor cru → texto legível. `nomes` = mapa UUID→nome do RPC. `fuso` = o fuso da loja (o Histórico do card já o tem; a Auditoria lê `useStoreTimezone`):
// o `*_at` de negócio sai como data e hora nele; sem fuso formata no padrão da loja — nunca o ISO cru.
export function valLegivel(campo: string, v: unknown, nomes: Record<string, string>, fuso?: string): string {
  // Registro da Explosão/baixa ("<item> — a separar", "— a enviar", "— enviada (m)"…): vazio é "vazio" (NÃO "—": vazio ≠ 0) e o número sai com vírgula. Só estas linhas; o resto segue abaixo.
  const baixa = valorDoRegistroDaBaixa(campo, v);
  if (baixa !== null) return baixa;
  // Campos obrigatórios (998800): o banco esconde, UMA A UMA, as entradas `preco_*_preenchido` dentro do mapa `obrig_colunas`. O mapa aparece com as entradas visíveis e as escondidas dizem que falta permissão
  // (o campo inteiro escondido faria a pessoa ler "sem permissão" até para o NCM). Tem de vir ANTES do crivo abaixo, que esconderia o mapa todo; o que não for esse desenho cai nele (falha fechado).
  const mapaComEscondidas = campo === "obrig_colunas" ? resumoDoMapaObrigComEscondidas(v) : null;
  if (mapaComEscondidas !== null) return mapaComEscondidas;
  // Valor escondido pelo banco (D4): nunca vira "1 item(s)" nem "—" — diz que falta permissão.
  if (ehValorOculto(v) || contemMarcaOcultaDoBanco(v)) return TEXTO_VALOR_OCULTO;
  if (v === null || v === undefined || v === "") return "—";

  // `*_at` de NEGÓCIO (só os que têm rótulo em CAMPO_LABEL; os carimbos técnicos nem aparecem — `ehCampoOculto`): data e hora no fuso da loja.
  if (typeof v === "string" && ((/_at$/.test(campo) && Object.prototype.hasOwnProperty.call(CAMPO_LABEL, campo)) || CAMPOS_DATA_HORA_NEGOCIO.has(campo))) {
    return fmtDataHoraFuso(v, fuso) || v;
  }

  // Fotos / arquivos: nunca mostrar path.
  if (CAMPOS_FOTO.has(campo)) {
    if (Array.isArray(v)) return v.length === 0 ? "—" : `📷 ${v.length} arquivo(s)`;
    return "📷 Arquivo";
  }

  // Campos obrigatórios (Deploy E, Task 8): a lista do nível 1 (`campos`, textos do catálogo) sai pelo NOME do campo; o mapa do nível 2 (`obrig_colunas`) por "campo → coluna", por fluxo.
  if (campo === "campos" && Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")) return (v as string[]).map((k) => OBRIG_ROTULO.get(k) ?? k).join(", ");
  if (campo === "obrig_colunas" && typeof v === "object" && !Array.isArray(v)) return resumirObrigColunas(v);

  // Array: FK → nomes; senão → contagem.
  if (Array.isArray(v)) {
    if (v.length === 0) return "—";
    if (CAMPOS_FK.has(campoDoResolvedor(campo))) {
      const labels = v.map((it) => (typeof it === "string" && nomes[it]) || (typeof it === "string" && UUID_RE.test(it) ? "(removido)" : String(it)));
      return labels.join(", ");
    }
    return `${v.length} item(s)`;
  }

  // Objeto (JSON) → contagem de chaves (ininteligível cru).
  if (typeof v === "object") {
    const n = Object.keys(v as object).length;
    return n ? `${n} item(s)` : "—";
  }

  // Status do Planejamento (dez/2026): o valor gravado vira o nome da tela ("planejado" = "Em desenvolvimento"); valor desconhecido = initcap.
  if (campo === "status_planejamento" && typeof v === "string") return rotuloStatusPlanejamento(v);
  // Tonalidade da Cor apelido (Deploy C): "claro" | "medio" | "escuro" → "Claro" | "Médio" | "Escuro".
  if (campo === "tonalidade" && typeof v === "string") return rotuloTonalidade(v) || v;
  // Entrada da OC de Tecido: o mês é a ORDEM (1..12) gravada em `ocs_tecido.entrada_mes`; sai pelo nome em português (o nome que a LOJA dá ao mês é só rótulo editável). Fora de 1..12 = o valor como veio.
  if (campo === "entrada_mes" && (typeof v === "number" || typeof v === "string")) return nomeMesPt(Number(v)) ?? String(v);
  // Aparência do Mural: a parte do quadro (`faixa` = a coleção toda; `painel` = uma subcoleção).
  if (campo === "alvo" && typeof v === "string") return v === "faixa" ? "Faixa da coleção" : v === "painel" ? "Painel da subcoleção" : v;
  // Mural: grupo da vaga ("repeticao" → "Repetição"), cor do adesivo ("amarelo" → "Amarelo") e fonte do título ("caveat" → "Caveat"); valor que a lista não conhece passa como veio.
  if (typeof v === "string") { const doMural = valorDoMural(campo, v); if (doMural !== null) return doMural; }
  // Lacrado, Mão de obra aprovada, Ordem de Criação enviada e (Mural) "quem pediu também decidiu" / "quem confirmou é quem pediu" / "automático": booleano → Sim/Não (o `false` NÃO some). Só estes campos — os outros booleanos seguem como texto cru.
  if (CAMPOS_SIM_NAO.has(campo) && typeof v === "boolean") return v ? "Sim" : "Não";

  // Escalar: UUID de FK → nome; senão o próprio valor.
  const s = String(v);
  if (CAMPOS_FK.has(campoDoResolvedor(campo)) && UUID_RE.test(s)) return nomes[s] ?? "(removido)";
  return s;
}
