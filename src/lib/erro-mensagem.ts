// Mensagens de erro amigáveis em PT-BR para toasts.
//
// Muitos erros do Postgres/Supabase chegam em INGLÊS (violação de chave estrangeira,
// índice único, RLS, JWT). Aqui traduzimos pelo código SQLSTATE e por padrões de texto.
// Nossas RPCs com `RAISE EXCEPTION` já mandam a mensagem em PT (código P0001) — essas
// passam direto. Quando não reconhecemos o erro, caímos no `fallback` em PT da tela.
//
// Uso: toast.error(mensagemErro(e, "Erro ao excluir."))

import { rotuloDoCampoTravado } from "@/lib/integracao/campos";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { MENSAGEM_CHAVE_KANBAN_MUDOU } from "@/lib/kanban-auto-config";
import { PREFIXO_CATEGORIA_ACESSORIO_PEDIDO, RecusaEsperadaError, TEXTO_CATEGORIA_ACESSORIO_PEDIDO } from "@/lib/categoria-card-produto";
import { TEXTO_REF_FORMATO_SEM_NUMERO, textoRefSiglaComDigito } from "@/lib/ref-montar";
import { PAGES_CATALOG, MODULE_ROTULO } from "@/lib/permissions-catalog";
import { chavesDoModuloDesligado, textoAcaoPrecisaDeModulos } from "@/lib/modulos-texto";
import { mensagemInsumosIniciais } from "@/lib/insumos-iniciais";
import { PREFIXO_EXP_PRE, PREFIXO_EXP_TRAVA, TEXTO_EXP_PRE, TEXTO_EXP_TRAVA } from "@/lib/exp-trava";
import { rotuloEmQualquerCatalogo } from "@/lib/exportar/campos-por-tipo";
import { MSG_NCM_INVALIDO } from "@/lib/ncm";
import { mensagemCodigoSku } from "@/lib/codigo-sku-auto";
import { mensagemTonalidade } from "@/lib/tonalidade";
import { RespostaAuditoriaInvalida } from "@/lib/auditoria/leitor";
import { AVISO_PEGA } from "@/lib/mural/troca";
import { faltasDaMensagem, faltasDoErro, rotulosDasFaltas } from "@/lib/obrigatorios/erro";
import { MOTIVO_LACRADO_SEM_PERMISSAO, textoCardLacradoNaoExclui, textoGradeLacrada, textoLacradoNaoExcluiOc, textoLacradoNaoSaiDaOc, textoPedidoDifere, textoPedidoLacrado } from "@/lib/lacrado";
import { mensagemCardComOc } from "@/lib/lacrado-excluir";
import { TEXTO_GRADE_REAL_EXISTE, TEXTO_SEM_PROPORCAO, TEXTO_VERIFIQUE_PROPORCAO, textoAvisoGradePelaOc } from "@/lib/grade-comprado";

/** Texto ÚNICO de sessão expirada no app (JWT expirado do PostgREST, padrão "jwt" em inglês e a sessão ausente
 *  de `confirmarLojaAtiva` da Integração) — uma redação só para a mesma situação. */
export const TEXTO_SESSAO_EXPIRADA = "Sua sessão expirou. Entre novamente.";

// SQLSTATE / código PostgREST → mensagem amigável.
const POR_CODIGO: Record<string, string> = {
  "23503": "Não é possível concluir: este registro está em uso por outros dados. Remova ou troque os vínculos antes.",
  "23505": "Já existe um registro com esses dados (valor duplicado).",
  "23502": "Preencha todos os campos obrigatórios.",
  "23514": "Um dos valores informados é inválido.",
  "23P01": "Conflito com outro registro existente.",
  "22P02": "Valor inválido para um dos campos.",
  "22001": "Texto longo demais para um dos campos.",
  "22003": "Número fora do intervalo permitido.",
  "40001": "Conflito de acesso simultâneo. Tente novamente.",
  // Revisão T5 Minor 4: pode acontecer quando o mesmo produto comprado é salvo simultaneamente
  // pelo Sheet do Planejamento e pela tela de Produto Acabado/Importado.
  // deadlock: salvar o mesmo comprado em 2 telas (T5 Minor 4) OU excluir versões da MESMA família ao mesmo tempo (M2 da
  // frente Preço anterior/Título por versão — o congelamento ao excluir). A transação inteira é desfeita.
  "40P01": "Outra pessoa salvou ou excluiu este produto ao mesmo tempo. Nada foi gravado — tente de novo.",
  "42501": "Você não tem permissão para esta ação.",
  // statement_timeout (ex.: Salvar da Config da Loja com o Kanban automático ligado recalcula a loja inteira
  // na MESMA transação — loja grande pode estourar o tempo). A transação inteira é desfeita.
  "57014": "O salvamento demorou demais e foi cancelado — nada foi gravado. Tente de novo em instantes.",
  P0409: "Outra pessoa salvou este registro agora há pouco. A tela foi atualizada — confira suas alterações e salve de novo.",
  P0001: "", // RAISE das nossas funções: já vem em PT, usa a própria mensagem.
  PGRST301: TEXTO_SESSAO_EXPIRADA,
  PGRST116: "Registro não encontrado.",
};

// 42501 com mensagem PRÓPRIA em PT (RAISE das RPCs do Kanban automático — F1): a genérica "Você não
// tem permissão" esconderia o motivo real (ex.: só o ADMIN da loja liga a chave). Lista FECHADA — não
// abrir para todo 42501 (policies/RLS mandam texto técnico em inglês).
const MENSAGENS_42501_PROPRIAS = new Set([
  "Apenas o administrador da loja pode ver a prévia do Kanban automático.",
  "Apenas o administrador da loja pode ligar ou desligar o Kanban automático.",
  "Apenas o administrador da loja pode restaurar as colunas do Kanban.",
  "Sem permissão para mover cards do Desenvolvimento.",
  // Integração + API (motivo real, não o genérico)
  "Sem permissão para ver a Integração.",
  "Sem permissão para editar a Integração.",
  "Só o super admin pode fazer isto.",
  "Loja inativa ou sem loja — operação não permitida.",
  // Config da Loja colaborativa (RPC `salvar_config_loja`, T1/T3)
  "Apenas o administrador da loja pode salvar a Configuração da Loja.",
  // Reprocessar faltas do corte (RPC `reprocessar_faltas_corte`, leves L6)
  "Apenas o administrador da loja pode reprocessar as faltas do corte.",
  // Lançar (RPC `lancar_modelo`, modularidade F3 I1): o motivo real da recusa, não o genérico (ex.: M.O. reaberta por outra pessoa)
  "Confirme o Controle de Qualidade antes de lançar.",
  "Aprove a mão de obra antes de lançar.",
  "Informe a Data de Lançamento.",
  "Informe a Data de Lançamento Real.",
  // Gate do preço de venda (`fn_modelo_preco_venda_gate`): aparece no relatório da Importação ao complementar um Modelo com preço.
  "Sem permissão para editar o preço de venda",
]);
// O mesmo gate para o ATACADO manda o texto sem acento (ASCII) — mostra com acento. Lista FECHADA, como a acima.
const TEXTOS_42501_PROPRIOS_ASCII: Record<string, string> = {
  "Sem permissao para editar o preco de atacado": "Sem permissão para editar o preço de atacado.",
};

// Integração › Gerar JSON (20261102100000): recusas P0001 em ASCII com prefixo `gerar_json_*:` (do banco) e `gerar_json_falhou`
// (da server function, qualquer code) → texto PT. Roda ANTES do ramo genérico "P0001 = mensagem já em PT" (senão o ASCII
// cru apareceria). O teto de produtos vem NA mensagem do banco (`min(100, máx. por página da loja)`) — nunca fixo aqui.
const TEXTO_GERAR_JSON_LOJA_MUDOU = "A loja ativa mudou (em outra aba ou janela). Recarregue a página antes de salvar.";
function mensagemGerarJson(code: string, msg: string): string | null {
  if (msg.startsWith("gerar_json_falhou")) {
    return "Não foi possível concluir a geração. Nenhum arquivo foi entregue; confira a lista e tente de novo.";
  }
  if (code === "PGRST202" && msg.includes("integracao_gerar_json")) {
    return "O Gerar JSON ainda não está disponível nesta loja (atualização pendente). Nada foi integrado.";
  }
  if (code !== "P0001") return null;
  if (msg.startsWith("gerar_json_loja_mudou:")) return TEXTO_GERAR_JSON_LOJA_MUDOU;
  if (msg.startsWith("gerar_json_itens:")) {
    const m = /envie de 1 a (\d+) produtos/.exec(msg);
    if (msg.includes("repetido")) return "Selecione os produtos sem repetir.";
    return m ? `Selecione de 1 a ${m[1]} produtos.` : "Quantidade de produtos inválida para gerar o arquivo. Selecione menos produtos e tente de novo.";
  }
  if (msg.startsWith("gerar_json_loja:")) return "Algum produto selecionado não é desta loja. Recarregue a página.";
  if (msg.startsWith("gerar_json_limite:")) return "Muitas gerações em pouco tempo. Espere um minuto e tente de novo.";
  // estado de VOLTA: o `_down` da migration neutraliza as RPCs e elas passam a levantar este P0001 (recurso desligado)
  if (msg.startsWith("gerar_json_desligado:")) return "O Gerar JSON está desligado no momento.";
  return null;
}

// Exportar dados por tipo (20261212100000): o filtro (categoria/material/tipo de insumo) chegou à RPC como id que não é uuid ou não é da loja
// (P0001, ASCII `exportar_filtro_invalido`) → texto PT. Roda antes do ramo genérico "P0001 = mensagem já em PT" (senão o ASCII cru apareceria).
export const TEXTO_EXPORTAR_FILTRO_INVALIDO = "O filtro selecionado não é válido (recarregue a página).";

// Exportar dados (Configurar guiado, dez/2026): o servidor recusa o pedido INTEIRO se uma coluna pedida não está no catálogo dele
// (`exportar_campo_invalido: <chave>`, P0001, ASCII — a chave é a do catálogo, sem acento; o servidor devolve 'null' se nem isso). A tela traduz aqui:
// o RÓTULO da coluna (achado em qualquer catálogo; chave desconhecida = a própria chave) e o que fazer. A ÚNICA ação que remove a marcação é o botão
// "Desmarcar essa coluna" da prévia (`chaveExportarCampoInvalido` diz qual chave tirar).
const PREFIXO_EXPORTAR_CAMPO_INVALIDO = "exportar_campo_invalido:";
export function textoExportarCampoInvalido(rotuloOuChave: string): string {
  return `A coluna “${rotuloOuChave}” não está disponível agora. Desmarque-a em Configurar e tente de novo.`;
}
const TEXTO_EXPORTAR_CAMPO_INVALIDO_SEM_CHAVE = "Uma coluna marcada não está disponível agora. Desmarque-a em Configurar e tente de novo.";
function ehCampoInvalido(code: string, msg: string): boolean {
  return code === "P0001" && msg.startsWith(PREFIXO_EXPORTAR_CAMPO_INVALIDO);
}
// O RAISE do banco manda `coalesce(v_ruim, 'null')`: a string 'null' = o servidor não soube dizer QUAL coluna. Vale como SEM chave (texto genérico, nada a desmarcar).
function chaveDoCampoInvalido(code: string, msg: string): string | null {
  if (!ehCampoInvalido(code, msg)) return null;
  const chave = msg.slice(PREFIXO_EXPORTAR_CAMPO_INVALIDO.length).trim();
  return chave && chave !== "null" ? chave : null;
}
/** O erro é a recusa de coluna do servidor (`exportar_campo_invalido:`, com ou sem chave)? Erro determinístico: repetir a consulta não adianta. */
export function ehExportarCampoInvalido(e: unknown): boolean {
  return ehCampoInvalido(getCode(e), getMessage(e));
}
/** A chave da coluna que o servidor recusou (`exportar_campo_invalido: <chave>`), ou `null` se o erro é outro OU o servidor não disse qual. */
export function chaveExportarCampoInvalido(e: unknown): string | null {
  return chaveDoCampoInvalido(getCode(e), getMessage(e));
}
function mensagemExportar(code: string, msg: string): string | null {
  if (code === "P0001" && msg.startsWith("exportar_filtro_invalido")) return TEXTO_EXPORTAR_FILTRO_INVALIDO;
  if (ehCampoInvalido(code, msg)) {
    const chave = chaveDoCampoInvalido(code, msg);
    return chave ? textoExportarCampoInvalido(rotuloEmQualquerCatalogo(chave) ?? chave) : TEXTO_EXPORTAR_CAMPO_INVALIDO_SEM_CHAVE;
  }
  return null;
}

// Integração + API: as recusas do banco chegam em ASCII com prefixo (lição P-58/P-59 — 5xx só ASCII); a tela traduz aqui.
function mensagemIntegracao(code: string, msg: string): string | null {
  if (code === "42501" && msg.startsWith("integracao_travado:")) {
    const campo = msg.slice("integracao_travado:".length).trim();
    if (campo === "excluir") {
      return "Produto travado pela Integração (integrável ou integrado). Volte para não integrável na tela Integração antes de excluir.";
    }
    return `Produto travado pela Integração (integrável ou integrado): "${rotuloDoCampoTravado(campo)}" não pode mudar. Volte para não integrável na tela Integração (ou, se já integrado, peça ao super admin para desfazer).`;
  }
  if (code === "42501" && msg.startsWith("integracao_sem_permissao:")) {
    // Fix round 1 T12b (revisão A-I4/B-I7 b): a mensagem genérica derrubava até o CAMPO — com um lote de até 50
    // produtos sujos, "você não tem permissão para editar este campo" sem dizer QUAL campo é inútil pra achar a
    // célula certa. Mesmo helper que `integracao_travado:*` já usa (`rotuloDoCampoTravado`).
    const campo = msg.slice("integracao_sem_permissao:".length).trim();
    return `Você não tem permissão para editar "${rotuloDoCampoTravado(campo)}" (mesma regra do card do produto).`;
  }
  if (code === "42501" && msg.startsWith("integracao_sem_custo:")) return 'Com "Preço de custo" marcado, só integra quem pode ver custos.';
  if (code === "P0409" && msg.startsWith("integracao_mudou:")) {
    return "O produto mudou desde o resumo (outra pessoa editou, integrou ou voltou). Confira o resumo novo e confirme de novo.";
  }
  if (code === "P0409" && msg.startsWith("keywords_mudou:")) {
    // Fix round 2 T12b (minor m6): "O texto foi recarregado" ficou falso pro caminho corrigido de
    // `KeywordsDialog.tsx` — o texto DIGITADO nunca é tocado; só o valor de referência (`base`) atualiza por
    // baixo. Esta função é um FALLBACK genérico (usado por qualquer chamador que deixe um erro cru chegar aqui,
    // não só o diálogo — que já trata o P0409 localmente e nunca cai neste `return`); o texto agora descreve o
    // que de fato acontece, sem prometer um recarregamento visível.
    return "Outra pessoa mudou as Keywords da loja enquanto você editava. Confira o valor mais recente e salve de novo.";
  }
  return null;
}

// "Tamanho em" nos cards (20261014100000): `tamanho_tipo invalido: use letra ou numero` (P0001, ASCII) vem de
// _salvar_produto_acabado/importado_core, _salvar_plan_tecido_core e _plan_tecido_criar_card_core.
const PREFIXO_TAMANHO_INVALIDO = "tamanho_tipo invalido:";
const PREFIXO_NCM_INVALIDO = "ncm_invalido:";
export const TEXTO_TAMANHO_INVALIDO = 'O "Tamanho em" precisa ser Letra ou Número.';

// P-207 A (L8, 20261028200000): `_salvar_produto_importado_core` e `_salvar_oc_importado_core` recusam (P0001, ASCII)
// etapa de MERCADORIA com % > 0 e cotação 0 quando a compra tem valor — a tela recusa antes; isto cobre aba com JS
// antigo / outro caminho de gravação.
const PREFIXO_ETAPA_SEM_COTACAO = "Informe a cotacao da etapa de mercadoria";
export const TEXTO_ETAPA_SEM_COTACAO =
  "Há etapa de mercadoria com percentual e sem cotação — informe a cotação da etapa (a de referência é o padrão).";

// Preço anterior e Título por versão (20261018100000): recusas P0001 em ASCII com prefixo → texto PT.
// `versao_congelar: <SQLSTATE>` = a exclusão INTEIRA foi desfeita (falha fechada do congelamento — P-154 A);
// `versao_anterior: limite` / `versoes_integradas: limite` = teto de 500 ids das RPCs de leitura.
export const TEXTO_VERSAO_CONGELAR =
  "Não foi possível guardar o preço/título automático das outras versões — nada foi excluído. Tente excluir de novo.";
export const TEXTO_VERSAO_LIMITE = "Muitos produtos de uma vez (máximo 500). Filtre a lista e tente de novo.";
function mensagemVersao(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  if (msg.startsWith("versao_congelar:")) return TEXTO_VERSAO_CONGELAR;
  if (msg.startsWith("versao_anterior: limite") || msg.startsWith("versoes_integradas: limite")) return TEXTO_VERSAO_LIMITE;
  return null;
}

// Config da Loja colaborativa (RPC `salvar_config_loja`): recusas P0409 em ASCII com prefixo (regra "RAISE 5xx só
// ASCII"). A tela trata as duas no próprio onError (com os rótulos das colunas); isto é o FALLBACK genérico.
function mensagemConfigLoja(code: string, msg: string): string | null {
  if (code === "P0409" && msg.startsWith("conflito_versao: config_loja")) {
    return "Outra pessoa salvou a Configuração da Loja agora há pouco. Confira os itens em destaque e salve de novo.";
  }
  if (code === "P0409" && msg.startsWith("chave_kanban_mudou:")) return MENSAGEM_CHAVE_KANBAN_MUDOU;
  return null;
}

// Corvo (fase 2): site novo + banco ainda sem a 460000 — o `salvar_config_loja` antigo recusa as 2 colunas do "pode ir para" com `O campo "<coluna>" não pode ser salvo pela
// Configuração da Loja.` (P0001, já em PT, mas com o nome técnico da coluna). Só estas 2 colunas ganham o texto claro (outro campo segue passando direto); NADA foi gravado.
const RE_TRANSICOES_BANCO_VELHO = /^O campo "(?:revenda_)?kanban_transicoes" não pode ser salvo pela Configuração da Loja\.$/;
export const TEXTO_TRANSICOES_BANCO_VELHO =
  'O "pode ir para" das colunas ainda não está liberado no servidor. Nada foi gravado. Desfaça a marcação para salvar o resto da Configuração, ou tente de novo daqui a pouco.';

// F6 Fluxo 2 — recusa do Enviar à Explosão por requisito CONFIGURÁVEL da loja (P0001, prefixo ASCII +
// keys do catálogo separadas por vírgula). Traduz as keys para os rótulos PT das condições.
export function mensagemExplosao(code: string, msg: string): string | null {
  if (code === "P0001" && msg.startsWith("explosao_requisito_faltando:")) {
    const keys = msg.slice("explosao_requisito_faltando:".length).trim().split(",").map((k) => k.trim()).filter(Boolean);
    const labels = keys.map((k) => CONDICAO_BY_KEY.get(k)?.label ?? k);
    return `Para enviar à Explosão, falta: ${labels.join(", ")}.`;
  }
  // Conferência do "a separar/a enviar" (loss-geral T15; migrations 420000/430000, ASCII, P0001). Os 3 prefixos ficam ANTES do ramo "P0001 = já vem em PT".
  if (code === "P0001" && msg.startsWith(PREFIXO_EXPLOSAO_SEM_CONFERENCIA)) {
    const c = contagensExplosao(msg);
    return textoExplosaoSemConferencia(c?.aviamentos ?? 0, c?.insumos ?? 0);
  }
  if (code === "P0001" && msg.startsWith(PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO)) {
    const c = contagensExplosao(msg);
    return textoExplosaoEsvaziarEnviado(c?.aviamentos ?? 0, c?.insumos ?? 0);
  }
  if (code === "P0001" && msg.startsWith(PREFIXO_EXPLOSAO_VERSAO_ANTIGA)) return TEXTO_EXPLOSAO_VERSAO_ANTIGA;
  // Salvar a Explosão de produto JÁ enviado (Deploy B, migration 700000): casa pelo NOME da recusa, com ou sem texto depois dele.
  if (code === "P0001" && recusaDeExplosao(msg, PREFIXO_EXPLOSAO_MUDA_BAIXA)) return TEXTO_EXPLOSAO_MUDA_BAIXA;
  if (code === "P0001" && recusaDeExplosao(msg, PREFIXO_EXPLOSAO_REV_OBRIGATORIA)) return TEXTO_EXPLOSAO_REV_OBRIGATORIA;
  if (code === "P0001" && recusaDeExplosao(msg, PREFIXO_EXPLOSAO_USE_SALVAR)) return TEXTO_EXPLOSAO_USE_SALVAR;
  // O registro da Auditoria é CRÍTICO nas ações de baixa (migration 700000 → `_audit_acao`): se ele falha, a baixa não muda e o Salvar inteiro volta. ASCII, P0001, com o nome da tabela depois dos dois-pontos.
  if (code === "P0001" && recusaDeExplosao(msg, PREFIXO_AUDITORIA_OBRIGATORIA)) return TEXTO_AUDITORIA_OBRIGATORIA;
  if (code === "P0001" && recusaDeExplosao(msg, PREFIXO_AUDITORIA_SEM_AUTOR)) return TEXTO_AUDITORIA_SEM_AUTOR;
  return null;
}

