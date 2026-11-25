/**
 * Colunas de serviço só se preenchem no nível 1 (SKU): serviço é do produto, não da cor/tamanho.
 * Lógica pura (sem React) para a aba Exportar dados avisar quando o usuário marcou serviço sem o nível 1.
 */
export const CHAVES_SERVICO = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"] as const;

/** true = há campo de serviço marcado e o nível "1" (SKU) NÃO está marcado → as colunas de serviço ficariam vazias. */
export function servicoPrecisaNivel1(colunasSel: string[], niveisSel: string[]): boolean {
  return colunasSel.some((k) => (CHAVES_SERVICO as readonly string[]).includes(k)) && !niveisSel.includes("1");
}

/** Níveis marcados + o "1", na ordem dos níveis do driver (idempotente se o "1" já estava marcado). */
export function niveisComSkuPai(niveisSel: string[], ordemNiveis: string[]): string[] {
  return ordemNiveis.filter((v) => niveisSel.includes(v) || v === "1");
}

/** Colunas-resumo de serviço (1 linha por produto): ficam no nível SKU como um texto/total por produto. */
export const CHAVES_SERVICO_RESUMO = ["servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total"] as const;

/** true = marcou colunas-resumo (por produto) E colunas por serviço (1 linha cada): o resumo se repete em cada linha de serviço. */
export function misturaResumoEServico(colunasSel: string[]): boolean {
  return (
    colunasSel.some((k) => (CHAVES_SERVICO as readonly string[]).includes(k)) &&
    colunasSel.some((k) => (CHAVES_SERVICO_RESUMO as readonly string[]).includes(k))
  );
}
