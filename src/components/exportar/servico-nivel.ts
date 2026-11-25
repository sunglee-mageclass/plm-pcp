/**
 * Colunas de serviço só se preenchem no nível 1 (SKU pai): serviço é do produto, não da cor/tamanho.
 * Lógica pura (sem React) para a aba Exportar dados avisar quando o usuário marcou serviço sem o nível 1.
 */
export const CHAVES_SERVICO = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"] as const;

/** true = há campo de serviço marcado e o nível "1" (SKU pai) NÃO está marcado → as colunas de serviço ficariam vazias. */
export function servicoPrecisaNivel1(colunasSel: string[], niveisSel: string[]): boolean {
  return colunasSel.some((k) => (CHAVES_SERVICO as readonly string[]).includes(k)) && !niveisSel.includes("1");
}

/** Níveis marcados + o "1", na ordem dos níveis do driver (idempotente se o "1" já estava marcado). */
export function niveisComSkuPai(niveisSel: string[], ordemNiveis: string[]): string[] {
  return ordemNiveis.filter((v) => niveisSel.includes(v) || v === "1");
}