// ── Salvar a Explosão depois de enviada (Deploy B, plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1/D4/D8) ────────────────────
//   `explosao_muda_baixa: …`      — Salvar SEM confirmar (`_enviar = false`) de produto JÁ enviado que mudaria a baixa de estoque (aba velha, ou outra pessoa mexeu antes). Nada grava.
//   `explosao_rev_obrigatoria: …` — produto já enviado salvo SEM informar a versão da tela (`_rev_base` nulo). Nada grava.
//   `explosao_use_salvar: …`      — as 3 funções estreitas antigas (`salvar_explosao_metragem`, `…_aviamento_separar`, `…_etiqueta_enviar`) em produto já enviado. Nada grava.
// ASCII, P0001. O nome vale sem os dois-pontos e sem o texto que vem depois (a Task 1 ainda pode mudá-lo); um nome mais comprido NÃO casa.
export const PREFIXO_EXPLOSAO_MUDA_BAIXA = "explosao_muda_baixa";
export const PREFIXO_EXPLOSAO_REV_OBRIGATORIA = "explosao_rev_obrigatoria";
export const PREFIXO_EXPLOSAO_USE_SALVAR = "explosao_use_salvar";
export const TEXTO_EXPLOSAO_MUDA_BAIXA = "Esta Explosão já foi enviada e a mudança altera a baixa de estoque. Salve de novo para confirmar.";
export const TEXTO_EXPLOSAO_REV_OBRIGATORIA = "Esta tela está desatualizada e não dá para saber se outra pessoa mexeu na Explosão. Recarregue a página e salve de novo.";
export const TEXTO_EXPLOSAO_USE_SALVAR = "Esta Explosão já foi enviada. Para mudar quantidades, use o botão Salvar da tela da Explosão.";
/** A conexão caiu DEPOIS de a pessoa confirmar o "Salvar e mudar a baixa": o pedido pode ter chegado e gravado (a resposta é que se perdeu). Não repetir às cegas. */
export const TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA = "A conexão caiu na hora de salvar e a mudança pode ter sido salva. Recarregue a página e confira os números da Explosão antes de tentar de novo.";
export const PREFIXO_AUDITORIA_OBRIGATORIA = "auditoria_obrigatoria";
export const PREFIXO_AUDITORIA_SEM_AUTOR = "auditoria_sem_autor";
export const TEXTO_AUDITORIA_OBRIGATORIA = "Esta ação não foi feita porque não foi possível registrá-la na Auditoria. Tente de novo; se continuar, avise o suporte.";
export const TEXTO_AUDITORIA_SEM_AUTOR = "Esta ação não foi feita porque o sistema não soube quem a fez. Saia e entre de novo no sistema e tente outra vez.";
function recusaDeExplosao(msg: string, nome: string): boolean {
  return msg.startsWith(nome) && !/[A-Za-z0-9_]/.test(msg.charAt(nome.length));
}

// ── Conferência do "a separar/a enviar" da Explosão (loss-geral T15) ──────────────────────────────────────────────────────────────────────────
//   `explosao_sem_conferencia: aviamentos=N insumos=M`   — Enviar com linha vazia (qualquer origem). DETAIL = {"aviamentos":[{aviamento_id,variante_aviamento_id}],"insumos":[id]}.
//   `explosao_esvaziar_enviado: aviamentos=N insumos=M`  — Salvar de card JÁ enviado que trocou um número conferido por vazio (0 passa). DETAIL no mesmo formato.
//   `explosao_versao_antiga: …`                          — aba velha (sem `fmt`) mandando número para linha vazia.
// O DETAIL chega em `e.details` (PostgREST) como ids: a tela os troca pelos nomes das linhas (`detalheExplosao` + os rótulos de `explosao-conferencia`).
export const PREFIXO_EXPLOSAO_SEM_CONFERENCIA = "explosao_sem_conferencia:";
export const PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO = "explosao_esvaziar_enviado:";
export const PREFIXO_EXPLOSAO_VERSAO_ANTIGA = "explosao_versao_antiga:";
export const TEXTO_EXPLOSAO_VERSAO_ANTIGA = "Esta tela está desatualizada. Recarregue a página para conferir as quantidades.";

/** `aviamentos=N insumos=M` da mensagem; `null` se não tiver esse formato. */
export function contagensExplosao(msg: string): { aviamentos: number; insumos: number } | null {
  const m = /aviamentos=(\d+)\s+insumos=(\d+)/.exec(msg);
  return m ? { aviamentos: Number(m[1]), insumos: Number(m[2]) } : null;
}

/** "2 aviamentos e 1 insumo" / "1 aviamento" / "3 insumos" (só o que for maior que 0). */
function partesContagem(aviamentos: number, insumos: number): string {
  const partes: string[] = [];
  if (aviamentos > 0) partes.push(`${aviamentos} ${aviamentos === 1 ? "aviamento" : "aviamentos"}`);
  if (insumos > 0) partes.push(`${insumos} ${insumos === 1 ? "insumo" : "insumos"}`);
  return partes.join(" e ");
}

export function textoExplosaoSemConferencia(aviamentos: number, insumos: number): string {
  const total = aviamentos + insumos;
  const como = "Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.";
  if (total === 0) return `Há linhas sem conferência. ${como}`;
  return `${total === 1 ? "Falta" : "Faltam"} conferir ${partesContagem(aviamentos, insumos)}. ${como}`;
}

/** `linhas` = os nomes das linhas que ficariam em branco (a tela resolve os ids do DETAIL); sem eles, a contagem. Acima de 8 nomes, "e mais N". */
export function textoExplosaoEsvaziarEnviado(aviamentos: number, insumos: number, linhas?: ReadonlyArray<string>): string {
  let quais = partesContagem(aviamentos, insumos);
  if (linhas && linhas.length > 0) {
    const vistas = linhas.slice(0, 8);
    quais = [...vistas, ...(linhas.length > 8 ? [`e mais ${linhas.length - 8}`] : [])].join("; ");
  }
  const parenteses = quais ? ` (${quais})` : "";
  return `Esta Explosão já foi enviada: uma quantidade conferida não pode voltar a ficar em branco${parenteses}. Digite a quantidade (0 = não vai) e salve de novo.`;
}

