// De onde o PlanejamentoDetail foi aberto (fonte ÚNICA do tipo e das decisões que dependem dele).
//  - "planejamento": a própria página /criacao/planejamento (padrão).
//  - "produto-acabado": Sheet por cima do planejador Produto Acabado.
//  - "integracao": Sheet por cima da Integração (R14, P-199 A).
//  - "desenvolvimento": card do quadro do Desenvolvimento (R7). Só muda o breadcrumb; o resto age como "planejamento".
//  - "pcp-etapas": card da coluna Peça Teste do quadro PCP › Etapas (R9, T7). Aberto POR CIMA do quadro (como "integracao").
export type ContextoDetalhe = "planejamento" | "produto-acabado" | "integracao" | "desenvolvimento" | "pcp-etapas";
export const CONTEXTO_PADRAO: ContextoDetalhe = "planejamento";

/** Aberto POR CIMA de outra tela? Então "Criar produto acabado" fecha o Sheet em vez de navegar para fora dela. */
export const abertoPorCima = (c: ContextoDetalhe): boolean => c === "produto-acabado" || c === "integracao" || c === "pcp-etapas";
/** "Ver no Produto Acabado" só faz sentido fora do próprio planejador Produto Acabado. */
export const mostraVerNoProdutoAcabado = (c: ContextoDetalhe): boolean => c !== "produto-acabado";
/** Rótulo da tela no breadcrumb do Sheet ("Estilo & Engenharia › <tela> › nome"). */
export const rotuloTelaBreadcrumb = (c: ContextoDetalhe): string =>
  c === "desenvolvimento" ? "Desenvolvimento" : "Planejamento de Produto";
/** O bloco "Medidas do CQ do PCP" (só leitura, fim da seção 1; pós-F) aparece só no Sheet aberto pela PRÓPRIA página do Planejamento — spec: "só no Sheet do Planejamento, não no Desenvolvimento nem na Integração".
 *  O card do kanban do Desenvolvimento abre o MESMO `PlanejamentoDetail` (`contexto="desenvolvimento"`), por isso a decisão mora aqui e não no componente. Os outros dois contextos por cima de outra tela
 *  (`produto-acabado`, `pcp-etapas`) não foram citados na spec: seguem sem o bloco (liga-se acrescentando o contexto aqui). */
export const mostraMedidasCq = (c: ContextoDetalhe): boolean => c === "planejamento";
