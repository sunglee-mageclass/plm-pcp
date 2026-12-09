/**
 * Colunas de serviço (1 linha por serviço) só se preenchem no nível 1 (SKU): serviço é do produto, não da cor/tamanho.
 * Lógica pura (sem React). Desde o "Configurar guiado" essas colunas ficam OCULTAS fora do nível SKU (campo `niveis: ["1"]` do catálogo,
 * `@/lib/exportar/visibilidade`), então o antigo aviso "serviço sem o nível SKU" (+ atalho "Mostrar SKU") saiu: aqui sobra só o aviso de MISTURA.
 */
export const CHAVES_SERVICO = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"] as const;

/** Colunas-resumo de serviço (1 linha por produto): ficam no nível SKU como um texto/total por produto. */
export const CHAVES_SERVICO_RESUMO = ["servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total"] as const;

/** true = marcou colunas-resumo (por produto) E colunas por serviço (1 linha cada): o resumo se repete em cada linha de serviço. */
export function misturaResumoEServico(colunasSel: string[]): boolean {
  return (
    colunasSel.some((k) => (CHAVES_SERVICO as readonly string[]).includes(k)) &&
    colunasSel.some((k) => (CHAVES_SERVICO_RESUMO as readonly string[]).includes(k))
  );
}