/** O DETAIL (`e.details`) em listas de ids. Tolerante: ausente, texto que não é JSON ou formato diferente = listas vazias; item malformado é descartado. Nunca lança. */
export function detalheExplosao(details: unknown): { aviamentos: { aviamento_id: string; variante_aviamento_id: string | null }[]; insumos: string[] } {
  const vazio = { aviamentos: [] as { aviamento_id: string; variante_aviamento_id: string | null }[], insumos: [] as string[] };
  if (typeof details !== "string" || details.trim() === "") return vazio;
  let j: any;
  try {
    j = JSON.parse(details);
  } catch {
    return vazio;
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return vazio;
  const aviamentos = Array.isArray(j.aviamentos)
    ? j.aviamentos
        .filter((a: any) => a && typeof a === "object" && typeof a.aviamento_id === "string" && a.aviamento_id !== "")
        .map((a: any) => ({ aviamento_id: a.aviamento_id as string, variante_aviamento_id: typeof a.variante_aviamento_id === "string" && a.variante_aviamento_id !== "" ? (a.variante_aviamento_id as string) : null }))
    : [];
  const insumos = Array.isArray(j.insumos) ? j.insumos.filter((x: any) => typeof x === "string" && x !== "") : [];
  return { aviamentos, insumos };
}

// Contas certas (blocos A e B, set/2026): as recusas novas chegam em ASCII com prefixo técnico (padrão das mensagens
// novas); a tela mostra o texto PT daqui. P0001 = 400 (acento seria permitido, mas o banco manda o prefixo p/ a tela
// reconhecer). Um texto por prefixo — `MENSAGENS_CONTAS_CERTAS` é exportado p/ os testes.
export const MENSAGENS_CONTAS_CERTAS = {
  parcela_paga: "Esta parcela já está paga — o vencimento de parcela paga não muda.",
  parcela_nao_encontrada: "Esta parcela não existe mais (as parcelas podem ter sido recalculadas). Recarregue a tela.",
  oc_nao_encontrada: "A OC desta parcela não foi encontrada. Recarregue a tela.",
  tipo_oc_sem_regra: "Este tipo de parcela não tem cálculo automático de vencimento.",
  parcela_fora_do_prazo:
    "Esta parcela saiu do prazo atual do serviço (o prazo mudou). Recarregue a tela antes de pagar.",
  parcela_servico_outra_loja: "Esta parcela não pertence à loja do serviço — não foi possível registrar o pagamento.",
  servico_nao_encontrado: "O serviço desta parcela não foi encontrado nesta loja. Recarregue a tela.",
  servico_sem_data_base:
    "O serviço está sem data de entrega nem de envio — não há base para calcular o vencimento. Preencha uma delas e tente de novo.",
  sem_permissao_financeiro: "Você não tem permissão para editar o Financeiro.",
  modulo_financeiro_desligado: "O módulo Financeiro não está habilitado para esta loja.",
  sem_permissao_financeiro_servicos: "Você não tem permissão para editar os Serviços do Financeiro.",
} as const;
function mensagemContasCertas(code: string, msg: string): string | null {
  if (code === "P0001") {
    for (const prefixo of ["parcela_paga", "parcela_nao_encontrada", "oc_nao_encontrada", "tipo_oc_sem_regra",
      "parcela_fora_do_prazo", "parcela_servico_outra_loja", "servico_nao_encontrado",
      "servico_sem_data_base"] as const) {
      if (msg.startsWith(prefixo + ":")) return MENSAGENS_CONTAS_CERTAS[prefixo];
    }
  }
  if (code === "42501") {
    if (msg === "Sem permissao para editar o Financeiro") return MENSAGENS_CONTAS_CERTAS.sem_permissao_financeiro;
    if (msg === "Sem permissao para editar os Servicos do Financeiro") return MENSAGENS_CONTAS_CERTAS.sem_permissao_financeiro_servicos;
    if (msg === "Modulo financeiro nao habilitado para esta loja") return MENSAGENS_CONTAS_CERTAS.modulo_financeiro_desligado;
    if (msg === "Nao autenticado") return TEXTO_SESSAO_EXPIRADA;
  }
  return null;
}

// Leves L3 (kanban #18, R14 msg reprovado): recusas P0001 em ASCII com prefixo (padrão das mensagens novas) → texto PT.
//   `reprovado_explosao:`      — _enviar_modelo_para_cad_core: card em Reprovado (chave do kanban ligada, P-190 A).
//   `card_reprovado_pcp:`      — salvar_explosao / baixar_estoque_tecido_corte: card em Reprovado no Enviar/Reenviar para PCP (Deploy E, Task 6C).
//   `ref_formato_sem_numero:`  — salvar_config_loja: Formato da REF com partes e sem a parte "Número sequencial".
//   `ref_sigla_com_digito: X`  — salvar_config_loja: sigla de grupo/categoria/subcategoria com número.
export const TEXTO_REPROVADO_EXPLOSAO = "Card reprovado não vai à Explosão.";
// Deploy E, Task 6C: `salvar_explosao`/`baixar_estoque_tecido_corte` recusam o Enviar/Reenviar para PCP de card em Reprovado (Desenvolvimento OU Planejamento).
//   `card_reprovado_pcp: <card>` — o texto começa com o que o dono pediu ("Card está em Reprovado"); o id do card não vai para a tela.
export const TEXTO_REPROVADO_PCP = "Card está em Reprovado. Tire o card de Reprovado antes de enviar ao PCP.";
// Leves L3 fix round 1 (M2): `salvar_config_loja` recusa a etapa da REF junto com o Kanban (a tela pré-checa: ref-revelar.ts).
export const PREFIXO_REF_ETAPA_COM_KANBAN = "ref_etapa_com_kanban:";
export const TEXTO_REF_ETAPA_COM_KANBAN =
  "Salve a etapa da REF e o Kanban em dois passos: primeiro as mudanças do Kanban, depois a etapa de revelar a REF.";
export function mensagemLevesL3(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  if (msg.startsWith("reprovado_explosao:")) return TEXTO_REPROVADO_EXPLOSAO;
  if (msg.startsWith("card_reprovado_pcp:")) return TEXTO_REPROVADO_PCP; // Task 6C
  if (msg.startsWith("ref_formato_sem_numero:")) return TEXTO_REF_FORMATO_SEM_NUMERO;
  if (msg.startsWith(PREFIXO_REF_ETAPA_COM_KANBAN)) return TEXTO_REF_ETAPA_COM_KANBAN; // fix round 1 (M2)
  if (msg.startsWith("ref_sigla_com_digito:")) return textoRefSiglaComDigito(msg.slice("ref_sigla_com_digito:".length).trim());
  return null;
}

// Campos obrigatórios em 2 níveis (Deploy E, item a; migrations 993000..998000): recusas P0001 em ASCII (e 1 de 42501) → texto PT. Roda ANTES do ramo "P0001 = já em PT"
// (senão o ASCII cru chegaria à tela). Os nomes valem inteiros (com ":" ou sem nada depois) — nome mais comprido NÃO casa.
//   · `obrigatorios_faltando[_envio|_mover]: <card>=<chave>,…;…;+N` — faltam campos obrigatórios (gravar / enviar à Explosão / mover); `faltasDoErro` (obrigatorios/erro.ts) entrega os cards e campos para o aviso da tela.
//   · as 7 portas de criação (`*_inicial_*`), `obrig_criar_enviado`, `obrigatorios_id_alterado`, `massa_*`, `obrigatorios_config_invalida`, `obrigatorios_campo_desconhecido`, `obrigatorios_so_super_admin` (42501).
export const TEXTO_CARD_JA_TINHA_DADOS = "Este card já tinha dados gravados. Recarregue a página e tente de novo.";
export const TEXTO_OBRIG_CRIAR_ENVIADO = "Um card não pode ser criado já enviado à Explosão. Crie o card e envie pelo botão.";
export const TEXTO_OBRIG_ID_ALTERADO = "Uma linha do card não pode trocar de identificador. Nada foi gravado. Recarregue a página e tente de novo.";
export const TEXTO_MASSA_CAMPO_INVALIDO = "Um dos campos escolhidos não pode ser alterado em massa.";
export const TEXTO_MASSA_INDISPONIVEL = "A edição em massa está indisponível no momento.";
export const TEXTO_MASSA_VALOR_INVALIDO = "Um dos valores escolhidos não pode ser gravado em massa. Recarregue a página e tente de novo.";
export const TEXTO_MASSA_FORMA_INVALIDA = "A edição em massa foi montada de um jeito que o sistema não entende. Recarregue a página e tente de novo.";
export const TEXTO_OBRIG_CONFIG_INVALIDA = "A configuração dos campos obrigatórios está inválida. Recarregue a página e tente de novo.";
export const TEXTO_OBRIG_CAMPO_DESCONHECIDO = "Um dos campos escolhidos não existe mais na lista. Recarregue a página.";
export const TEXTO_OBRIG_SO_SUPER_ADMIN = "Só o super admin altera a lista de campos obrigatórios da loja.";
const NOMES_PORTAS_INICIAIS = new Set([
  "grade_inicial_ja_existe", "mo_inicial_ja_existe", "card_inicial_ja_existe", "card_inicial_so_bom", "card_inicial_exige_bom", "card_inicial_so_fabricado", "porta_inicial_indisponivel",
]);
/** O nome da recusa: o começo do texto até o 1º ":" ou espaço (o banco manda `nome` ou `nome: detalhe`). */
function nomeDaRecusa(msg: string): string {
  const m = /^\s*([A-Za-z0-9_]+)/.exec(msg);
  return m ? m[1] : "";
}
/**
 * `gesto`: de onde a pessoa chegou na recusa. "mover" (o padrão) = o arraste e o "Mover para…" — "Para sair desta etapa". "continuar" = um gesto que NÃO move (religar a Ordem de Criação,
 * tirar o card do Reprovado no Plan. Tecido, o Salvar do Sheet que troca a origem): o banco julga a posição no commit e recusa com o MESMO `obrigatorios_faltando_mover`, mas a pessoa não está
 * saindo de etapa nenhuma. Só o texto muda: os campos são os mesmos e `faltasDoErro` não se mexe. Os outros tipos (salvar/envio) ignoram o `gesto`.
 */
export type GestoObrig = "mover" | "continuar";
/** Onde preencher as cores (a falta vem sem a origem do card). */
export const TEXTO_DICA_CORES = "Cor base e Cor apelido: preencha no cadastro do tecido (produto fabricado) ou nas variantes do produto (produto comprado).";
export function mensagemObrigatorios(code: string, msg: string, gesto: GestoObrig = "mover"): string | null {
  if (code === "42501") return nomeDaRecusa(msg) === "obrigatorios_so_super_admin" ? TEXTO_OBRIG_SO_SUPER_ADMIN : null;
  if (code !== "P0001") return null;
  const faltas = faltasDaMensagem(msg);
  if (faltas) {
    const cards = Object.keys(faltas.porCard);
    const total = cards.length + faltas.aMais;
    const campos = rotulosDasFaltas(cards.flatMap((c) => faltas.porCard[c]));
    // O erro do banco não traz a origem do card: a dica das cores é genérica (interno = cadastro do tecido; comprado = variantes do produto)
    const chavesFaltas = cards.flatMap((c) => faltas.porCard[c]);
    const dica = chavesFaltas.includes("cor_base_definida") || chavesFaltas.includes("cor_apelido_definida") ? ` ${TEXTO_DICA_CORES}` : "";
    if (faltas.tipo === "salvar") {
      if (total >= 2) return `${total} cards estão com campos obrigatórios vazios. Nada foi alterado.`;
      return campos.length ? `Para salvar nesta etapa, preencha: ${campos.join(", ")}.${dica}` : "Há campos obrigatórios vazios. Nada foi alterado.";
    }
    if (faltas.tipo === "envio") return campos.length ? `Para enviar, preencha: ${campos.join(", ")}.${dica}` : "Há campos obrigatórios vazios. Nada foi enviado.";
    if (gesto === "continuar") {
      // Não é um mover: nada de "sair desta etapa" nem de "Nada foi movido" (o gesto foi recusado inteiro, nada foi alterado). Vários cards num gesto assim não existem hoje; o texto geral cobre.
      if (total >= 2) return `${total} cards estão com campos obrigatórios vazios. Nada foi alterado.`;
      return campos.length ? `Para continuar, preencha: ${campos.join(", ")}.${dica}` : "Há campos obrigatórios vazios. Nada foi alterado.";
    }
    if (total >= 2) return `${total} cards não podem avançar: há campos obrigatórios vazios. Nada foi movido.`;
    return campos.length ? `Para sair desta etapa, preencha: ${campos.join(", ")}.${dica}` : "Há campos obrigatórios vazios. Nada foi movido.";
  }
  const nome = nomeDaRecusa(msg);
  if (NOMES_PORTAS_INICIAIS.has(nome)) return TEXTO_CARD_JA_TINHA_DADOS;
  switch (nome) {
    case "obrig_criar_enviado": return TEXTO_OBRIG_CRIAR_ENVIADO;
    case "obrigatorios_id_alterado": return TEXTO_OBRIG_ID_ALTERADO;
    case "massa_campo_invalido": return TEXTO_MASSA_CAMPO_INVALIDO;
    case "massa_indisponivel": return TEXTO_MASSA_INDISPONIVEL;
    case "massa_valor_invalido": return TEXTO_MASSA_VALOR_INVALIDO;
    case "massa_grupos_invalidos":
    case "massa_grupo_invalido": return TEXTO_MASSA_FORMA_INVALIDA;
    case "obrigatorios_config_invalida": return TEXTO_OBRIG_CONFIG_INVALIDA;
    case "obrigatorios_campo_desconhecido": return TEXTO_OBRIG_CAMPO_DESCONHECIDO;
    case "nasce_dev_config_invalida": return "Configuração inválida para nascer no Desenvolvimento. Recarregue a página e tente novamente.";
    default: return null;
  }
}
export const TEXTO_MASSA_AO_MESMO_TEMPO = "Outra pessoa estava alterando os mesmos cards. Tente de novo.";
export const TEXTO_MASSA_DEMOROU = "A operação demorou demais. Tente com menos cards.";
/**
 * O erro do Editar em massa que pede o contexto da tela (molde `textoErroSalvarCard`): deadlock (40P01, 2 pessoas mexendo nos mesmos cards) e tempo esgotado (57014, cards demais).
 * Os textos GERAIS de 40P01 e 57014 (`POR_CODIGO`) falam de "salvar este produto" e continuam como são para as outras telas. Qualquer outro erro → null (a tela cai no `mensagemErro`).
 */
export function textoErroEditarEmMassa(e: unknown): string | null {
  if (e instanceof RecusaEsperadaError) return null;
  const code = getCode(e);
  if (code === "40P01") return TEXTO_MASSA_AO_MESMO_TEMPO;
  if (code === "57014") return TEXTO_MASSA_DEMOROU;
  return null;
}

// Trava DURA (Deploy E, Task 10 parte III): Lista tipo Excel e grade do comprado (R2) e Importar "complementar" (R7). Ali não vale a regra 3 ("salva quem só mexe em
// obrigatórios, mesmo que não todos"): a gravação só passa se NENHUM exigido ficar vazio. O texto é o geral de `mensagemObrigatorios` + a saída de cada tela.
// Nada de prévia no cliente: o banco decide e a tela só traduz. Só a recusa de GRAVAR (`obrigatorios_faltando`, P0001): envio e mover nunca saem destas telas.
export const TEXTO_OBRIG_LISTA_DE_UMA_VEZ = "Nesta lista é preciso preencher todos de uma vez; para preencher aos poucos, abra o card.";
export const TEXTO_OBRIG_IMPORTAR_DE_UMA_VEZ = "Na importação é preciso trazer todos de uma vez; para preencher aos poucos, abra o card.";
function textoObrigatoriosTravaDura(e: unknown, saida: string): string | null {
  const faltas = faltasDoErro(e);
  if (!faltas || faltas.tipo !== "salvar") return null;
  const geral = mensagemObrigatorios("P0001", getMessage(e)); // direto (não `mensagemErro`): recusa esperada não vai para o console do dev
  return geral ? `${geral} ${saida}` : null;
}
/** Lista tipo Excel e grade do comprado: o texto da recusa de obrigatório + "Nesta lista é preciso preencher todos de uma vez…". Outro erro → null. */
export function textoRecusaObrigatoriosNaLista(e: unknown): string | null {
  return textoObrigatoriosTravaDura(e, TEXTO_OBRIG_LISTA_DE_UMA_VEZ);
}
/** Importar dados (linha recusada): o texto da recusa de obrigatório + "Na importação é preciso trazer todos de uma vez…". Outro erro → null. */
export function textoRecusaObrigatoriosNoImportar(e: unknown): string | null {
  return textoObrigatoriosTravaDura(e, TEXTO_OBRIG_IMPORTAR_DE_UMA_VEZ);
}

// Integração (R7): o Salvar manda o lote inteiro (até 50 produtos) numa chamada só, tudo ou nada. A recusa lista os produtos pelo nome (os ids do erro cruzados com as linhas da
// tela) e o rascunho fica intacto. O deadlock (40P01: a ordem card → produto da `integracao_salvar`, ruling da Task 5B) tem texto próprio e NUNCA cai no caminho de conflito (P0409).
// Os textos gerais de 40P01/P0001 (`POR_CODIGO`, `mensagemObrigatorios`) seguem como são para as outras telas.
export const TEXTO_INTEGRACAO_AO_MESMO_TEMPO = "Outra pessoa estava salvando estes produtos ao mesmo tempo. Tente de novo.";
/** O que a tela da Integração sabe de uma linha sua: o id (`modelo_id`) que o banco manda no erro, o nome (o editado, se houver) e a REF. */
export type LinhaIntegracaoRecusa = { modeloId: string; nome: string | null | undefined; ref?: string | null };
const MAX_PRODUTOS_NA_RECUSA = 5;
const produtosPorExtenso = (n: number) => (n === 1 ? "1 produto" : `${n} produtos`);
/**
 * O erro do Salvar da Integração que pede o contexto da tela (molde `textoErroEditarEmMassa`): a recusa de obrigatório (lista nome/REF → campos) e o 40P01.
 * Qualquer outro erro → null (a tela cai no `mensagemErro`). Nunca mostra id cru: o que não está nas linhas da tela vira "Outro produto".
 */
export function textoErroSalvarIntegracao(e: unknown, linhas: readonly LinhaIntegracaoRecusa[]): string | null {
  if (getCode(e) === "40P01") return TEXTO_INTEGRACAO_AO_MESMO_TEMPO;
  const faltas = faltasDoErro(e);
  if (!faltas || faltas.tipo !== "salvar") return null;
  const porId = new Map(linhas.map((l) => [l.modeloId, l]));
  const ids = Object.keys(faltas.porCard);
  const total = ids.length + faltas.aMais;
  const itens = ids.slice(0, MAX_PRODUTOS_NA_RECUSA).map((id) => {
    const l = porId.get(id);
    const campos = rotulosDasFaltas(faltas.porCard[id]).join(", ");
    if (!l) return campos ? `Outro produto: ${campos}` : "Outro produto";
    const nome = (l.nome ?? "").trim() || "(sem nome)";
    const ref = (l.ref ?? "").trim();
    const quem = ref ? `${nome} (${ref})` : nome;
    return campos ? `${quem}: ${campos}` : quem;
  });
  const resto = total - itens.length;
  const cabecalho = `${total === 1 ? "1 produto está" : `${total} produtos estão`} com campos obrigatórios vazios. Nada foi alterado.`;
  const lista = itens.length > 0 ? ` ${itens.join("; ")}.` : "";
  return `${cabecalho}${lista}${resto > 0 ? ` E mais ${produtosPorExtenso(resto)}.` : ""}`;
}

// Salvar único do Planejamento (`salvar_card_planejamento`, 20261108100000): recusas P0001 em ASCII com prefixo → texto PT. São erros de
// versão/código (tela e banco fora de sincronia), não de uso normal: `header_campo_invalido: <colunas>` (o cabeçalho levou coluna fora da
// lista fechada do servidor) e `bom_invalido: …` (o BOM não veio como tecidos/aviamentos/grades em listas). O servidor recusa ANTES de gravar.
export const TEXTO_HEADER_CAMPO_INVALIDO = "O cabeçalho do card tem um campo que o servidor não reconhece. Recarregue a página e tente de novo.";
export const TEXTO_BOM_INVALIDO = "Os dados de Tecidos e BOM do card estão em um formato inválido. Recarregue a página e tente de novo.";
// `lacrado_invalido: esperado true ou false` (20261230110000, Status/Lacrado/Molde): o Lacrado do cabeçalho não veio como booleano (a coluna é NOT NULL).
// A tela só manda Sim/Não — é rede de segurança de payload torto/aba antiga; o servidor recusa ANTES de gravar.
export const TEXTO_LACRADO_INVALIDO = "O campo Lacrado do card veio em um formato inválido (use Sim ou Não). Recarregue a página e tente de novo.";
export function mensagemSalvarCard(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  if (msg.startsWith("header_campo_invalido:")) return TEXTO_HEADER_CAMPO_INVALIDO;
  if (msg.startsWith("lacrado_invalido:")) return TEXTO_LACRADO_INVALIDO;
  if (msg.startsWith("bom_invalido:")) return TEXTO_BOM_INVALIDO;
  return null;
}

// Preço do card COMPRADO na mesma transação do Salvar do Sheet (`salvar_card_comprado_com_preco`, 20261231998900; Deploy E, Task 9B): recusas ASCII da função nova → texto PT.
// O que a tela monta nunca as provoca (são rede de segurança de versão/payload torto), exceto `card_sem_produto_comprado` (o card comprado ainda sem o cadastro do Produto) e `preco_invalido: markup…` (importado). O banco
// recusa a chamada INTEIRA (tudo ou nada): quem mostra o texto é o toast do Salvar, que já diz "nada foi gravado".
export const TEXTO_CARD_SEM_PRODUTO_COMPRADO = "O preço não pôde ser salvo porque este card ainda não tem o cadastro do Produto Acabado ou do Produto Importado (ele nasce ao salvar o card, com a categoria preenchida). Salve primeiro sem o preço e depois digite o preço.";
export const TEXTO_PRECO_MARKUP_NO_IMPORTADO = "O Produto Importado não tem markup — o preço dele é fixo. Digite o preço de venda ou de atacado, ou ajuste o markup na tela do Produto Importado.";
export const TEXTO_PRECO_FORMATO_INVALIDO = "O preço foi enviado em um formato que o servidor não reconhece. Recarregue a página e tente de novo.";
// Super admin com a loja ativa DIFERENTE da do card: o núcleo aceita (é super admin), mas os gravadores de preço só enxergam o produto da loja ativa (`Produto não encontrado`). Recusa clara em vez do texto seco do banco.
// 40P01 pela via do preço (a função única é a vítima do deadlock card × produto): nada foi gravado, é só salvar de novo. Texto do arquivo da tarefa; as outras vias de 40P01 do Salvar seguem com o da Ruling 30.
export const TEXTO_CARD_SALVO_AO_MESMO_TEMPO = "Outra pessoa estava salvando este card ao mesmo tempo. Tente de novo.";
export const TEXTO_TROQUE_A_LOJA_PARA_O_PRECO = "Troque a loja ativa para a loja deste card para salvar o preço.";
export function mensagemPrecoComprado(code: string, msg: string): string | null {
  if (code === "P0001") {
    if (msg.startsWith("card_sem_produto_comprado")) return TEXTO_CARD_SEM_PRODUTO_COMPRADO;
    if (msg.startsWith("preco_invalido: markup nao se aplica ao produto importado")) return TEXTO_PRECO_MARKUP_NO_IMPORTADO;
    // as 4 formas: `esperado um objeto`, `chave desconhecida (x)`, `<chave> deve ser verdadeiro ou falso`, `<chave> deve ser numero ou nulo`
    if (msg.startsWith("preco_invalido:")) return TEXTO_PRECO_FORMATO_INVALIDO;
    // login da função nova (ASCII; o código padrão do RAISE é P0001): a mesma frase da sessão expirada dos outros pontos
    if (msg === "Nao autenticado") return TEXTO_SESSAO_EXPIRADA;
  }
  return null;
}

// OC de Aviamento (release L9, `_salvar_oc_aviamento_core`): recusas P0001 em ASCII com prefixo → texto PT.
// `oc_aviamento_cor_obrigatoria: <aviamento>` (P-208 A: 2+ cores exigem a cor no item novo/editado) e
// `oc_aviamento_preco_invalido:` (P-206 A: preço da compra negativo). O nome vem em ASCII (acento vira "?") — só é mostrado
// quando não perdeu letra.
export const TEXTO_OC_AVIAMENTO_PRECO_INVALIDO = "O preço do aviamento não pode ser negativo.";
export function textoOcAviamentoCorObrigatoria(nome?: string): string {
  const n = (nome ?? "").trim();
  const quem = n && !n.includes("?") ? ` "${n}"` : "";
  return `Escolha a cor do aviamento${quem}: ele tem 2 ou mais cores cadastradas e a cor é obrigatória no item novo ou editado.`;
}
function mensagemOcAviamento(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  if (msg.startsWith("oc_aviamento_cor_obrigatoria:")) {
    return textoOcAviamentoCorObrigatoria(msg.slice("oc_aviamento_cor_obrigatoria:".length));
  }
  if (msg.startsWith("oc_aviamento_preco_invalido:")) return TEXTO_OC_AVIAMENTO_PRECO_INVALIDO;
  return null;
}

// Reforço de segurança S1 (out/2026, migrations 20261031100000..150000): recusas novas do banco em ASCII com prefixo (regra
// "RAISE só ASCII") → texto PT. 42501 = sem permissão (403); P0001 = regra de negócio (400).
export const MENSAGENS_SEG_S1 = {
  usuario_proprio: "Você não pode alterar o seu próprio papel, status ou e-mail. Peça ao administrador da loja.",
  explosao_protegida:
    "O envio à Explosão só muda pelos botões \"Enviar à Explosão\" e \"Voltar ao Desenvolvimento\". Recarregue o card e tente de novo.",
  ordem_com_explosao: "Este card já foi enviado à Explosão — a Ordem de Criação não pode ser cancelada.",
  cad_sem_ordem: "Envie a Ordem de Criação antes de gravar o CAD.",
  preco_comprado_derivado:
    "O preço de venda do produto comprado vem do markup ou do preço fixo do produto — edite por lá.",
  preco_anterior_sem_permissao: "Você não tem permissão para editar o Preço anterior (a mesma do preço de venda).",
  modulo_producao_desligado: "O módulo Produção não está habilitado para esta loja.",
  sem_permissao_cq: "Você não tem permissão para editar o Controle de Qualidade.",
  cad_nao_encontrado: "CAD não encontrado nesta loja. Recarregue a tela.",
} as const;
export function mensagemSegS1(code: string, msg: string): string | null {
  if (code === "42501") {
    for (const prefixo of ["usuario_proprio", "explosao_protegida", "preco_comprado_derivado", "preco_anterior_sem_permissao",
      "modulo_producao_desligado", "sem_permissao_cq"] as const) {
      if (msg.startsWith(prefixo + ":")) return MENSAGENS_SEG_S1[prefixo];
    }
    if (msg.startsWith("nao_autenticado:")) return TEXTO_SESSAO_EXPIRADA;
  }
  if (code === "P0001") {
    for (const prefixo of ["ordem_com_explosao", "cad_sem_ordem", "cad_nao_encontrado"] as const) {
      if (msg.startsWith(prefixo + ":")) return MENSAGENS_SEG_S1[prefixo];
    }
  }
  return null;
}

// Reforço de segurança S2 (out/2026, migrations 20261031200000..220000): Financeiro por aba NO SERVIDOR (P-232 = D3 A) e o
// módulo Financeiro nas RPCs (C6) — recusas 42501 ASCII com prefixo → texto PT.
export const MENSAGENS_SEG_S2 = {
  financeiro_sem_permissao:
    "Você não tem permissão para editar parcelas de OC (Financeiro › OCs ou Calendário). Peça ao administrador da loja.",
  financeiro_servicos_sem_permissao:
    "Você não tem permissão para editar parcelas de Serviços (Financeiro › Serviços). Peça ao administrador da loja.",
  modulo_financeiro_desligado: "O módulo Financeiro não está habilitado para esta loja.",
} as const;
export function mensagemSegS2(code: string, msg: string): string | null {
  if (code !== "42501") return null;
  for (const prefixo of ["financeiro_servicos_sem_permissao", "financeiro_sem_permissao", "modulo_financeiro_desligado"] as const) {
    if (msg.startsWith(prefixo + ":")) return MENSAGENS_SEG_S2[prefixo];
  }
  return null;
}

// Reforço de segurança S3 (out/2026, S3a = migrations 20261101100000..120000): permissão de PÁGINA no servidor (P-231 = D2 A).
// O banco recusa com 42501 'sem_permissao_pagina: <chave>|<chave>' (ASCII; chaves do permissions-catalog, OU entre elas) — a tela
// mostra o rótulo da página ("Módulo › Página", várias do mesmo módulo juntas: "Entrada e Saída › Alertas de Tecido ou OC Tecido").
export const PREFIXO_SEM_PERMISSAO_PAGINA = "sem_permissao_pagina:";
export const MENSAGENS_SEG_S3 = {
  sem_permissao_pagina: (paginas: string) => `Você não tem permissão para editar ${paginas}. Peça ao administrador da loja.`,
  sem_permissao_pagina_generica: "Você não tem permissão para editar esta tela. Peça ao administrador da loja.",
  // fix round 1 (B3): nº do pedido / código direto só no rolo; OC comum muda pelo Salvar da OC Tecido
  oc_numero_so_pela_rpc: "O número do pedido de uma OC só muda pelo Salvar da OC Tecido. Recarregue a tela e tente de novo.",
  // S3c (P-244 = B): valores de mão de obra só quem EDITA o Planejamento E vê custos
  mao_obra_sem_permissao:
    "Só quem edita o Planejamento e vê custos pode mudar os valores de mão de obra. Peça ao administrador da loja.",
  // S3c (B3): etiqueta/insumo, cor ou modelo de OUTRA loja numa linha desta loja
  loja_diferente: "Esse item é de outra loja e não pode ser usado aqui. Recarregue a tela e escolha de novo.",
  // Urgentes R3 (T14/T16, 177000): a RPC do extrato ("Histórico") do estoque só exige VER a página da aba de estoque
  // (42501 ASCII 'sem_permissao_ver: <chave>'). Texto genérico — a pessoa não clicou em "editar" nada.
  sem_permissao_ver: "Você não tem permissão para ver este estoque. Peça ao administrador da loja.",
  // S6 (P-236 = D7 A): o Salvar nunca faz uma OC recebida voltar a encomendada — só o botão "Desmarcar recebimento"
  oc_recebida_so_desmarcar:
    "Esta OC já foi recebida (talvez por outra pessoa agora). Para voltá-la a encomendada, use \"Desmarcar recebimento\". A tela foi atualizada.",
  // F1 C: modelo lançado + bloqueio ligado na Config da Loja (42501 ASCII 'oc_vinculo_lancado_bloqueado: ...')
  oc_vinculo_lancado_bloqueado:
    "Este modelo já foi lançado e a loja bloqueia a troca/remoção de OC. Um administrador pode desligar esse bloqueio em Configurações da Loja.",
} as const;
/** "Módulo › Página" de uma chave do catálogo (seção: "Módulo › Página › Seção"); chave desconhecida = a própria chave. */
export function rotuloPaginaPermissao(chave: string): { modulo: string; pagina: string } {
  for (const m of PAGES_CATALOG) {
    for (const p of m.pages) {
      if (p.key === chave) return { modulo: m.label, pagina: p.label };
      const sec = p.sections?.find((x) => x.key === chave);
      if (sec) return { modulo: m.label, pagina: `${p.label} › ${sec.label}` };
    }
  }
  return { modulo: "", pagina: chave };
}
export function textoSemPermissaoPagina(chaves: string[]): string {
  const limpas = chaves.map((k) => k.trim()).filter(Boolean);
  if (!limpas.length) return MENSAGENS_SEG_S3.sem_permissao_pagina_generica;
  const porModulo = new Map<string, string[]>();
  for (const k of limpas) {
    const { modulo, pagina } = rotuloPaginaPermissao(k);
    const lista = porModulo.get(modulo) ?? [];
    if (!lista.includes(pagina)) lista.push(pagina);
    porModulo.set(modulo, lista);
  }
  const partes = [...porModulo.entries()].map(([modulo, paginas]) => (modulo ? `${modulo} › ` : "") + paginas.join(" ou "));
  return MENSAGENS_SEG_S3.sem_permissao_pagina(partes.join(" ou "));
}
// ───────────── Auditoria global (dez/2026, migrations 20261231600000..690000 + servidor da Task 6) ─────────────
// Recusas em ASCII com prefixo → texto PT, em simples. Duas regras que valem para TODAS daqui:
// 1) casa pelo COMEÇO do texto e NÃO olha o `code`: o erro que vem das funções do servidor (`createServerFn`) chega como `Error` comum, sem
//    SQLSTATE, e mesmo assim tem de ser traduzido;
// 2) o texto depois do " — " é a NOTA do servidor (o que ficou gravado, qual e-mail vale para entrar…) e NUNCA se perde: vai no fim da frase.
export const TEXTOS_AUDITORIA = {
  auditoria_obrigatoria: TEXTO_AUDITORIA_OBRIGATORIA,
  auditoria_sem_autor: TEXTO_AUDITORIA_SEM_AUTOR,
  sem_permissao_ver: "Você não tem permissão para ver a Auditoria. Peça a quem administra o sistema para liberar o \"Ver Auditoria\".",
  auditoria_busca_curta: "Digite pelo menos 3 letras para buscar.",
  auditoria_cursor_invalido: "Não foi possível abrir a próxima parte da lista. Atualize a Auditoria e tente de novo.",
  auditoria_exportacao_invalida: "Não foi possível registrar a exportação do Excel (número de linhas inválido). Tente de novo; se continuar, avise o suporte.",
  auditoria_filtro_generico: "Um dos filtros da Auditoria não é válido. Mude o filtro e tente de novo.",
  acesso_dados_invalidos: "Os dados do acesso não estão completos. Confira a pessoa, o nome e o e-mail e tente de novo.",
  acesso_papel_invalido: "Esse papel não existe. Escolha outro papel e tente de novo.",
  acesso_usuario_ja_existe: "Esta pessoa já tem acesso cadastrado.",
  acesso_usuario_nao_encontrado: "Não encontramos esta pessoa. Atualize a lista e tente de novo.",
  acesso_conferencia: "O acesso não ficou como foi pedido, por isso nada foi alterado. Confira o usuário e tente de novo.",
  acesso_funcao_ausente: "O banco ainda não recebeu a atualização desta tela. Avise o suporte: a atualização do banco está pendente.",
} as const;
/** Nome do filtro como a tela mostra (as 9 chaves do contrato de `auditoria_listar`). Chave fora da lista = texto genérico. */
export const ROTULO_FILTRO_AUDITORIA: Record<string, string> = {
  busca: "Busca",
  user_id: "Pessoa",
  de: "Período (de)",
  ate: "Período (até)",
  verbos: "Ação",
  areas: "Área",
  tenant_id: "Loja",
  mostrar_sistema: "Registros automáticos",
  modelo_id: "Produto",
};
const PREFIXOS_ACESSO = [
  "acesso_dados_invalidos",
  "acesso_papel_invalido",
  "acesso_usuario_ja_existe",
  "acesso_usuario_nao_encontrado",
  "acesso_conferencia",
  "acesso_funcao_ausente",
] as const;
/** O texto tem este prefixo no COMEÇO, seguido de fim, ":" ou espaço (`auditoria_x` não casa com `auditoria`). */
function comecaCom(msg: string, prefixo: string): boolean {
  return msg.startsWith(prefixo) && (msg.length === prefixo.length || /[:\s]/.test(msg[prefixo.length]));
}
/** Junta o texto em PT com a nota do servidor (o que vem depois do 1º " — "), com a 1ª letra maiúscula. */
function comNotaDoServidor(texto: string, msg: string): string {
  const i = msg.indexOf(" — ");
  if (i < 0) return texto;
  const nota = msg.slice(i + 3).trim();
  if (!nota) return texto;
  return `${texto} ${nota.charAt(0).toUpperCase()}${nota.slice(1)}`;
}
/** `sem_permissao_ver: auditoria` (42501): fala da Auditoria, não do estoque (o texto genérico da mesma recusa). */
function ehSemPermissaoVerAuditoria(msg: string): boolean {
  return /^sem_permissao_ver:\s*auditoria(?![\w])/.test(msg.trim());
}
export function mensagemAuditoria(code: string, msg: string): string | null {
  void code; // de propósito: o erro do servidor chega sem código
  const m = (msg ?? "").trim();
  if (!m) return null;
  if (ehSemPermissaoVerAuditoria(m)) return comNotaDoServidor(TEXTOS_AUDITORIA.sem_permissao_ver, m);
  if (comecaCom(m, "auditoria_obrigatoria")) return comNotaDoServidor(TEXTOS_AUDITORIA.auditoria_obrigatoria, m);
  if (comecaCom(m, "auditoria_sem_autor")) return comNotaDoServidor(TEXTOS_AUDITORIA.auditoria_sem_autor, m);
  if (comecaCom(m, "auditoria_busca_curta")) return TEXTOS_AUDITORIA.auditoria_busca_curta;
  if (comecaCom(m, "auditoria_cursor_invalido")) return TEXTOS_AUDITORIA.auditoria_cursor_invalido;
  if (comecaCom(m, "auditoria_exportacao_invalida")) return TEXTOS_AUDITORIA.auditoria_exportacao_invalida;
  if (comecaCom(m, "auditoria_filtro_invalido")) {
    const campo = m.slice("auditoria_filtro_invalido".length).replace(/^[:\s]+/, "").split(/\s/)[0] ?? "";
    const rotulo = Object.prototype.hasOwnProperty.call(ROTULO_FILTRO_AUDITORIA, campo) ? ROTULO_FILTRO_AUDITORIA[campo] : null;
    return rotulo ? `O filtro "${rotulo}" não é válido. Mude o filtro e tente de novo.` : TEXTOS_AUDITORIA.auditoria_filtro_generico;
  }
  for (const prefixo of PREFIXOS_ACESSO) {
    if (comecaCom(m, prefixo)) return comNotaDoServidor(TEXTOS_AUDITORIA[prefixo], m);
  }
  return null;
}

export function mensagemSegS3(code: string, msg: string): string | null {
  // Auditoria: `sem_permissao_ver: auditoria` tem texto próprio (ANTES do genérico de "estoque" logo abaixo).
  if (code === "42501" && ehSemPermissaoVerAuditoria(msg)) return mensagemAuditoria(code, msg);
  if (code === "42501" && msg.startsWith("oc_numero_so_pela_rpc:")) return MENSAGENS_SEG_S3.oc_numero_so_pela_rpc;
  if (code === "42501" && msg.startsWith("mao_obra_sem_permissao:")) return MENSAGENS_SEG_S3.mao_obra_sem_permissao;
  if (code === "42501" && msg.startsWith("sem_permissao_ver:")) return MENSAGENS_SEG_S3.sem_permissao_ver;
  if (code === "42501" && msg.startsWith("oc_vinculo_lancado_bloqueado:")) return MENSAGENS_SEG_S3.oc_vinculo_lancado_bloqueado;
  if (code === "P0001" && msg.startsWith("loja_diferente:")) return MENSAGENS_SEG_S3.loja_diferente;
  if (code === "P0001" && msg.startsWith("oc_recebida_so_desmarcar:")) return MENSAGENS_SEG_S3.oc_recebida_so_desmarcar;
  if (code !== "42501" || !msg.startsWith(PREFIXO_SEM_PERMISSAO_PAGINA)) return null;
  return textoSemPermissaoPagina(msg.slice(PREFIXO_SEM_PERMISSAO_PAGINA.length).split("|"));
}

// Frente Backend (out/2026, migrations 20261103140000..): recusas ASCII com prefixo → texto PT.
// - 42501 `lancado_protegido:` (B1, fn_seg_pagina_modelos): `modelos.lancado` só muda pelo servidor (Lançar e cia.), nunca
//   por gravação direta da tela/API.
export const TEXTO_LANCADO_PROTEGIDO = "O lançamento só muda pelo botão Lançar (foguete) do card.";
// - 23505 no índice único parcial `integracao_linhas_produto_unico` (B4, 20261103143000): 2ª linha 'produto' do mesmo card no
//   espelho da Integração (a API exige exatamente 1). Nenhum caminho da tela grava isso hoje; se um dia vier, o texto diz o quê.
export const TEXTO_INTEGRACAO_PRODUTO_DUPLICADO =
  "Este produto já tem a linha de produto no espelho da Integração (só pode haver 1 por card). Recarregue a tela e confira o estado do produto.";
// - 23505 no índice único parcial `integracao_linhas_pai_unico` (pai por cor, 20261231300000): 2ª linha 'pai' da MESMA cor do mesmo card
//   no espelho da Integração (a API exige 1 pai por cor). Mesmo caráter do de cima: rede de segurança, nenhum caminho da tela grava isso.
export const TEXTO_INTEGRACAO_PAI_DUPLICADO =
  "Este produto já tem a linha de pai desta cor no espelho da Integração (só pode haver 1 por cor). Recarregue a tela e confira o estado do produto.";
// - P0002 `nao_encontrado: <entidade>` (B3, 20261103147000): o registro sumiu entre abrir a tela e agir (outra pessoa excluiu).
//   O PostgREST devolve P0002 como HTTP 500 — por isso a mensagem do banco é ASCII (com acento o 500 vira "Something went wrong"
//   e o code some); o texto PT mora aqui. Só para `code === "P0002"` (não colide com `oc_nao_encontrada:`/`cad_nao_encontrado:`,
//   que são P0001). Entidade desconhecida → texto genérico.
export const PREFIXO_NAO_ENCONTRADO = "nao_encontrado:";
function textoCadastroSumiu(campo: string): string {
  return `O valor escolhido em ${campo} não existe mais nesta loja. Recarregue a página e tente de novo.`;
}
export const TEXTOS_NAO_ENCONTRADO: Record<string, string> = {
  oc: "Esta OC não existe mais (outra pessoa pode tê-la excluído). Recarregue a tela.",
  produto: "Este produto não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.",
  modelo: "Este card não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.",
  config_loja: "A configuração da loja não foi encontrada. Recarregue a tela.",
  lote_kanban: "Este lote de colunas do Kanban não existe mais. Recarregue a tela.",
  // [urg R13 T9] o produto (item) da OC sumiu entre abrir a OC e agir (outra pessoa o tirou ou excluiu a OC).
  item: "Este produto não está mais nesta OC (outra pessoa pode tê-lo tirado). Recarregue a tela.",
  // [Explosão RPC única] `salvar_explosao` devolve `nao_encontrado: cad` quando o CAD sumiu entre abrir a tela e salvar/enviar.
  cad: "Este CAD não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.",
  // [Mural, Parte 3] `mural_cancelar_troca`/`mural_decidir_troca` devolvem `nao_encontrado: mural_pedido` quando o pedido sumiu (a loja o apagou ou ele é de outra loja).
  mural_pedido: "Este pedido de troca não existe mais. Atualize o Mural.",
  // [Mural, adesivos e fotos de referência; migration 20261231950000] `mural_excluir_adesivo`/`mural_salvar_adesivo` (adesivo apagado por outra pessoa ou de outra loja) e `mural_salvar_referencias` (foto subida já removida).
  mural_adesivo: "Este adesivo não existe mais (outra pessoa pode tê-lo apagado). Atualize o Mural.",
  mural_referencia: "Esta foto não existe mais (outra pessoa pode tê-la excluído). Atualize o Mural.",
  // [Mural, vagas; migration 20261231940000] `mural_excluir_vaga`/`mural_vaga_virar_card`/`mural_vaga_concluir`: a vaga sumiu (outra pessoa a usou ou excluiu) ou é de outra loja.
  mural_vaga: "Esta vaga não existe mais (outra pessoa pode tê-la usado). Atualize o Mural.",
  // [Campos obrigatórios, Editar em massa; migration 20261231997000] `editar_cards_em_massa` devolve `nao_encontrado: <campo>` quando o cadastro escolhido (coleção, categoria, subcategoria, estilista, linha, mês, ano) foi apagado ou é de outra loja.
  colecao_id: textoCadastroSumiu("Coleção"),
  categoria_principal_id: textoCadastroSumiu("Categoria"),
  subcategoria1_id: textoCadastroSumiu("Subcategoria 1"),
  subcategoria2_id: textoCadastroSumiu("Subcategoria 2"),
  estilista_id: textoCadastroSumiu("Estilista"),
  linha_id: textoCadastroSumiu("Linha"),
  mes_id: textoCadastroSumiu("Mês"),
  ano_id: textoCadastroSumiu("Ano"),
};
export const TEXTO_OC_NUMERO_DUPLICADO = "Já existe uma OC com esse número nesta loja. Escolha outro número ou deixe em branco para gerar automaticamente.";
export const TEXTO_NAO_ENCONTRADO_GENERICO = "Este registro não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.";
// - P0001 `import_alvo_invalido: produto|modelo|tecido` (Importar Dados › complementar/criar novo, 20261210*/20261211*): o item
//   escolhido para complementar não existe na loja, é de outro tipo, ou a RPC recebeu alvo + "criar novo" juntos. Os textos antigos
//   `Tecido|Aviamento|Insumo alvo não encontrado na loja.` (P0001 em PT, já exibidos como estão) ganham o MESMO texto.
export const PREFIXO_IMPORT_ALVO_INVALIDO = "import_alvo_invalido:";
export const TEXTO_IMPORT_ALVO_INVALIDO =
  "O item escolhido para complementar não é válido (outra loja ou tipo diferente). Recarregue e tente de novo.";
const RE_IMPORT_ALVO_NAO_ENCONTRADO = /^(Tecido|Aviamento|Insumo) alvo não encontrado na loja\.?$/;
// - Grade única do card (E1, T9; migrations 20261231130000..180000). O banco devolve em ASCII (P0001):
//   · `grade_nao_fecha: vN total T soma S` — o total da cor não bate com a soma dos tamanhos (gravação única/gatilho; o Salvar único a levanta na cor
//     distribuída por loja). O banco diz só o NÚMERO da cor (vN): o texto leva "cor N"; quem sabe de que card/cor se trata (o Salvar do Plan. Tecido,
//     `textoErroGradeNaoFecha`) monta o mesmo texto com o NOME da cor por `textoGradeNaoFecha`.
//   · `renumerar_bloqueado: <tabela>` — tirar/mover a cor mexeria no número dela, que já tem CQ/Direcionamento/CAD cortado.
//   · `payload_invalido: …` — o Salvar único recebeu id de outra loja (artigo/variante): aba velha ou dado adulterado.
//   · 23505 `modelo_tecidos_modelo_tipo_numero_uq` (T6) — o card já tem um bloco com esse tipo e número.
export const TEXTO_RENUMERAR_BLOQUEADO = "Esta cor já tem CQ/Direcionamento — tire-a pelo Planejamento";
//     `renumerar_bloqueado: cad_enviado_corte` (revisão final, T9-M7) NÃO é CQ/Direcionamento: o card já foi enviado ao corte (Explosão) — texto próprio; as demais tabelas seguem com o de CQ/Direcionamento.
export const TEXTO_RENUMERAR_CAD_ENVIADO = "Este card já foi enviado ao corte — as cores dele não podem ser tiradas nem trocadas de lugar";
const RE_RENUMERAR_CAD_ENVIADO = /^\s*renumerar_bloqueado:\s*cad_enviado_corte\b/;
export const TEXTO_PAYLOAD_INVALIDO = "Os dados enviados não são válidos para esta loja — recarregue a tela";
//   · `vaga_ja_tem_card: a vaga ja tem um card` (P0001, `_plan_tecido_criar_card_core`; revisão final da E1): "Criar card" numa vaga que JÁ tem card (a outra pessoa/aba criou antes, ou o clique duplo) — nada foi criado e
//     o vínculo da vaga segue no card que já existia.
export const PREFIXO_VAGA_JA_TEM_CARD = "vaga_ja_tem_card:";
export const TEXTO_VAGA_JA_TEM_CARD = "Esta vaga já tem um card (outra pessoa pode tê-lo criado agora). Recarregue o Plan. Tecido — nada foi criado.";
export const TEXTO_BLOCO_TECIDO_DUPLICADO = "Este card já tem esse bloco de tecido — recarregue a tela";
// 40P01 (deadlock detectado) RESIDUAL do Salvar do Plan. Tecido (Ruling 30): a mesma coleção salva ao mesmo tempo pelo Planejamento (que trava o card antes).
// O banco desfaz a transação inteira (nada se perde) e o rascunho continua na tela — só tentar de novo. O texto genérico de 40P01 (POR_CODIGO) fala em "produto".
export const TEXTO_SALVOU_AO_MESMO_TEMPO = "Outra pessoa salvou ao mesmo tempo — tente de novo. Nada foi perdido: as suas alterações continuam na tela.";
export function textoGradeNaoFecha(cor: string, total: number, soma: number): string {
  return `A grade de ${cor} não fecha: total ${total}, tamanhos somam ${soma}`;
}
const RE_GRADE_NAO_FECHA = /^\s*grade_nao_fecha:\s*v(\d+)\s+total\s+(-?\d+)\s+soma\s+(-?\d+)/;
/** `grade_nao_fecha: vN total T soma S` → `{ cor: N, total: T, soma: S }` (null = não é esse erro). */
export function parseGradeNaoFecha(msg: string): { cor: number; total: number; soma: number } | null {
  const g = RE_GRADE_NAO_FECHA.exec(msg);
  return g ? { cor: Number(g[1]), total: Number(g[2]), soma: Number(g[3]) } : null;
}
// - Sobra pela proporção SEM confirmação (E1, delta da sobra §13.2; migration 20261231176000). O banco devolve em ASCII (P0001) e NADA fica gravado:
//   · `sobra_nao_confirmada: vN total T sobra S` — a cor N do card chegou com total ≠ Σ tamanhos (a forma da sobra) e sem `confirma_sobra`;
//   · `sobra_nao_confirmada: vaga <slot_id> vN total T sobra S` — o mesmo numa vaga SEM card do Plan. Tecido (`<slot_id>` = a vaga).
//   O diálogo de confirmação (`ConfirmarSobraDialog`) vem ANTES do Salvar, então este erro é a rede de segurança (aba velha, corrida). O banco diz só o NÚMERO da cor (vN): quem sabe de que
//   card/cor se trata resolve o nome e usa `textoSobraNaoConfirmada` (o Planejamento por `textoErroSalvarCard`; o Plan. Tecido soma o card/vaga); sem nome a mensagem cai no número.
export const PREFIXO_SOBRA_NAO_CONFIRMADA = "sobra_nao_confirmada:";
export const RE_SOBRA_NAO_CONFIRMADA = /^\s*sobra_nao_confirmada:\s*(?:vaga\s+([0-9a-f-]{36})\s+)?v(\d+)\s+total\s+(\d+)\s+sobra\s+(\d+)/;
/** `sobra_nao_confirmada: [vaga <uuid> ]vN total T sobra S` → `{ vaga, cor: N, total: T, sobra: S }` (`vaga` null = cor de card; null = não é esse erro). */
export function parseSobraNaoConfirmada(msg: string): { vaga: string | null; cor: number; total: number; sobra: number } | null {
  const g = RE_SOBRA_NAO_CONFIRMADA.exec(msg);
  return g ? { vaga: g[1] ?? null, cor: Number(g[2]), total: Number(g[3]), sobra: Number(g[4]) } : null;
}
/** Ruling 78 (a): o plural é CALCULADO — "1 peça que sobra" / "N peças que sobram" (nada de "peça(s)"). */
export function textoSobraNaoConfirmada(cor: string, sobra: number): string {
  const pecas = sobra === 1 ? "1 peça que sobra" : `${sobra} peças que sobram`;
  return `A cor ${cor} tem ${pecas} pela proporção e precisa ser confirmada antes de salvar.`;
}
/**
 * Erros do Salvar do CARD no Planejamento que pedem contexto da tela (E1, T10) — devolve o texto final ou null (o chamador cai no `mensagemErro`):
 *  - 40P01 (deadlock, Ruling 30 residual — a mesma coleção salva ao mesmo tempo pelo Plan. Tecido): `TEXTO_SALVOU_AO_MESMO_TEMPO`;
 *  - `grade_nao_fecha: vN …`: no Planejamento o `vN` é o NÚMERO da cor do Tecido 1 do card que está sendo salvo (`variante_numero` da linha), então
 *    `nomeDaCor(N)` resolve o NOME dela ("A grade de Azul não fecha: total 91, tamanhos somam 90"); sem nome cai em "cor N".
 *  - `sobra_nao_confirmada: vN …` (delta da sobra): idem — "A cor Azul tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar."; sem nome cai no número.
 */
export function textoErroSalvarCard(e: unknown, nomeDaCor: (numero: number) => string | null | undefined): string | null {
  if (e instanceof RecusaEsperadaError) return null;
  const code = getCode(e);
  if (code === "40P01") return (e as { viaPrecoComprado?: unknown } | null)?.viaPrecoComprado === true ? TEXTO_CARD_SALVO_AO_MESMO_TEMPO : TEXTO_SALVOU_AO_MESMO_TEMPO;
  // Só pela via do preço do comprado (a marca é posta por `salvarCardPlanejamento` quando a chamada levou `_preco`): o MESMO texto "Produto não encontrado" sai de outras RPCs com outro sentido.
  if (code === "P0001" && (e as { viaPrecoComprado?: unknown } | null)?.viaPrecoComprado === true && /^Produto n.o encontrado/.test(getMessage(e))) return TEXTO_TROQUE_A_LOJA_PARA_O_PRECO;
  if (code === "P0001") {
    const g = parseGradeNaoFecha(getMessage(e));
    if (g) return textoGradeNaoFecha(nomeDaCor(g.cor)?.trim() || `cor ${g.cor}`, g.total, g.soma);
    const s = parseSobraNaoConfirmada(getMessage(e));
    if (s) return textoSobraNaoConfirmada(nomeDaCor(s.cor)?.trim() || String(s.cor), s.sobra);
  }
  return null;
}
// CQ do PCP (Deploy F, migrations 20261231999900 e 20261231999920): as recusas P0001 em ASCII `cq_pcp_<motivo>` (com ou sem `: <detalhe>`) e o P0409 `conflito_versao: cq_pcp` viram texto
// em português. Roda no começo de `mensagemBackend` (que `mensagemErro` chama ANTES do P0409 genérico "salvo por outra pessoa" e do ramo "P0001 = já em PT", que mostraria o código cru).
// A falta de permissão da página (`sem_permissao_pagina: producao_cq_pcp`) NÃO é daqui: sai pelo texto padrão de `mensagemSegS3`.
export const TEXTOS_CQ_PCP = {
  expedicao_pendente: "Este produto ainda não foi recebido e confirmado na Expedição.",
  ja_confirmado: "Este CQ já foi confirmado. Reabra para alterar as medidas.",
  nao_confirmado: "Este CQ não está confirmado.",
  linhas_invalidas: "Há uma medida ou linha inválida. Confira os valores e tente de novo.",
  // `limite` = mais de 80 linhas OU o pacote de linhas acima de 128 KB (as duas checagens ficam em `_salvar_cq_pcp_core`, 999900); medidas demais numa linha (mais de 40) é `linhas_invalidas: medidas` e usa o texto genérico acima.
  linhas_limite: "Este CQ tem linhas demais (até 80) ou ficou grande demais. Remova algumas linhas e tente de novo.",
  conflito: "Outra pessoa alterou este CQ. Recarregue para ver a versão atual.",
  desativado: "O CQ do PCP está desligado no momento.",
  duplicado: "Este produto já tem um CQ do PCP. Recarregue a página.",
  config_invalida: "Valor inválido na configuração do CQ do PCP.",
  sem_medida: "Preencha pelo menos uma medida antes de confirmar.",
  rotulo_repetido: "Duas linhas têm o mesmo nome. Renomeie uma delas e salve de novo.",
} as const;
export function mensagemCqPcp(code: string, msg: string): string | null {
  const m = msg.trim();
  if (code === "P0409") return /^conflito_versao:\s*cq_pcp\b/.test(m) ? TEXTOS_CQ_PCP.conflito : null;
  if (code !== "P0001") return null;
  const r = /^cq_pcp_([a-z_]+)\b(?:\s*:\s*([\s\S]*))?$/.exec(m);
  if (!r) return null;
  const motivo = r[1];
  const detalhe = (r[2] ?? "").trim();
  switch (motivo) {
    case "expedicao_pendente": return TEXTOS_CQ_PCP.expedicao_pendente;
    case "ja_confirmado": return TEXTOS_CQ_PCP.ja_confirmado;
    case "nao_confirmado": return TEXTOS_CQ_PCP.nao_confirmado;
    // `limite` (mais de 80 linhas ou pacote grande demais) tem frase própria; todo outro detalhe (formato, item, chave, rótulo, medidas, tamanho, cm…) ou nenhum fica no texto genérico
    case "linhas_invalidas": return detalhe === "limite" ? TEXTOS_CQ_PCP.linhas_limite : TEXTOS_CQ_PCP.linhas_invalidas;
    case "desativado": return TEXTOS_CQ_PCP.desativado;
    case "duplicado": return TEXTOS_CQ_PCP.duplicado;
    case "config_invalida": return TEXTOS_CQ_PCP.config_invalida;
    case "sem_medida": return TEXTOS_CQ_PCP.sem_medida;
    case "rotulo_repetido": return TEXTOS_CQ_PCP.rotulo_repetido;
    default: return null; // `cq_pcp_` desconhecido: segue para os ramos de sempre
  }
}
export function mensagemBackend(code: string, msg: string): string | null {
  const cqPcp = mensagemCqPcp(code, msg);
  if (cqPcp) return cqPcp;
  if (code === "P0001") {
    const g = parseGradeNaoFecha(msg);
    if (g) return textoGradeNaoFecha(`cor ${g.cor}`, g.total, g.soma);
    const sobra = parseSobraNaoConfirmada(msg);
    if (sobra) return textoSobraNaoConfirmada(String(sobra.cor), sobra.sobra);
    if (RE_RENUMERAR_CAD_ENVIADO.test(msg)) return TEXTO_RENUMERAR_CAD_ENVIADO;
    if (msg.startsWith("renumerar_bloqueado:")) return TEXTO_RENUMERAR_BLOQUEADO;
    if (msg.startsWith("payload_invalido:")) return TEXTO_PAYLOAD_INVALIDO;
    if (msg.startsWith(PREFIXO_VAGA_JA_TEM_CARD)) return TEXTO_VAGA_JA_TEM_CARD;
  }
  if (code === "23505" && msg.includes("modelo_tecidos_modelo_tipo_numero_uq")) return TEXTO_BLOCO_TECIDO_DUPLICADO;
  if (code === "P0001" && (msg.startsWith(PREFIXO_IMPORT_ALVO_INVALIDO) || RE_IMPORT_ALVO_NAO_ENCONTRADO.test(msg.trim()))) {
    return TEXTO_IMPORT_ALVO_INVALIDO;
  }
  if (code === "P0002" && msg.startsWith(PREFIXO_NAO_ENCONTRADO)) {
    const ent = msg.slice(PREFIXO_NAO_ENCONTRADO.length).trim().split(/\s/)[0] ?? "";
    return Object.prototype.hasOwnProperty.call(TEXTOS_NAO_ENCONTRADO, ent)
      ? TEXTOS_NAO_ENCONTRADO[ent]
      : TEXTO_NAO_ENCONTRADO_GENERICO;
  }
  if (code === "42501" && msg.startsWith("lancado_protegido:")) return TEXTO_LANCADO_PROTEGIDO;
  if (code === "23505" && msg.includes("integracao_linhas_produto_unico"))
    return TEXTO_INTEGRACAO_PRODUTO_DUPLICADO;
  if (code === "23505" && msg.includes("integracao_linhas_pai_unico")) return TEXTO_INTEGRACAO_PAI_DUPLICADO;
  // [P-382] nº da OC de Produto Acabado/Importado é editável: o índice único (loja, numero) barra repetido.
  if (code === "23505" && (msg.includes("ux_ocs_p_acabado_tenant_numero") || msg.includes("ux_ocs_importado_tenant_numero")))
    return TEXTO_OC_NUMERO_DUPLICADO;
  return null;
}

// [urg R13 T9] OC com VÁRIOS produtos (migration 20261105100000): recusas P0001 em ASCII `codigo: detalhe` → texto PT. O nome do
// produto (quando vem) é o do cadastro e pode ter acento (P0001 é 400, sem o problema do 5xx). `nao_encontrado: item` é P0002
// (mesmo mecanismo do B3, ver TEXTOS_NAO_ENCONTRADO.item). Código desconhecido passa (cai nos ramos seguintes).
export const TEXTOS_R13 = {
  versao_antiga: "Esta tela está desatualizada (as OCs agora têm vários produtos). Recarregue a página e tente de novo.",
  oc_sem_produtos: "A OC precisa ter ao menos um produto. Para tirar o único produto, exclua a OC.",
  item_recebido_nao_sai: "Há produto já recebido na OC e ele não pode ser tirado. Recarregue a tela e confira.",
  oc_recebida_nao_adiciona: "Esta OC já foi totalmente recebida e não aceita produtos novos.",
  oc_varios_produtos: "Esta OC tem mais de um produto: abra a OC e tire o produto por lá.",
  oc_produto_por_item: "O produto da OC agora fica nos itens da OC. Recarregue a página e edite o produto dentro da OC.",
} as const;
/** Motivos do servidor (`_oc_produto_motivos`) → PT; código desconhecido passa como veio. */
export const MOTIVOS_PEDIDO_R13: Record<string, string> = {
  ja_tem_oc: "já tem OC vinculada",
  sem_nome: "falta o nome do produto",
  sem_fornecedor: "falta escolher o fornecedor",
  sem_quantidade: "falta a quantidade total",
  sem_variante: "falta ao menos uma cor (variante)",
  soma_variantes: "a soma das variantes não bate com a quantidade total",
  grade_vazia: "falta a proporção de grade (tamanhos)",
  sem_valor: "falta o valor unitário",
};
const nomeEntre = (detalhe: string): string => {
  const n = detalhe.trim();
  // Nome com "?" = acento perdido em ASCII: melhor sem nome do que um nome truncado.
  return n && !n.includes("?") ? `“${n}”` : "";
};
export function mensagemR13(code: string, msg: string): string | null {
  if (code === "P0002") return /^nao_encontrado:\s*item\b/.test(msg) ? TEXTOS_NAO_ENCONTRADO.item : null;
  if (code !== "P0001") return null;
  const m = /^([a-z_]+):\s*([\s\S]*)$/.exec(msg);
  if (!m) return null;
  const [, cod, resto] = m;
  if (Object.prototype.hasOwnProperty.call(TEXTOS_R13, cod)) return TEXTOS_R13[cod as keyof typeof TEXTOS_R13];
  if (cod === "fornecedor_diferente") {
    // `<nome> nao e do fornecedor do pedido` (pedido/vincular em lote) OU `o produto e de outro fornecedor` (vincular).
    const nome = nomeEntre(resto.replace(/\s+nao e do fornecedor do pedido\s*$/, "").replace(/^o produto e de outro fornecedor$/, ""));
    return nome ? `${nome} não é do fornecedor desta OC. Use um produto do mesmo fornecedor.` : "O produto é de outro fornecedor: use produtos do mesmo fornecedor da OC.";
  }
  if (cod === "moeda_diferente") {
    const nome = nomeEntre(resto.replace(/\s+tem moeda diferente da do pedido\s*$/, "").replace(/^o produto tem moeda diferente da OC$/, ""));
    return nome ? `${nome} tem moeda diferente da desta OC. Use produtos na mesma moeda.` : "O produto tem moeda diferente da da OC: use produtos na mesma moeda.";
  }
  if (cod === "pedido_recusado") {
    // `<nome>: <motivo>, <motivo>` — o nome pode ter ": "; os motivos não (separa no ÚLTIMO ": ").
    const i = resto.lastIndexOf(": ");
    const nome = nomeEntre(i >= 0 ? resto.slice(0, i) : "");
    const motivos = (i >= 0 ? resto.slice(i + 2) : resto).split(",").map((x) => x.trim()).filter(Boolean)
      .map((c) => MOTIVOS_PEDIDO_R13[c] ?? c);
    const quem = nome || "O produto";
    return motivos.length ? `${quem} não pode entrar no pedido: ${motivos.join("; ")}.` : `${quem} não pode entrar no pedido.`;
  }
  return null;
}

// E2 — grade do Produto Acabado/Importado <-> card em mão dupla (migrations 20261231999710..999755): recusas ASCII → texto PT.
// Os formatos são os EXATOS dos RAISE (conferidos nas migrations; o teste tests/unit/grade-comprado.test.ts lê as migrations e falha se aparecer código novo sem texto):
//   - P0001 SEM dois-pontos: `grade_real_existe`, `grade_sem_proporcao`, `aplicar_ao_modelo_aposentado`, `sim_so_card_interno`, `origem_com_oc`, `origem_e_grade_juntas`,
//     `vinculo_com_oc`, `card_ja_tem_produto` (por isso o ramo próprio abaixo: `mensagemR13` só lê `codigo: detalhe`);
//   - P0001 `grade_pela_oc: <nº da OC>` (o nº vem com '?' no lugar de acento; vazio = OC sem número), `grade_fora_proporcao: v<n> esperado <json>` (`v<n>` = `ordem` da cor,
//     que começa em 0; o json é o jsonb em texto, ex.: {"G": 1, "M": 2}), `grade_cor_sem_variante: v<n>`, `grade_total_invalido: v<n>` (soma da cor acima do limite) OU
//     `grade_total_invalido: <frase>` (a soma não bate), `grade_linhas_invalidas: <frase>`, `grade_grupo_diferente: <frase>`, `grade_comprado_familia: use pa ou pi`;
//   - 42501 `grade_comprado_sem_posse: <frase>` (card, produto ou item de outra loja).
// `loja_diferente:` (cor de outra loja no pedido) já tem texto no `mensagemSegS3` — NÃO é repetido aqui.
// Fora de propósito: `vinculo_familia`, `card_um_produto_familia` (só o próprio banco chama) e `acerto_*` (script da ida, não é tela).
export const TEXTO_GRADE_OUTRA_LOJA = "Este item é de outra loja e não pode ser usado aqui.";
export const TEXTO_GRADE_OUTRA_FAMILIA = "O item da OC é de outra família de tamanhos que o produto. Ajuste a família antes de salvar.";
export const TEXTO_GRADE_LINHA_SEM_COR = "A grade tem uma linha sem cor válida. Confira as cores da grade e salve de novo.";
export const TEXTO_GRADE_COR_OU_LIMITE = "A grade tem uma cor inválida ou uma quantidade acima do limite. Confira as cores e os números e salve de novo.";
export const TEXTO_GRADE_SOMA_NAO_BATE = "A soma das cores não bate com a quantidade total. Confira os números e salve de novo.";
export const TEXTO_GRADE_ORIGEM_COM_OC = "Este card já tem OC ou grade recebida: a origem não pode mais ser trocada.";
export const TEXTO_GRADE_ORIGEM_E_GRADE = "Troque a origem e a grade em dois passos: primeiro salve a origem, depois a grade.";
export const TEXTO_GRADE_VINCULO_COM_OC = "Este produto já tem OC ou grade recebida: ele não pode ser desligado nem trocado de card.";
export const TEXTO_GRADE_CARD_JA_TEM_PRODUTO = "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.";
// Deploy E (b), Tarefas 6/7 (20261231999804): `criar_produto_no_card` (cria o produto JÁ ligado ao card) e os gatilhos "card Interno x produto comprado". Recusas P0001 ASCII, sem dois-pontos
// (`criar_produto_familia` leva `: use pa ou pi`); a tela traduz aqui, o RAISE continua ASCII.
export const TEXTO_VINCULO_ORIGEM = "A origem do card não combina com este tipo de produto. Recarregue o card.";
export const TEXTO_VINCULO_ORIGEM_INTERNO = "Produto que está em pedido de compra não pode ser ligado a um card de origem Interno.";
export const TEXTO_OC_CARD_INTERNO =
  "Este produto está ligado a um card de origem Interno e não entra em pedido de compra. Mude a origem do card para Revenda ou Importado e tente de novo.";
// Deploy E (b), Tarefa 15 (20261231999808): item de OC JA RECEBIDO nao se desliga do produto (`Desvincular OC`, trocar o produto do item): `P0001 item_recebido_produto` (ASCII, sem nome nem HINT).
export const TEXTO_ITEM_RECEBIDO_PRODUTO = "Este item da OC já foi recebido e não pode ser desligado do produto.";
/** A recusa é a do banco (`P0001 item_recebido_produto`)? Reconhece pelo CÓDIGO do erro, nunca pela frase traduzida: mudar o texto acima não pode desligar quem refaz o cache (T18, M3 da T16). */
export function ehRecusaItemRecebidoProduto(e: unknown): boolean {
  return getCode(e) === "P0001" && /^item_recebido_produto(?::|$)/.test(getMessage(e).trim());
}
export const TEXTO_CRIAR_PRODUTO_FAMILIA = "Tipo de produto não reconhecido. Recarregue a tela e tente de novo.";
export const TEXTO_GRADE_APLICAR_APOSENTADO =
  "O \"Aplicar ao modelo\" não existe mais: a grade do produto e a do card agora acompanham uma à outra a cada Salvar.";
export const TEXTO_GRADE_SIM_SO_INTERNO =
  "A simulação de tecido só vale para card interno. Card de produto comprado (Acabado ou Importado) não recebe a simulação.";
export const TEXTO_GRADE_FORA_PROPORCAO_GENERICO = `Uma cor da grade não segue a proporção do produto. ${TEXTO_VERIFIQUE_PROPORCAO}`;

/** O detalhe de `grade_fora_proporcao: v<n> esperado <json>` em dados: a cor (`v<n>` = `ordem`, começa em 0) e a linha esperada para o total dela. Ilegível → null. */
export function lerGradeForaProporcao(msg: string): { varianteNumero: number; esperado: Record<string, number> } | null {
  const m = /^grade_fora_proporcao:\s*v(\d+)\s+esperado\s+(\{[\s\S]*\})\s*$/.exec((msg ?? "").trim());
  if (!m) return null;
  let json: unknown;
  try {
    json = JSON.parse(m[2]);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const esperado: Record<string, number> = {};
  for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    esperado[k] = v;
  }
  return { varianteNumero: Number(m[1]), esperado };
}

export function mensagemGradeComprado(code: string, msg: string): string | null {
  if (code !== "P0001" && code !== "42501") return null;
  const m = /^([a-z_]+)(?::\s*([\s\S]*))?$/.exec((msg ?? "").trim());
  if (!m) return null;
  const cod = m[1];
  const resto = (m[2] ?? "").trim();
  if (code === "42501") return cod === "grade_comprado_sem_posse" ? TEXTO_GRADE_OUTRA_LOJA : null;
  switch (cod) {
    case "grade_pela_oc":
      return `Este produto está numa OC encomendada e é a OC que manda na grade. ${textoAvisoGradePelaOc(resto)}`;
    case "grade_real_existe":
      return TEXTO_GRADE_REAL_EXISTE;
    case "grade_fora_proporcao": {
      const f = lerGradeForaProporcao(msg);
      if (!f) return TEXTO_GRADE_FORA_PROPORCAO_GENERICO;
      const linha = Object.entries(f.esperado).map(([k, v]) => `${k} ${v}`).join(" · ");
      // esperado {}: o produto não tem proporção (o banco só devolve {} aqui nesse caso) — o conserto é definir a proporção, não mexer na cor.
      if (!linha) return TEXTO_SEM_PROPORCAO;
      // Sem número de cor de propósito (Ruling T12-c): esta função não conhece a lista de cores do produto, e a `ordem` crua começa em 1 na maioria dos produtos e em 0 em alguns — "Cor 0" ou "Cor n" erraria a cor.
      // As telas que sabem o nome (Lista, card, Exportar, Explosão) trocam este texto pelo nome da cor.
      return `A grade de uma das cores não segue a proporção do produto. Para o total dela, a linha certa é: ${linha}. ${TEXTO_VERIFIQUE_PROPORCAO}`;
    }
    case "grade_cor_sem_variante":
      return "A grade tem uma cor que não existe nas cores do produto. Confira as cores e salve de novo.";
    case "grade_sem_proporcao":
      return TEXTO_SEM_PROPORCAO;
    case "aplicar_ao_modelo_aposentado":
      return TEXTO_GRADE_APLICAR_APOSENTADO;
    case "sim_so_card_interno":
      return TEXTO_GRADE_SIM_SO_INTERNO;
    case "grade_comprado_familia":
    case "grade_grupo_diferente":
      return TEXTO_GRADE_OUTRA_FAMILIA;
    case "grade_linhas_invalidas":
      return /limite/.test(resto) ? TEXTO_GRADE_COR_OU_LIMITE : TEXTO_GRADE_LINHA_SEM_COR;
    case "grade_total_invalido": {
      const n = /^v(\d+)$/.exec(resto)?.[1];
      return n === undefined ? TEXTO_GRADE_SOMA_NAO_BATE : "A quantidade de uma das cores é grande demais. Confira os números e salve de novo.";
    }
    case "origem_com_oc":
      return TEXTO_GRADE_ORIGEM_COM_OC;
    case "origem_e_grade_juntas":
      return TEXTO_GRADE_ORIGEM_E_GRADE;
    case "vinculo_com_oc":
      return TEXTO_GRADE_VINCULO_COM_OC;
    case "card_ja_tem_produto":
      return TEXTO_GRADE_CARD_JA_TEM_PRODUTO;
    case "vinculo_origem":
      return TEXTO_VINCULO_ORIGEM;
    case "vinculo_origem_interno":
      return TEXTO_VINCULO_ORIGEM_INTERNO;
    case "oc_card_interno":
      return TEXTO_OC_CARD_INTERNO;
    case "item_recebido_produto":
      return TEXTO_ITEM_RECEBIDO_PRODUTO;
    case "criar_produto_familia":
      return TEXTO_CRIAR_PRODUTO_FAMILIA;
    default:
      return null;
  }
}

// Camada intermediária C1 (20261103160000 / 161000): recusas P0001 com prefixo ASCII → texto PT.
// - `estado_vazio_recusado: <servicos|itens_oc|direcionamento> <n>`: o Salvar de ESTADO COMPLETO chegou com a lista VAZIA e o
//   servidor tem n linhas — nada foi apagado (P-77 A). A tela pergunta "Apagar todos os N…?" antes e manda a marca; este texto só
//   aparece quando a lista chegou vazia sem a pessoa ter confirmado (tela velha, carga incompleta).
// - `servico_com_parcela_paga: <serviço>: parcela n, m; …`: excluir serviço com parcela PAGA é recusado em qualquer caminho
//   (P-268 A); o detalhe diz QUAIS (vem do banco: nome da categoria/fornecedor).
export const PREFIXO_ESTADO_VAZIO = "estado_vazio_recusado:";
export const PREFIXO_SERVICO_PARCELA_PAGA = "servico_com_parcela_paga:";
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);
export function textoEstadoVazio(entidade: string, n: number | null): string {
  const recarregue = "Recarregue a tela e confira antes de salvar de novo.";
  const qtd = (um: string, varios: string) => (n && n > 0 ? plural(n, um, varios) : null);
  if (entidade === "servicos") {
    const q = qtd("serviço salvo", "serviços salvos");
    return `Nada foi apagado: a lista de serviços chegou vazia ao servidor${
      q ? `, mas este modelo tem ${q}` : ""
    }. ${recarregue}`;
  }
  if (entidade === "itens_oc") {
    const q = qtd("item salvo", "itens salvos");
    return `Nada foi apagado: a lista de itens chegou vazia ao servidor${q ? `, mas esta OC tem ${q}` : ""}. ${recarregue}`;
  }
  if (entidade === "direcionamento") {
    const q = qtd("linha de loja salva", "linhas de loja salvas");
    return `Nada foi apagado: o Direcionamento chegou vazio ao servidor${q ? `, mas este modelo tem ${q}` : ""}. ${recarregue}`;
  }
  return `Nada foi apagado: a lista chegou vazia ao servidor. ${recarregue}`;
}
export function textoServicoParcelaPaga(detalhe: string): string {
  const d = detalhe.trim();
  return `Não é possível excluir serviço com parcela já paga${d ? ` (${d})` : ""}. Para excluir, desmarque o pagamento no Financeiro antes.`;
}
// - P0409 `conflito_versao: observacoes_molde` (follow-up I3): a pessoa mexeu na Observação de Partes do Molde e outra pessoa
//   (Oficina/outra aba) gravou outro texto depois da carga — nada foi salvo.
export const TEXTO_MOLDE_CONFLITO =
  "Outra pessoa mudou a Observação de Partes do Molde depois que você abriu a tela. Nada foi salvo — recarregue a tela, confira o texto e salve de novo.";
// Deploy F / 71º (migration 999930): recebimento confirmado na Expedição trava as etapas anteriores. Duas recusas P0001 em ASCII com prefixo → texto PT (roda ANTES do ramo
// "P0001 = mensagem já em PT", senão o ASCII cru chegaria à tela):
//   `exp_recebimento_confirmado: …` — serviço até a costura, Explosão/corte, material/grade, origem ou "Devolver ao Desenvolvimento" de produto com o recebimento confirmado. Nada grava.
//   `exp_pre_nao_finalizado: …`    — o 1º Confirmar da Expedição sem o corte enviado, com o produto devolvido ao Desenvolvimento ou com serviço até a costura não finalizado. Nada grava.
export function mensagemExpTrava(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  if (msg.startsWith(PREFIXO_EXP_TRAVA)) return TEXTO_EXP_TRAVA;
  if (msg.startsWith(PREFIXO_EXP_PRE)) return TEXTO_EXP_PRE;
  return null;
}
export function mensagemCamada(code: string, msg: string): string | null {
  if (code === "P0409" && msg.startsWith("conflito_versao: observacoes_molde")) return TEXTO_MOLDE_CONFLITO;
  if (code !== "P0001") return null;
  if (msg.startsWith(PREFIXO_ESTADO_VAZIO)) {
    const [ent = "", num] = msg.slice(PREFIXO_ESTADO_VAZIO.length).trim().split(/\s+/);
    const n = Number(num);
    return textoEstadoVazio(ent, Number.isFinite(n) ? n : null);
  }
  if (msg.startsWith(PREFIXO_SERVICO_PARCELA_PAGA))
    return textoServicoParcelaPaga(msg.slice(PREFIXO_SERVICO_PARCELA_PAGA.length));
  return null;
}

// Paridade PA/PI (Task 3, nov/2026, 20261118120000): "Criar card" recusa produto de Revenda/Importado com status 'reprovado'.
// - P0001 `produto_reprovado_sem_card: <nome>` (ASCII no prefixo; o nome vem do cadastro): nada foi criado; a saída é voltar o produto a Pendente.
export const PREFIXO_PRODUTO_REPROVADO_SEM_CARD = "produto_reprovado_sem_card:";
export function mensagemProdutoReprovadoSemCard(code: string, msg: string): string | null {
  if (code !== "P0001" || !msg.startsWith(PREFIXO_PRODUTO_REPROVADO_SEM_CARD)) return null;
  const nome = msg.slice(PREFIXO_PRODUTO_REPROVADO_SEM_CARD.length).trim();
  return `${nome ? `O produto "${nome}" está reprovado` : "Este produto está reprovado"} — volte-o a Pendente para criar o card.`;
}

// Modularidade (out/2026, migrations 20261103100000..120000): recusas do servidor por MÓDULO desligado e por coleção com cards.
// - 42501 `modulo_desligado: a,b` (ASCII, `_exige_modulos`) → "Esta ação precisa do módulo A (e dos módulos A e B)…".
// - 42501 com o texto LEGADO "Módulo criacao não habilitado para esta loja" (checagens antigas que rodam antes do portão novo, e
//   as de outras RPCs): a mesma frase PT, com o rótulo do módulo (chave interna ou nome já em PT, como veio).
// - P0001 `colecao_com_cards: N` (otb_excluir_colecao) → quantos cards seguram a coleção.
// - 23503 ao excluir coleção ligada só por produto acabado/importado (a contagem do servidor olha os cards): a FK barra, texto PT.
export const TEXTO_COLECAO_EM_USO_POR_PRODUTO =
  "Esta coleção está em uso por produto(s) acabado(s) ou importado(s) — mova ou exclua esses produtos antes de excluir a coleção.";
const TEXTO_COLECAO_COM_CARDS_GENERICO = "Esta coleção tem cards no Planejamento — mova ou exclua os cards antes de excluir a coleção.";
export function textoColecaoComCards(n: number): string {
  const cards = n === 1 ? "1 card" : `${n} cards`;
  return `Esta coleção tem ${cards} no Planejamento — mova ou exclua os cards antes de excluir a coleção.`;
}
export function mensagemModularidade(code: string, msg: string): string | null {
  if (code === "42501" && msg.startsWith("modulo_desligado:")) {
    const chaves = chavesDoModuloDesligado(msg);
    return chaves.length ? textoAcaoPrecisaDeModulos(chaves) : null;
  }
  if (code === "42501") {
    // aceita também a forma SEM acento (`Modulo criacao nao habilitado…`, os RAISE ASCII da função de preço do comprado)
    const legado = /^M[oó]dulo (.+?) n[aã]o (?:est[aá] )?(?:habilitado|ativo)/.exec(msg);
    if (legado) {
      // chave interna ("criacao", "entrada_saida", "otb"…) → rótulo do catálogo; nome já em PT ("Produto Acabado (Revenda)") fica como veio.
      // "criacao/producao" (marcar_etapa_verificada) = DOIS módulos; "Estilo & Engenharia" = nome antigo de Criação (sku-previa).
      const rotulos = legado[1].split("/").map((parte) => {
        const bruto = parte.trim();
        const norm = bruto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const chave = norm === "estilo & engenharia" ? "criacao" : norm;
        return (MODULE_ROTULO as Record<string, string>)[chave] ?? bruto;
      }).filter(Boolean);
      return rotulos.length ? textoAcaoPrecisaDeModulos(rotulos) : null;
    }
  }
  if (code === "P0001" && msg.startsWith("colecao_com_cards:")) {
    const n = Number(/colecao_com_cards:\s*(\d+)/.exec(msg)?.[1]);
    return Number.isFinite(n) && n > 0 ? textoColecaoComCards(n) : TEXTO_COLECAO_COM_CARDS_GENERICO;
  }
  if (code === "23503") {
    const fk = /delete on table "colecoes" violates foreign key constraint "(produtos_acabados|produtos_importados|modelos)_colecao_id_fkey"/.exec(msg);
    if (fk) return fk[1] === "modelos" ? TEXTO_COLECAO_COM_CARDS_GENERICO : TEXTO_COLECAO_EM_USO_POR_PRODUTO;
  }
  return null;
}

// Urgentes R9 (Peça Teste, migrations 20261103192000..196000): recusas ASCII com prefixo `peca_teste_*:` → texto PT. Dois códigos
// são P0409 (`peca_teste_conflito`, `peca_teste_desatualizada` — a tela recarrega a seção e refaz o merge; o texto genérico de
// P0409 falaria de "registro", não da Peça Teste), `peca_teste_sem_login` é 42501 e os demais P0001. `peca_teste_fornecedor_travado`
// vem do salvar da Peça Teste E do gatilho da tentativa (reforma por tipo: trocar o fornecedor de uma tentativa aprovada). Reforma por TIPO
// (migrations 20261129120000+): `peca_teste_aprovar_meio`/`peca_teste_reabrir_meio` (P0001: há tentativas seguintes) e
// `peca_teste_fornecedor_categoria` (P0001: fornecedor não vinculado ao tipo de serviço).
export const MENSAGENS_PECA_TESTE = {
  peca_teste_conflito: "Outra pessoa salvou a Peça Teste deste card agora — conferimos as mudanças.",
  peca_teste_desatualizada: "O tipo de serviço mudou ou deixou de exigir peça teste — a Peça Teste foi recarregada.",
  peca_teste_sem_datas: "Preencha a Data de saída e a Data de entrada para aprovar ou reprovar.",
  peca_teste_historico: "Tentativa reprovada é só leitura.",
  peca_teste_aprovada_travada: "Peça aprovada: as datas ficam travadas. Desfaça a aprovação para mudar.",
  peca_teste_fornecedor_travado: "A peça teste deste serviço já foi aprovada com este fornecedor; para trocar, reabra a peça teste.",
  peca_teste_fornecedor_categoria: "Este fornecedor não está vinculado ao tipo de serviço. Vincule em Cadastro › Serviço ou escolha outro.",
  peca_teste_fornecedor_invalido: "Fornecedor de serviço inválido.",
  peca_teste_sem_fornecedor: "Escolha o fornecedor desta tentativa antes de aprovar ou reprovar a peça teste.",
  peca_teste_aprovar_meio: "Há tentativas seguintes: exclua-as antes de aprovar esta.",
  peca_teste_reabrir_meio: "Há tentativas seguintes: exclua-as antes de reabrir esta.",
  peca_teste_formato: "Não foi possível salvar a Peça Teste: os dados enviados estão incompletos. Recarregue o card e tente de novo.",
  peca_teste_modelo: "Este produto não foi encontrado (outra pessoa pode tê-lo excluído). Recarregue a tela.",
  peca_teste_sem_login: TEXTO_SESSAO_EXPIRADA,
} as const;
/** Mini explosão da Peça Teste (urg R11, migrations 20261103199000..199400): recusas ASCII `peca_teste_mini_*:` → texto PT. `peca_teste_mini_desatualizada`
 *  é P0409 (a tela relê, refaz o merge e confere as quantidades); as demais são P0001. Anti-drift contra as migrations: `peca-teste-mini-mensagens.test.ts`. */
export const MENSAGENS_PECA_TESTE_MINI = {
  peca_teste_mini_travada: "Baixa feita: a mini explosão está travada. Para mudar, apague a Data de saída e salve (a baixa é estornada).",
  peca_teste_mini_desatualizada: "O BOM ou a mini explosão mudou — conferimos as quantidades; confira e salve de novo.",
  peca_teste_mini_formato: "Não foi possível salvar a mini explosão: os dados enviados estão incompletos. Recarregue o card e tente de novo.",
  peca_teste_mini_tamanho_invalido: "O tamanho escolhido na mini explosão não está na grade da loja. Escolha outro tamanho.",
  peca_teste_mini_variante_invalida: "A cor ou a variante escolhida na mini explosão não é mais do BOM deste produto. Escolha de novo.",
  peca_teste_mini_fonte_invalida: "A OC ou o rolo escolhido na mini explosão não está disponível. Escolha de novo.",
  peca_teste_mini_baixa_imutavel: "A baixa de estoque da peça teste não se altera nem se apaga: para desfazer, apague a Data de saída e salve (o estorno entra como nova linha).",
  peca_teste_mini_sem_estoque: "A mini explosão (baixa de estoque da peça teste) precisa do módulo Entrada e Saída, que esta loja não tem.",
} as const;
/** FK dos ledgers de estoque que a peça teste usa (`estoque_peca_teste_baixas`, `estoque_tecido_baixas.peca_teste_tentativa_id`): excluir o
 *  aviamento/variante/insumo/cor que teve baixa de peça teste é barrado (histórico; nada de apagar o que saiu do estoque). */
export const TEXTO_ITEM_COM_BAIXA_PECA_TESTE = "Este item tem baixa de peça teste registrada e não pode ser excluído.";
const FK_BAIXA_PECA_TESTE = /update or delete on table "[a-z_]+" violates foreign key constraint "estoque_peca_teste_baixas_[a-z_]+_fkey"/;
/** `peca_teste_sem_datas` por TENTATIVA NOVA decidida (id nulo + aprovação): a tela agora desabilita a decisão nesse caso; este é o texto da rede. */
export const TEXTO_PECA_TESTE_NAO_SALVA = "A peça teste ainda não foi salva: salve as datas antes de aprovar ou reprovar.";
export function mensagemPecaTeste(code: string, msg: string): string | null {
  if (code !== "P0001" && code !== "P0409" && code !== "42501") return null;
  const m = /^(peca_teste_[a-z_]+):/.exec(msg);
  if (!m) return null;
  if (m[1] === "peca_teste_sem_datas" && /tentativa nova/.test(msg)) return TEXTO_PECA_TESTE_NAO_SALVA;
  return (MENSAGENS_PECA_TESTE as Record<string, string>)[m[1]] ?? (MENSAGENS_PECA_TESTE_MINI as Record<string, string>)[m[1]] ?? null;
}
/** 23503 ao excluir cadastro (aviamento, variante, insumo, cor) com baixa de peça teste no ledger. */
export function mensagemFkBaixaPecaTeste(code: string, msg: string): string | null {
  return code === "23503" && FK_BAIXA_PECA_TESTE.test(msg) ? TEXTO_ITEM_COM_BAIXA_PECA_TESTE : null;
}

// Botões Regerar REF (por card) e Regerar SKUs (lote da loja) — migrations 20261201100000..120000: recusas ASCII com prefixo → texto PT.
// P0001 = regra de negócio (400); 42501 = sem permissão (403); P0409 `previa_desatualizada: ref` = a REF/Formato mudou depois da prévia.
export const MENSAGENS_REGERAR = {
  ref_nao_interno: "Só produtos internos têm a REF regerada (revenda e importado têm REF própria).",
  ref_pulado_integracao: "Produto Integrável/Integrado na Integração: a REF e os SKUs ficam travados.",
  ref_pulado_exportado: "Produto que já foi exportado pela Integração: a REF e os SKUs não são regerados.",
  ref_nao_revelada: "A REF deste card ainda não foi revelada nesta etapa.",
  ref_sem_sigla: "Falta a categoria (e subcategoria) do card para montar a sigla da REF.",
  ref_sem_numero: "Este card ainda não recebeu a numeração automática — ela nasce ao entrar no Desenvolvimento.",
  ref_manual_confirmar: "A REF foi digitada à mão: confirme a troca antes de salvar.",
  previa_desatualizada_ref:
    "A REF ou os SKUs mudaram desde a prévia (outra pessoa mexeu, ou mudou a categoria, o Formato ou a grade). A prévia foi atualizada — confira e clique em Salvar de novo.",
  limite_pagina: "O lote pedido é grande demais. Tente de novo.",
  itens_invalidos: "Os produtos enviados para regerar são inválidos. Refaça a prévia e tente de novo.",
  loja_mudou: "A loja ativa mudou. Recarregue a página antes de regerar os SKUs.",
  sem_permissao_admin: "Só o administrador da loja regera os SKUs da loja inteira.",
  sem_permissao_modelo: "Você não tem acesso a este produto. Recarregue a tela.",
  loja_inativa: "Loja inativa ou sem loja — operação não permitida.",
} as const;
const PREFIXOS_REGERAR_P0001 = [
  "ref_nao_interno", "ref_pulado_integracao", "ref_pulado_exportado", "ref_nao_revelada", "ref_sem_sigla", "ref_sem_numero",
  "ref_manual_confirmar", "limite_pagina", "itens_invalidos", "loja_mudou",
] as const;
const PREFIXOS_REGERAR_42501 = ["sem_permissao_admin", "sem_permissao_modelo", "loja_inativa"] as const;
export function mensagemRegerar(code: string, msg: string): string | null {
  const m = /^([a-z_]+):/.exec(msg);
  if (code === "P0409" && msg.startsWith("previa_desatualizada: ref")) return MENSAGENS_REGERAR.previa_desatualizada_ref;
  if (!m) return null;
  if (code === "P0001" && (PREFIXOS_REGERAR_P0001 as readonly string[]).includes(m[1])) return MENSAGENS_REGERAR[m[1] as (typeof PREFIXOS_REGERAR_P0001)[number]];
  if (code === "42501" && (PREFIXOS_REGERAR_42501 as readonly string[]).includes(m[1])) return MENSAGENS_REGERAR[m[1] as (typeof PREFIXOS_REGERAR_42501)[number]];
  return null;
}

// Lançamento configurável (Cadastro › Atributos › Lançamentos, dez/2026; RPCs `lancamento_opcao_salvar`/`lancamento_opcao_excluir`): recusas P0001 em
// ASCII → texto PT. `lancamento_em_uso: N` = quantas OCORRÊNCIAS (cards, produtos, datas e semanas do OTB) usam o número — uma subcoleção do OTB pode
// contar 3 pelo mesmo lançamento; remover é RECUSADO enquanto houver uso. `lancamento_ultima_opcao` = a loja nunca fica sem lançamento.
export const MENSAGENS_LANCAMENTOS = {
  lancamento_nome_vazio: "Informe o nome do lançamento.",
  lancamento_nome_repetido: "Já existe um lançamento com este nome nesta loja. Escolha outro nome.",
  lancamento_nao_encontrado: "Este lançamento não existe mais. Recarregue a tela e confira a lista.",
  lancamento_ultima_opcao: "A loja precisa ter pelo menos um lançamento. Adicione outro antes de remover este (ou apenas renomeie).",
  lancamento_opcoes_desativado: "A lista de lançamentos está temporariamente bloqueada para edição. Tente de novo mais tarde.",
} as const;
export function textoLancamentoEmUso(n: number | null): string {
  const quem = n == null ? "" : n === 1 ? " (1 ocorrência)" : ` (${n} ocorrências)`;
  return `Este lançamento está em uso${quem} e não pode ser removido. Troque o lançamento desses registros antes (ou apenas renomeie).`;
}
// Mural em Estilo & Engenharia (Parte 3; migrations 20261231960000 e 20261231950000): prefixos ASCII das RPCs `mural_pedir_troca`/`mural_cancelar_troca`/`mural_decidir_troca` e das de adesivo, fotos e aparência (P0001, e 42501 para
// `mural_sem_permissao_autor`) → texto PT. Casa pelo começo do texto e SÓ no código do banco certo (um `P0001` nunca ganha o texto do 42501, nem o contrário); código que não é do Mural = null.
// Os 2 avisos da peça (`lancado`, `pendente_existe`) são os MESMOS da área do painel (`AVISO_PEGA`): a tela e o servidor falam igual. A peça lacrada deixou de bloquear (Task 16E; migration 980000): o servidor nem
// levanta mais `mural_troca_lacrado`, mas o texto fica (literal, já não é um `AVISO_PEGA`) caso um cliente velho o receba.
export const MENSAGENS_MURAL_P0001: Record<string, string> = {
  mural_troca_lacrado: "Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento.",
  mural_troca_lancado: AVISO_PEGA.lancada,
  mural_troca_pendente_existe: AVISO_PEGA.pendente,
  mural_troca_integracao: "Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.",
  mural_troca_card_mudou: "O card mudou desde o pedido. Peça a troca de novo.",
  mural_troca_destino_invalido: "O lançamento de destino não existe mais. Peça a troca de novo.",
  mural_troca_destino_igual: "A peça já está nesse lançamento.",
  mural_troca_ja_decidida: "Este pedido já foi decidido ou cancelado. Atualize o Mural.",
  // serve a quem PEDE e a quem RECUSA (o motivo é obrigatório nos dois; Task 16E): não fala "da recusa"
  mural_troca_motivo_obrigatorio: "Escreva o motivo.",
  // Confirmar o resultado (20261231970000): pendente ou cancelado não tem resultado a confirmar (a tela só oferece o botão com o resultado à mostra: é o quadro velho).
  mural_troca_sem_resultado: "Este pedido ainda não tem resultado para confirmar.",
  // Adesivos, fotos de referência e aparência (20261231950000). `mural_adesivo_invalido`, `mural_referencia_invalida` e `mural_aparencia_invalida` chegam com o detalhe depois dos dois pontos (`: posicao`, `: colecao`…):
  // a tela já impede quase todos; o que sobra é a coleção ou subcoleção que sumiu no meio, e a frase serve a todos.
  mural_adesivo_texto_vazio: "Escreva algo no adesivo.",
  mural_adesivo_texto_longo: "O adesivo aceita no máximo 500 caracteres.",
  mural_cor_invalida: "Escolha uma das cores do adesivo.",
  mural_adesivo_invalido: "Não foi possível colocar o adesivo aí: a coleção ou a subcoleção não existe mais, ou a posição é inválida. Atualize o Mural.",
  mural_referencia_invalida: "Não foi possível salvar as fotos de referência (a coleção ou a subcoleção não existe mais, ou o pedido veio inconsistente). Atualize o Mural e tente de novo.",
  mural_path_invalido: "Não foi possível gravar a foto enviada. Envie de novo.",
  mural_referencias_limite: "Fotos demais neste painel.",
  // a aparência (Task 12C): `mural_aparencia_invalida` tem uma frase por motivo (`MENSAGENS_MURAL_APARENCIA_INVALIDA`, abaixo); a de cá é a geral, que também serve a "duas pessoas criaram a 1ª aparência do mesmo alvo ao mesmo tempo"
  mural_aparencia_invalida: "Não foi possível gravar a aparência. Atualize o Mural e tente de novo.",
  mural_aparencia_duplicada: "Não foi possível gravar a aparência. Atualize o Mural e tente de novo.",
  mural_referencias_arranjo_duplicado: "Outra pessoa acabou de organizar estas fotos. Atualize o Mural e tente de novo.",
  // Vagas (20261231940000): a vaga do plano que já não está livre (outra pessoa a ocupou no Plan. Tecido no meio).
  mural_plano_vaga_indisponivel: "Essa vaga do Plan. Tecido não está mais livre. Escolha outra ou crie sem usar vaga do plano.",
  // o inverso (`_down`) da migration deixa as RPCs recusando com este código
  mural_desativado: "O Mural está temporariamente bloqueado para edição. Tente de novo mais tarde.",
};
// As 5 recusas do servidor que as frases de cima escrevem para quem PEDE a troca ("peça de novo") mudam de dono quando é quem APROVA que as lê na aba Aprovações: a saída dele é recusar o pedido
// (ou, no lacre e na Integração, desfazer o que travou). Os outros códigos dizem o mesmo para os dois e ficam como estão.
export const MENSAGENS_MURAL_APROVAR: Record<string, string> = {
  mural_troca_lacrado: "A peça foi lacrada depois do pedido. Recuse o pedido ou peça para reabrirem o lacrado.",
  mural_troca_lancado: "A peça já foi lançada. Recuse o pedido.",
  mural_troca_integracao: "A peça foi enviada à Integração depois do pedido. Recuse o pedido ou desfaça o envio.",
  mural_troca_card_mudou: "O card mudou de lugar depois do pedido. Recuse este pedido.",
  mural_troca_destino_invalido: "O lançamento de destino não existe mais. Recuse este pedido.",
};
const TEXTO_MURAL_ADESIVO_TAMANHO = "Tamanho fora do limite do adesivo.";
// Fotos de referência (Task 12B): o P0409 `conflito_versao: mural_referencias` (outra pessoa arrumou o painel: a janela é refeita) e os 2 erros que o PRÓPRIO envio levanta, sem código do banco (`Error("mural_foto_invalida")`: o tipo final não é uma
// imagem que o navegador mostre; `Error("mural_foto_grande")`: mais de 8 MB mesmo reduzida; ver `referencias-upload.ts`).
export const TEXTO_MURAL_REFERENCIAS_CONFLITO = "Outra pessoa arrumou as fotos deste painel agora há pouco. A janela foi atualizada: confira e salve de novo.";
export const TEXTO_MURAL_FOTO_INVALIDA = "Não foi possível usar esta foto. Envie JPG, PNG ou WebP.";
export const TEXTO_MURAL_FOTO_GRANDE = "Foto grande demais (máximo de 8 MB depois de reduzida).";
// O Salvar sabe QUAL foto não serviu: o erro vem como `mural_foto_invalida: <nome>` / `mural_foto_grande: <nome>` (nome do arquivo que a pessoa escolheu) e o texto diz o nome. Sem nome, valem os dois textos de cima.
const textoMuralFotoInvalidaNome = (nome: string) => `Não deu para usar a foto ${nome}: envie JPG, PNG ou WebP.`;
/** Arquivos que a janela das fotos recusa ao ESCOLHER (PDF, SVG, o que não é imagem): diz o nome de cada um (até 3; o resto vira "e mais N"). Um só = a mesma frase de `mural_foto_invalida: <nome>`. */
export function textoFotosRecusadas(nomes: readonly string[]): string {
  const limpos = nomes.map((n) => n.trim()).filter((n) => n !== "");
  if (limpos.length === 0) return TEXTO_MURAL_FOTO_INVALIDA;
  if (limpos.length === 1) return textoMuralFotoInvalidaNome(limpos[0]);
  const mostrados = limpos.slice(0, 3).join(", ");
  const resto = limpos.length - 3;
  return `Não deu para usar estas fotos: ${mostrados}${resto > 0 ? ` e mais ${resto}` : ""}. Envie JPG, PNG ou WebP.`;
}
const textoMuralFotoGrandeNome = (nome: string) => `Não deu para usar a foto ${nome}: ela passa de 8 MB mesmo depois de reduzida.`;
// Aparência (Task 12C): o P0409 `conflito_versao: mural_aparencia` (outra pessoa mudou a aparência do mesmo alvo: a janela continua aberta com o que a pessoa escolheu) e uma frase por motivo de `mural_aparencia_invalida: <motivo>`.
// A tela já impede quase todos; o que sobra chega em aba velha, cliente de fora ou coleção/subcoleção que sumiu no meio. `vazia` (4 campos nulos) e motivo novo ou ausente caem na frase geral (`MENSAGENS_MURAL_P0001`).
export const TEXTO_MURAL_APARENCIA_CONFLITO = "Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.";
const TEXTO_MURAL_APARENCIA_COR = "Cor inválida. Escolha uma cor da paleta ou use o formato #rrggbb.";
const TEXTO_MURAL_APARENCIA_LETRA = "Opção de letra inválida. Atualize a página e tente de novo.";
const TEXTO_MURAL_APARENCIA_SUMIU = "Esta coleção ou subcoleção não existe mais. Atualize o Mural.";
export const MENSAGENS_MURAL_APARENCIA_INVALIDA: Record<string, string> = {
  cor_fundo: TEXTO_MURAL_APARENCIA_COR,
  cor_titulo: TEXTO_MURAL_APARENCIA_COR,
  cores: TEXTO_MURAL_APARENCIA_COR,
  fonte: TEXTO_MURAL_APARENCIA_LETRA,
  tamanho: TEXTO_MURAL_APARENCIA_LETRA,
  colecao: TEXTO_MURAL_APARENCIA_SUMIU,
  subcolecao: TEXTO_MURAL_APARENCIA_SUMIU,
  alvo: TEXTO_MURAL_APARENCIA_SUMIU,
};
const TEXTO_MURAL_SEM_PERMISSAO_AUTOR = "Só quem criou (ou quem administra a loja) pode fazer isso.";
const TEXTO_MURAL_PLANO_SEM_PERMISSAO = "Você não pode usar vaga do Plan. Tecido (falta a permissão de editá-lo). Crie o card sem usar vaga do plano.";
// `mural_vaga_invalida` chega com o MOTIVO depois dos dois pontos (`: artigo`, `: card`…; migration 20261231940000): cada motivo tem a sua frase; motivo novo ou ausente cai na geral.
const TEXTO_MURAL_VAGA_INVALIDA_GERAL = "Não foi possível usar esta vaga. Atualize o Mural e tente de novo.";
export const MENSAGENS_MURAL_VAGA_INVALIDA: Record<string, string> = {
  colecao: "A coleção desta vaga não existe mais. Atualize o Mural.",
  subcolecao: "A subcoleção desta vaga não existe mais. Atualize o Mural.",
  artigo: "Esta vaga está sem tecido. Exclua a vaga e crie outra.",
  semana: "O lançamento desta vaga não é válido. Atualize o Mural.",
  nome: "O nome provisório da vaga aceita no máximo 200 caracteres.",
  repeticao: "Uma vaga de Repetição não vira card novo: escolha o card base da repetição.",
  novidade: "Uma vaga de Novidade vira card novo, não repetição. Atualize o Mural.",
  // a repetição fica no quadro: o card base foi copiado, mas a cópia não é "deste lugar" (versão 2+, criada depois da vaga, mesma subcoleção e mesmo lançamento)
  card: "Este card não serve para esta vaga: ele precisa ser uma cópia (versão 2 em diante) criada depois da vaga, na mesma subcoleção e no mesmo lançamento. A vaga continua no quadro.",
};
/** `leitor` = quem lê a recusa: `pedir` (padrão: quem pede ou cancela a troca) ou `aprovar` (quem decide o pedido na aba Aprovações: as 5 recusas de `MENSAGENS_MURAL_APROVAR` dizem a saída dele). */
export function mensagemMural(code: string, msg: string, leitor: "pedir" | "aprovar" = "pedir"): string | null {
  // as fotos de referência (Task 12B) e a aparência (Task 12C): o conflito de versão tem prefixo `conflito_versao:` (não `mural_`) e os 2 erros do envio da foto não têm código
  if (code === "P0409") {
    const m409 = msg.trim();
    return /^conflito_versao:\s*mural_referencias\b/.test(m409) ? TEXTO_MURAL_REFERENCIAS_CONFLITO : /^conflito_versao:\s*mural_aparencia\b/.test(m409) ? TEXTO_MURAL_APARENCIA_CONFLITO : null;
  }
  if (code === "") {
    const foto = /^(mural_foto_invalida|mural_foto_grande)(?::\s*([\s\S]*))?$/.exec(msg.trim());
    if (!foto) return null;
    const nome = (foto[2] ?? "").trim();
    if (foto[1] === "mural_foto_invalida") return nome ? textoMuralFotoInvalidaNome(nome) : TEXTO_MURAL_FOTO_INVALIDA;
    return nome ? textoMuralFotoGrandeNome(nome) : TEXTO_MURAL_FOTO_GRANDE;
  }
  const achado = /^(mural_[a-z_]+)\b(?::\s*([a-z_]+))?/.exec(msg.trim());
  const codigo = achado?.[1];
  if (!codigo) return null;
  if (code === "42501") return codigo === "mural_sem_permissao_autor" ? TEXTO_MURAL_SEM_PERMISSAO_AUTOR : codigo === "mural_plano_sem_permissao" ? TEXTO_MURAL_PLANO_SEM_PERMISSAO : null;
  if (code !== "P0001") return null;
  if (codigo === "mural_vaga_invalida") {
    const motivo = achado?.[2] ?? "";
    return Object.prototype.hasOwnProperty.call(MENSAGENS_MURAL_VAGA_INVALIDA, motivo) ? MENSAGENS_MURAL_VAGA_INVALIDA[motivo] : TEXTO_MURAL_VAGA_INVALIDA_GERAL;
  }
  // a aparência inválida: uma frase por motivo (cor, letra, lugar que sumiu); `vazia`, motivo novo ou ausente caem na geral (`MENSAGENS_MURAL_P0001`)
  if (codigo === "mural_aparencia_invalida" && Object.prototype.hasOwnProperty.call(MENSAGENS_MURAL_APARENCIA_INVALIDA, achado?.[2] ?? "")) return MENSAGENS_MURAL_APARENCIA_INVALIDA[achado![2]];
  // o tamanho do adesivo fora de 128–480 × 96–480 (20261231990000): a tela já prende nos limites; só chega em aba velha ou cliente de fora
  if (codigo === "mural_adesivo_invalido" && achado?.[2] === "tamanho") return TEXTO_MURAL_ADESIVO_TAMANHO;
  if (leitor === "aprovar" && Object.prototype.hasOwnProperty.call(MENSAGENS_MURAL_APROVAR, codigo)) return MENSAGENS_MURAL_APROVAR[codigo];
  return Object.prototype.hasOwnProperty.call(MENSAGENS_MURAL_P0001, codigo) ? MENSAGENS_MURAL_P0001[codigo] : null;
}

export function mensagemLancamentos(code: string, msg: string): string | null {
  if (code !== "P0001") return null;
  const m = /^(lancamento_[a-z_]+)\b:?\s*(.*)$/s.exec(msg.trim());
  if (!m) return null;
  if (m[1] === "lancamento_em_uso") {
    const n = Number(/^\d+/.exec(m[2])?.[0]);
    return textoLancamentoEmUso(Number.isFinite(n) ? n : null);
  }
  return Object.prototype.hasOwnProperty.call(MENSAGENS_LANCAMENTOS, m[1]) ? MENSAGENS_LANCAMENTOS[m[1] as keyof typeof MENSAGENS_LANCAMENTOS] : null;
}

// Fechamento de custo/preço (dez/2026; migrations 20261221*): prefixos ASCII das RPCs `fechar_*`/`reabrir_*` (P0001/42501) e dos gatilhos de trava
// (42501) → texto PT. `custo_fechado`/`preco_fechado` chegam também de dentro do Salvar do Sheet (`salvar_card_planejamento`) — a tela já trava o
// que o servidor recusaria, então só aparecem em aba velha ou corrida (fechou no meio da edição).
export const MENSAGENS_FECHAMENTO = {
  custo_fechado: "O custo deste produto está fechado — reabra o custo (em Preço e Custos) para alterar a ficha, a grade ou a mão de obra.",
  fechamento_so_por_rpc: "O fechamento de custo e de preço só muda pelos botões Fechar e Reabrir da seção Preço e Custos.",
  preco_fechado: "Este preço está fechado — reabra o preço (em Preço e Custos) para alterá-lo.",
  preco_sem_delegacao: "Você não tem permissão para conceder preço/fechamento de custo ou preço — peça a quem já tem.",
  papel_so_por_rpc: "O papel do usuário só muda pela tela de Gerenciar Usuários.",
  custo_nao_fechado: "Feche o custo antes de fechar o preço.",
  custo_pendente: "O custo ainda está sendo recalculado. Salve o card e tente de novo em instantes.",
  canal_invalido: "Canal de preço inválido (use varejo ou atacado).",
  fechar_sem_permissao_custo: "Você não tem permissão para fechar ou reabrir o custo.",
  fechar_sem_permissao_preco: "Você não tem permissão para fechar ou reabrir o preço.",
  fechar_sem_permissao: "Você não tem permissão para fechar ou reabrir o custo ou o preço.",
} as const;
export function mensagemFechamento(code: string, msg: string): string | null {
  const t = msg.trim();
  if (code === "42501") {
    if (/^custo_fechado\b/.test(t)) return MENSAGENS_FECHAMENTO.custo_fechado;
    if (/^fechamento_so_por_rpc\b/.test(t)) return MENSAGENS_FECHAMENTO.fechamento_so_por_rpc;
    if (/^preco_fechado\b/.test(t)) return MENSAGENS_FECHAMENTO.preco_fechado;
    if (/^preco_sem_delegacao\b/.test(t)) return MENSAGENS_FECHAMENTO.preco_sem_delegacao;
    if (/^papel_so_por_rpc\b/.test(t)) return MENSAGENS_FECHAMENTO.papel_so_por_rpc;
    if (/^fechar_sem_permissao\b/.test(t)) {
      const alvo = /^fechar_sem_permissao:\s*(custo|preco)\b/.exec(t)?.[1];
      return alvo === "custo" ? MENSAGENS_FECHAMENTO.fechar_sem_permissao_custo
        : alvo === "preco" ? MENSAGENS_FECHAMENTO.fechar_sem_permissao_preco
          : MENSAGENS_FECHAMENTO.fechar_sem_permissao;
    }
    return null;
  }
  if (code === "P0001") {
    if (/^custo_nao_fechado\b/.test(t)) return MENSAGENS_FECHAMENTO.custo_nao_fechado;
    if (/^custo_pendente\b/.test(t)) return MENSAGENS_FECHAMENTO.custo_pendente;
    if (/^canal_invalido\b/.test(t)) return MENSAGENS_FECHAMENTO.canal_invalido;
  }
  return null;
}

// Lacrado (dez/2026; migrations 20261231470000/480000): as 5 recusas do banco (ASCII, prefixo → texto PT). `lacrado_grade_travada` (42501) leva em
// `details` o NOME de quem lacrou (vazio no lacrado antigo): o texto é o mesmo da faixa da tela (`textoGradeLacrada`). Vem de dentro do Salvar do
// Sheet, do Plan. Tecido, do produto comprado, da importação e da edição em massa — a tela já trava o que o servidor recusaria, então só aparece em
// aba velha ou corrida (lacrou no meio da edição). ⚠️ Fica ANTES de `mensagemFechamento`: `fechar_sem_permissao: lacrado` casaria o texto genérico
// do custo/preço.
export const MENSAGENS_LACRADO = {
  lacrado_so_por_rpc: "O lacrado só muda pelo botão Fechar ou Reabrir do card.",
  lacrado_reprovado: "Produto reprovado não pode ser fechado.",
  lacrado_sem_grade: "Preencha a grade do produto antes de fechar.",
  fechar_sem_permissao: MOTIVO_LACRADO_SEM_PERMISSAO,
} as const;
/** Núcleo da tradução (código + texto + nome de quem lacrou); `null` quando não é recusa do lacrado. */
export function textoRecusaLacrado(code: string, msg: string, detalhe?: string | null): string | null {
  const t = msg.trim();
  if (code === "42501") {
    if (/^lacrado_so_por_rpc\b/.test(t)) return MENSAGENS_LACRADO.lacrado_so_por_rpc;
    if (/^lacrado_grade_travada\b/.test(t)) return textoGradeLacrada({ porNome: detalhe ?? null });
    if (/^fechar_sem_permissao:\s*lacrado\b/.test(t)) return MENSAGENS_LACRADO.fechar_sem_permissao;
    return null;
  }
  if (code === "P0001") {
    if (/^lacrado_reprovado\b/.test(t)) return MENSAGENS_LACRADO.lacrado_reprovado;
    if (/^lacrado_sem_grade\b/.test(t)) return MENSAGENS_LACRADO.lacrado_sem_grade;
  }
  return null;
}
export function mensagemLacrado(e: unknown): string | null {
  const detalhe = (e as any)?.details ?? (e as any)?.error?.details;
  const dica = (e as any)?.hint ?? (e as any)?.error?.hint;
  const pedido = textoRecusaLacradoDoProduto(getCode(e), getMessage(e), typeof detalhe === "string" ? detalhe : null, typeof dica === "string" ? dica : null);
  if (pedido) return pedido;
  return textoRecusaLacrado(getCode(e), getMessage(e), typeof detalhe === "string" ? detalhe : null);
}

// Lacrado × produto: recusas do banco que trazem o NOME do produto no HINT e quem lacrou no DETAIL (vazio no lacrado antigo). Sem o HINT o texto sai sem o nome.
//   - `lacrado_pedido_travado` (42501) e `lacrado_pedido_difere` (P0001): pedido da OC do comprado (migration 20261231510000);
//   - `lacrado_card_excluir` (42501): excluir o card de um produto lacrado.
export function textoRecusaLacradoDoProduto(code: string, msg: string, detalhe?: string | null, dica?: string | null): string | null {
  const t = msg.trim();
  const produto = typeof dica === "string" ? dica.trim() : "";
  if (code === "42501" && /^lacrado_pedido_travado\b/.test(t)) {
    const texto = textoPedidoLacrado({ porNome: detalhe ?? null });
    return produto ? `${produto}: ${texto}` : texto;
  }
  if (code === "P0001" && /^lacrado_pedido_difere\b/.test(t)) return textoPedidoDifere(produto);
  if (code === "42501" && /^lacrado_card_excluir\b/.test(t)) {
    const texto = textoCardLacradoNaoExclui({ porNome: detalhe ?? null });
    return produto ? `${produto}: ${texto}` : texto;
  }
  return null;
}

/**
 * A recusa `lacrado_pedido_travado` quando a AÇÃO era tirar o produto da OC (desvincular no card ou "Tirar da OC" na tela da OC): em vez do texto de
 * "mudar o pedido", diz QUAL produto está lacrado (HINT; pode ser outro da mesma OC) e quem lacrou (DETAIL); sem HINT, o `motivo` (o mesmo do botão desabilitado). Outro erro = `null` (quem chama usa `mensagemErro`).
 * Para EXCLUIR a OC, ver `mensagemRecusaExcluirOc`.
 */
export function mensagemRecusaTirarDaOc(e: unknown, motivo: string): string | null {
  if (getCode(e) !== "42501" || !/^lacrado_pedido_travado\b/.test(getMessage(e).trim())) return null;
  const detalhe = (e as any)?.details ?? (e as any)?.error?.details;
  const dica = (e as any)?.hint ?? (e as any)?.error?.hint;
  if (typeof dica !== "string" || !dica.trim()) return motivo;
  return textoLacradoNaoSaiDaOc({ produto: dica, porNome: typeof detalhe === "string" ? detalhe : null });
}

/**
 * A mesma recusa `lacrado_pedido_travado` quando a AÇÃO era EXCLUIR a OC: o texto de excluir, com o nome do produto (HINT) e quem lacrou (DETAIL). Outro erro = `null`.
 */
export function mensagemRecusaExcluirOc(e: unknown): string | null {
  if (getCode(e) !== "42501" || !/^lacrado_pedido_travado\b/.test(getMessage(e).trim())) return null;
  const detalhe = (e as any)?.details ?? (e as any)?.error?.details;
  const dica = (e as any)?.hint ?? (e as any)?.error?.hint;
  return textoLacradoNaoExcluiOc({ produto: typeof dica === "string" ? dica : null, porNome: typeof detalhe === "string" ? detalhe : null });
}

function getCode(e: any): string {
  return String(e?.code ?? e?.error?.code ?? e?.cause?.code ?? "");
}
function getMessage(e: any): string {
  if (typeof e === "string") return e;
  return String(e?.message ?? e?.error?.message ?? e?.error_description ?? e?.msg ?? "");
}

/** O texto (já em minúsculas) é de uma falha de REDE? (o pedido pode nem ter chegado ao servidor, ou ter chegado e a resposta se perdeu) — a lista única de `traduzPadrao` e de `ehFalhaDeConexao`. */
function ehTextoDeRede(m: string): boolean {
  return m.includes("failed to fetch") || m.includes("networkerror") || m.includes("network request failed") ||
    m.includes("load failed") || m.includes("the network connection was lost") ||
    m.includes("connection appears to be offline") || m === "cancelled" || m === "canceled";
}

/** O erro é uma falha de conexão (sem resposta do servidor)? Quem grava (Salvar que refaz a baixa) usa isto para NÃO dizer "nada foi salvo": a resposta pode ter se perdido depois de gravar. */
export function ehFalhaDeConexao(e: unknown): boolean {
  return ehTextoDeRede(getMessage(e).toLowerCase());
}

// Traduz mensagens em inglês conhecidas quando não há código confiável.
function traduzPadrao(msg: string): string | null {
  const m = msg.toLowerCase();
  if (!m) return null;
  if (m.includes("violates foreign key") || m.includes("still referenced")) return POR_CODIGO["23503"];
  if (m.includes("duplicate key") || m.includes("unique constraint")) return POR_CODIGO["23505"];
  // Colisão de e-mail vinda do Auth (GoTrue) — chega em inglês, sem SQLSTATE.
  if (m.includes("already registered") || m.includes("already been registered") ||
      m.includes("email_exists") || (m.includes("email") && m.includes("already")))
    return "Já existe uma conta com este e-mail.";
  if (m.includes("null value") && m.includes("not-null")) return POR_CODIGO["23502"];
  if (m.includes("violates check constraint")) return POR_CODIGO["23514"];
  if (m.includes("row-level security") || m.includes("row level security"))
    return "Você não tem permissão para esta ação nesta loja.";
  if (m.includes("permission denied") || m.includes("not authorized") || m.includes("insufficient privilege"))
    return POR_CODIGO["42501"];
  if (m.includes("jwt") || m.includes("not authenticated") || m.includes("invalid token") || m.includes("token is expired"))
    return TEXTO_SESSAO_EXPIRADA;
  // Falha de REDE (o pedido nem chegou ao servidor) vem como TypeError sem SQLSTATE, com texto que varia por
  // navegador: Chrome/Firefox "failed to fetch"/"NetworkError"; Safari "load failed", "the network connection was
  // lost" e, quando o pedido é cancelado por queda de rede, "cancelled". Sem isto, uma queda no Safari caía no
  // fallback genérico da tela ("Erro ao salvar"), como se o servidor tivesse recusado (pendência #6 do 5º deploy).
  if (ehTextoDeRede(m)) return "Falha de conexão. Verifique sua internet e tente novamente.";
  if (m.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  return null;
}

// A mensagem já parece português? (evita devolver texto cru em inglês).
const PARECE_PT =
  /[áàâãéêíóôõúüç]|\b(n[aã]o|j[aá]|usu[aá]rio|loja|rolo|estoque|parcela|tecido|erro|inv[aá]lid|obrigat[oó]ri|permiss|registro|excluir|salvar|nenhum|quantidade|metragem)\b/i;

/** O texto do erro de quem APROVA um pedido de troca (aba Aprovações): as recusas do servidor que dependem do ponto de vista saem com a saída de quem aprova (`MENSAGENS_MURAL_APROVAR`); o resto é o `mensagemErro` de sempre. */
export function mensagemErroAoAprovar(e: unknown, fallback?: string): string {
  return mensagemMural(getCode(e), getMessage(e), "aprovar") ?? mensagemErro(e, fallback);
}

/**
 * O texto do erro de um gesto que NÃO move o card mas pode levar a recusa de mover (`obrigatorios_faltando_mover`): "Para continuar, preencha: X" em vez de "Para sair desta etapa".
 * Vale para religar a Ordem de Criação, tirar do Reprovado no Plan. Tecido e o Salvar do Sheet. Qualquer outro erro é o `mensagemErro` de sempre. O arraste e o "Mover para…" seguem no `mensagemErro`.
 */
export function mensagemErroAoContinuar(e: unknown, fallback?: string): string {
  if (faltasDoErro(e)?.tipo === "mover") {
    const texto = mensagemObrigatorios("P0001", getMessage(e), "continuar"); // direto (não `mensagemErro`): recusa esperada não vai para o console do dev
    if (texto) return texto;
  }
  return mensagemErro(e, fallback);
}

// Deploy E (b), Tarefa 12 (20261231999807): excluir PRODUTO (Acabado/Importado) com grade real (recebido ou CQ confirmado), mesmo sem OC: `P0001 produto_com_grade_real` (ASCII), HINT = nome do produto
// (vazio para quem é de outra loja). Com o nome, ele vai na frente (molde do Lacrado); sem, a frase sozinha. Item recebido com OC segue pela recusa de sempre ("Desvincule a OC …"). ANTES do ramo "P0001 = já em PT".
export const TEXTO_PRODUTO_COM_GRADE_REAL = "Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.";
/** O reconhecimento da recusa `produto_com_grade_real` (P0001 + o código na frente da mensagem): um só lugar, usado pela frase e pelo `ehRecusaExcluirProdutoComOcOuGradeReal`. */
function ehRecusaProdutoComGradeReal(e: unknown): boolean {
  return getCode(e) === "P0001" && /^produto_com_grade_real\b/.test(getMessage(e).trim());
}
export function mensagemProdutoComGradeReal(e: unknown): string | null {
  if (!ehRecusaProdutoComGradeReal(e)) return null;
  const dica = (e as any)?.hint ?? (e as any)?.error?.hint;
  const nome = typeof dica === "string" ? dica.trim() : "";
  return nome ? `${nome}: ${TEXTO_PRODUTO_COM_GRADE_REAL}` : TEXTO_PRODUTO_COM_GRADE_REAL;
}

/**
 * A recusa de EXCLUIR produto é a de OC ou de grade real (tela com o estado velho: a OC chegou ou o item foi recebido depois de a tela abrir)? Duas formas, ambas `P0001`:
 * `produto_com_grade_real` (999807) e o texto do núcleo "Desvincule a OC <nº> antes de excluir." (sem código; o núcleo é fixado por md5). Quem exclui refaz o cache nos dois (T18, M6 da T16).
 */
export function ehRecusaExcluirProdutoComOcOuGradeReal(e: unknown): boolean {
  if (ehRecusaProdutoComGradeReal(e)) return true;
  return getCode(e) === "P0001" && /^Desvincule a OC .+ antes de excluir\.?$/.test(getMessage(e).trim());
}

export function mensagemErro(e: unknown, fallback?: string): string {
  // Validação do próprio front (RecusaEsperadaError): o texto já é o final em PT — devolve direto,
  // mesmo sem acento (PARECE_PT não pode engoli-lo). Não afrouxa PARECE_PT para o resto.
  if (e instanceof RecusaEsperadaError && e.message) return e.message;
  const code = getCode(e);
  const msg = getMessage(e);
  // Recusas ESPERADAS (P-137: pré-checagem do front ou P0001 do gatilho) não são erro do sistema: não vão pro console.
  const recusaEsperada = e instanceof RecusaEsperadaError
    || (code === "P0001" && msg.startsWith(PREFIXO_CATEGORIA_ACESSORIO_PEDIDO));
  if (import.meta.env.DEV && !recusaEsperada) console.error(e);

  // Auditoria global: o banco respondeu com uma forma que o leitor não entende (`RespostaAuditoriaInvalida`) — o texto já é o final em PT (sem o motivo técnico). Reconhece pelo TIPO,
  // não pelo texto: mudar a frase não manda a pessoa para o texto genérico.
  if (e instanceof RespostaAuditoriaInvalida) return e.message;

  // "Tamanho em" nos cards (20261014100000): recusa em ASCII (padrão das mensagens novas) → texto PT.
  if (code === "P0001" && msg.startsWith(PREFIXO_TAMANHO_INVALIDO)) return TEXTO_TAMANHO_INVALIDO;
  // NCM só com 8 números (20261229100000, gatilho `trg_ncm_digitos` de modelos/artigos/aviamentos): `P0001 ncm_invalido: precisa ter 8 numeros`
  // (ASCII) → o texto PT único da tela (`MSG_NCM_INVALIDO`, fonte `@/lib/ncm`).
  if (code === "P0001" && msg.startsWith(PREFIXO_NCM_INVALIDO)) return MSG_NCM_INVALIDO;
  // Tonalidade obrigatória em Cor apelido (20261231820000, gatilho `trg_cores_apelido_tonalidade`): `P0001 tonalidade_obrigatoria: ...` (ASCII) → PT-BR.
  const ton = mensagemTonalidade(code, msg);
  if (ton) return ton;
  // Códigos SKU automáticos de 2 caracteres + unicidade por loja (Deploy D Item 0, 20261231920000): `P0001 codigo_sku_duplicado:|codigo_sku_tam_max:|codigo_sku_esgotado:` → PT-BR.
  const codSkuDetalhe = (e as any)?.details ?? (e as any)?.error?.details;
  const codSku = mensagemCodigoSku(code, msg, typeof codSkuDetalhe === "string" ? codSkuDetalhe : null);
  if (codSku) return codSku;
  if (code === "P0001" && msg.startsWith(PREFIXO_ETAPA_SEM_COTACAO)) return TEXTO_ETAPA_SEM_COTACAO; // P-207 A (L8)
  const versao = mensagemVersao(code, msg);
  if (versao) return versao;

  // Mural (Parte 3): `mural_troca_*` (P0001) e `mural_sem_permissao_autor` (42501) → texto PT, ANTES dos ramos genéricos (o 42501 sem texto próprio e o "P0001 já vem em PT").
  const mural = mensagemMural(code, msg);
  if (mural) return mural;

  // Auditoria global + troca de acesso (`auditoria_*`, `acesso_*`, `sem_permissao_ver: auditoria`): casa pelo começo do texto, com ou sem código,
  // e guarda a nota depois do " — ". ANTES do `mensagemSegS3` (texto genérico de estoque) e do ramo "P0001 = já em PT".
  const auditoria = mensagemAuditoria(code, msg);
  if (auditoria) return auditoria;

  // P-137 A (20261017100000): produto com pedido não troca entre Acessórios e outro grupo pela Categoria do card —
  // recusa ASCII com prefixo (do gatilho fn_modelo_espelho_categoria OU da pré-checagem do front) → texto PT.
  if (code === "P0001" && msg.startsWith(PREFIXO_CATEGORIA_ACESSORIO_PEDIDO)) return TEXTO_CATEGORIA_ACESSORIO_PEDIDO;

  // OC de Aviamento (L9): cor obrigatória / preço negativo — prefixos ASCII (P0001) → texto PT.
  const ocAviamento = mensagemOcAviamento(code, msg);
  if (ocAviamento) return ocAviamento;

  // OC de Tecido › Entrada: a coleção escolhida não é desta loja / não existe mais (P0001, ASCII) → texto PT (antes do ramo "P0001 = já em PT").
  const entradaOc = mensagemEntradaOc(code, msg);
  if (entradaOc) return entradaOc;

  // Contas certas: prefixos ASCII (P0001) e 42501 sem acento das RPCs novas → texto PT.
  const contasCertas = mensagemContasCertas(code, msg);
  if (contasCertas) return contasCertas;

  // urg R2 T12: insumos padrão na criação do card (salvar_insumos_iniciais) — prefixos ASCII (P0001) → texto PT.
  const insumosIniciais = mensagemInsumosIniciais(code, msg);
  if (insumosIniciais) return insumosIniciais;

  // Leves L3: prefixos ASCII (P0001) do reprovado na Explosão e do Formato da REF → texto PT.
  const levesL3 = mensagemLevesL3(code, msg);
  if (levesL3) return levesL3;

  // Campos obrigatórios em 2 níveis (Deploy E, item a): faltas ao gravar/enviar/mover, portas de criação, Editar em massa e configuração → texto PT (antes do ramo "P0001 = já em PT").
  const obrigatorios = mensagemObrigatorios(code, msg);
  if (obrigatorios) return obrigatorios;

  // Urgentes R9: Peça Teste (`peca_teste_*:`, P0001/P0409/42501) → texto PT (antes do P0409 genérico e do ramo "P0001 = já em PT").
  const pecaTeste = mensagemPecaTeste(code, msg);
  if (pecaTeste) return pecaTeste;
  const fkPecaTeste = mensagemFkBaixaPecaTeste(code, msg);
  if (fkPecaTeste) return fkPecaTeste;

  // Botões Regerar REF / Regerar SKUs: prefixos ASCII (P0001/42501/P0409 `previa_desatualizada: ref`) → texto PT (antes do P0409 genérico e do ramo "P0001 = já em PT").
  const regerar = mensagemRegerar(code, msg);
  if (regerar) return regerar;

  // Lançamento configurável: prefixos ASCII (P0001) das RPCs de Cadastro › Atributos › Lançamentos → texto PT (antes do ramo "P0001 = já em PT").
  const lancamentos = mensagemLancamentos(code, msg);
  if (lancamentos) return lancamentos;

  // Lacrado: as 5 recusas ASCII do fechar/reabrir e da grade travada → texto PT. ANTES do fechamento de custo/preço (`fechar_sem_permissao: lacrado`
  // casaria o texto genérico dele) e do ramo "P0001 = já em PT".
  const lacrado = mensagemLacrado(e);
  if (lacrado) return lacrado;

  // Excluir card com produto em pedido de compra (Deploy E b, 20261231999803): `42501 card_com_oc` com o nº da OC no DETAIL → a frase do dono (ANTES do 42501 genérico "sem permissão").
  const cardComOc = mensagemCardComOc(e);
  if (cardComOc) return cardComOc;

  // Excluir produto com grade real (Deploy E b, 20261231999807): `P0001 produto_com_grade_real`, HINT = nome do produto → frase do dono (ANTES do ramo "P0001 = já em PT", que mostraria o ASCII cru).
  const produtoGradeReal = mensagemProdutoComGradeReal(e);
  if (produtoGradeReal) return produtoGradeReal;

  // Fechamento de custo/preço: prefixos ASCII (P0001/42501) das RPCs de fechar/reabrir e dos gatilhos de trava → texto PT (antes do ramo "P0001 = já em PT").
  const fechamento = mensagemFechamento(code, msg);
  if (fechamento) return fechamento;
  // Preço do comprado no Salvar do Sheet (`salvar_card_comprado_com_preco`, Task 9B): prefixos ASCII → texto PT (antes do ramo "P0001 = já em PT").
  const precoComprado = mensagemPrecoComprado(code, msg);
  if (precoComprado) return precoComprado;

  // Exportar dados por tipo: `exportar_filtro_invalido` (P0001, ASCII) → texto PT.
  const exportar = mensagemExportar(code, msg);
  if (exportar) return exportar;

  // Deploy F: recebimento confirmado na Expedição (prefixos próprios, exp_*) → texto PT.
  const expTrava = mensagemExpTrava(code, msg);
  if (expTrava) return expTrava;

  // Reforço de segurança S1: prefixos ASCII (42501/P0001) das guardas novas → texto PT.
  const segS1 = mensagemSegS1(code, msg);
  if (segS1) return segS1;
  // Reforço de segurança S2: Financeiro por aba / módulo Financeiro (42501 ASCII) → texto PT.
  const segS2 = mensagemSegS2(code, msg);
  if (segS2) return segS2;
  // Reforço de segurança S3: permissão de página no servidor (42501 ASCII 'sem_permissao_pagina: <chaves>') → texto PT.
  const segS3 = mensagemSegS3(code, msg);
  if (segS3) return segS3;

  // Frente Backend: prefixos ASCII das guardas novas (B1 lancado_protegido), o índice único da Integração (B4) e o
  // "não encontrado" P0002 (B3 nao_encontrado:) → texto PT.
  // [urg R13 T9] OC com vários produtos: prefixos ASCII (P0001) e `nao_encontrado: item` (P0002) → texto PT. ANTES do backend
  // (que daria o texto genérico para a entidade `item`).
  const r13 = mensagemR13(code, msg);
  if (r13) return r13;
  // E2 (grade comprado × card): recusas ASCII da grade, da origem e do vínculo com OC (P0001 sem dois-pontos e 42501) → texto PT.
  const gradeComprado = mensagemGradeComprado(code, msg);
  if (gradeComprado) return gradeComprado;
  const salvarCard = mensagemSalvarCard(code, msg);
  if (salvarCard) return salvarCard;
  const backend = mensagemBackend(code, msg);
  if (backend) return backend;

  // Camada C1: lista vazia recusada (estado_vazio_recusado:) e serviço com parcela paga (servico_com_parcela_paga:) → texto PT.
  const camada = mensagemCamada(code, msg);
  if (camada) return camada;

  // Paridade PA/PI: produto reprovado não vira card (produto_reprovado_sem_card:) → texto PT.
  const reprovadoSemCard = mensagemProdutoReprovadoSemCard(code, msg);
  if (reprovadoSemCard) return reprovadoSemCard;

  // Modularidade: módulo desligado (portão novo + texto legado), coleção com cards e a FK da coleção → texto PT.
  const modularidade = mensagemModularidade(code, msg);
  if (modularidade) return modularidade;

  // Integração › Gerar JSON: ASCII com prefixo (P0001) → texto PT (antes do ramo genérico abaixo).
  const gerarJson = mensagemGerarJson(code, msg);
  if (gerarJson) return gerarJson;

  // F6 Fluxo 2 — ANTES do P0001 cru: a recusa do Explosão vem com prefixo técnico (explosao_requisito_faltando:),
  // não é PT — traduz as keys para os rótulos das condições.
  const explosao = mensagemExplosao(code, msg);
  if (explosao) return explosao;

  // Corvo (fase 2): antes do ramo "P0001 = já em PT" (senão o nome técnico da coluna chegaria à tela).
  if (code === "P0001" && RE_TRANSICOES_BANCO_VELHO.test(msg.trim())) return TEXTO_TRANSICOES_BANCO_VELHO;

  // RAISE custom (P0001) das nossas funções → mensagem já está em PT.
  if (code === "P0001" && msg) return msg;

  const integracao = mensagemIntegracao(code, msg);
  if (integracao) return integracao;

  const configLoja = mensagemConfigLoja(code, msg);
  if (configLoja) return configLoja;

  // 42501 do Kanban automático com texto próprio → mostra o motivo real.
  if (code === "42501" && MENSAGENS_42501_PROPRIAS.has(msg)) return msg;
  if (code === "42501" && Object.prototype.hasOwnProperty.call(TEXTOS_42501_PROPRIOS_ASCII, msg)) return TEXTOS_42501_PROPRIOS_ASCII[msg];

  // Código SQLSTATE/PostgREST conhecido.
  if (code && POR_CODIGO[code]) return POR_CODIGO[code];

  // Padrão de texto em inglês reconhecível.
  const traduzido = traduzPadrao(msg);
  if (traduzido) return traduzido;

  // Mensagem já em PT (validações próprias, RAISE sem código detectado) → mantém.
  if (msg && PARECE_PT.test(msg)) return msg;

  // Caso contrário, prefere o fallback em PT da própria tela.
  if (fallback) return fallback;

  return msg || "Ocorreu um erro inesperado. Tente novamente.";
}

// OC de Tecido › campo "Entrada" (20261231250000, `_salvar_oc_tecido_core`): `P0001 entrada_colecao_invalida: colecao de outra loja ou inexistente` (ASCII, regra "RAISE só
// ASCII") → texto PT. Acontece se a coleção escolhida nas sugestões foi apagada/é de outra loja entre a leitura das opções e o Salvar; nada é gravado.
export const PREFIXO_ENTRADA_COLECAO_INVALIDA = "entrada_colecao_invalida:";
export const TEXTO_ENTRADA_COLECAO_INVALIDA = "A coleção escolhida na Entrada não existe mais nesta loja. Escolha de novo nas sugestões.";
export function mensagemEntradaOc(code: string, msg: string): string | null {
  if (code === "P0001" && msg.startsWith(PREFIXO_ENTRADA_COLECAO_INVALIDA)) return TEXTO_ENTRADA_COLECAO_INVALIDA;
  return null;
}

// Produto Acabado: Salvar com o PREÇO na mesma transação (`salvar_produto_acabado_com_preco`, 20261231999000; Deploy E, Task 10A). A função é tudo-ou-nada: qualquer recusa dela quer dizer que NADA foi salvo
// (nem o preço, nem o produto). As recusas ASCII dela viram texto PT próprio do Produto Acabado, SEM passar por `mensagemPrecoComprado` (que levaria todo `preco_invalido:` ao texto do card comprado, "formato que o
// servidor não reconhece"). Quem chama (o Sheet do Produto Acabado) só usa esta função quando a chamada levou `_preco`, e relança o texto como `RecusaEsperadaError`; o texto do card comprado não muda.
export const TEXTO_PA_PRECO_FORMATO_INVALIDO = "O preço deste produto não pôde ser enviado junto com o produto. Recarregue a página e tente de novo. Nada foi salvo.";
export const TEXTO_PA_PRECO_PRODUTO_NOVO = "O preço só pode ser salvo em um produto que já existe: salve o produto primeiro e depois digite o preço. Nada foi salvo.";
export const TEXTO_PA_PRECO_FECHADO = "O preço deste produto está fechado — reabra o preço (em Preço e Custos) para alterá-lo. Nada foi salvo.";
export const TEXTO_PA_PRODUTO_NAO_ENCONTRADO = "Este produto não foi encontrado nesta loja (outra pessoa pode tê-lo excluído, ou a loja ativa é outra). Recarregue a tela. Nada foi salvo.";
export const TEXTO_PA_SALVO_POR_OUTRA_PESSOA = "Outra pessoa salvou este produto agora há pouco. A tela foi atualizada — confira suas alterações e salve de novo. Nada foi salvo.";
export const TEXTO_PA_SALVO_AO_MESMO_TEMPO = "Outra pessoa estava salvando este produto (ou o card dele) ao mesmo tempo. Tente de novo. Nada foi salvo.";
/**
 * O texto PT de uma recusa de `salvar_produto_acabado_com_preco`, ou `null` (o erro segue o `mensagemErro` de sempre: login, módulo desligado, permissão, trava da Integração, lacrado, campos obrigatórios).
 * O P0409 tem texto aqui, mas o Sheet NÃO o converte: ele tem aviso próprio e junta o rascunho com o que a outra pessoa salvou, e o lote conta esse erro pelo `code`.
 */
export function mensagemSalvarProdutoAcabadoComPreco(e: unknown): string | null {
  const code = getCode(e);
  const msg = getMessage(e);
  if (code === "P0001" && msg.startsWith("preco_invalido:")) return /^preco_invalido:\s*produto novo/.test(msg) ? TEXTO_PA_PRECO_PRODUTO_NOVO : TEXTO_PA_PRECO_FORMATO_INVALIDO;
  if (code === "42501" && /^preco_fechado\b/.test(msg)) return TEXTO_PA_PRECO_FECHADO;
  if (code === "P0002" && /^nao_encontrado:\s*produto\b/.test(msg)) return TEXTO_PA_PRODUTO_NAO_ENCONTRADO;
  if (code === "P0409" && msg.startsWith("conflito_versao")) return TEXTO_PA_SALVO_POR_OUTRA_PESSOA;
  if (code === "40P01") return TEXTO_PA_SALVO_AO_MESMO_TEMPO;
  return null;
}

// Deploy E (b), Tarefa 7 — textos que só valem NO CONTEXTO de quem chama (o `mensagemErro` não sabe de qual RPC o erro veio, e os textos gerais de `P0002 nao_encontrado: modelo` e de `40P01` seguem como são
// para as outras telas, fixados por teste). Molde de `textoErroEditarEmMassa`: texto ou `null` (quem chama usa `helper(e) ?? mensagemErro(e, …)`).
export const TEXTO_CRIAR_PRODUTO_CARD_SUMIU = "O card não foi encontrado. Ele pode ter sido excluído por outra pessoa. Recarregue a tela.";
/** O erro de `criar_produto_no_card` que pede texto próprio: o card sumiu (`P0002 nao_encontrado: modelo`; id de outra loja dá a MESMA recusa). Qualquer outro erro → `null` (cai no `mensagemErro`). */
export function textoErroCriarProdutoNoCard(e: unknown): string | null {
  return getCode(e) === "P0002" && /^nao_encontrado:\s*modelo\b/.test(getMessage(e).trim()) ? TEXTO_CRIAR_PRODUTO_CARD_SUMIU : null;
}

export const TEXTO_PEDIDO_AO_MESMO_TEMPO = "Outra pessoa salvou ao mesmo tempo. Tente de novo.";
/**
 * O erro do "Fazer pedido" e do Salvar da OC (Produto Acabado/Importado) que pede texto próprio: o conflito de travas (`40P01`; o gatilho do item de OC trava o card antes de ler a origem, e raramente cruza com
 * quem trava card → produto). Nada foi gravado, a pessoa repete. Qualquer outro erro → `null`.
 */
export function textoErroPedidoDeCompra(e: unknown): string | null {
  return getCode(e) === "40P01" ? TEXTO_PEDIDO_AO_MESMO_TEMPO : null;
}
