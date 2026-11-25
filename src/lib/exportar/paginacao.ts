/** Paginação da prévia do Exportar/Visão Geral (funções puras). Página é 0-based em `offsetDaPagina`. */

/** Quantas páginas cobrem `total` itens. Sem itens (ou tamanho de página inválido) = 0 páginas. */
export function totalPaginas(total: number, porPagina: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(porPagina) || total <= 0 || porPagina <= 0) return 0;
  return Math.ceil(total / porPagina);
}

/** `_offset` (em itens) da página `pagina` (0-based). Página negativa/inválida vale 0. */
export function offsetDaPagina(pagina: number, porPagina: number): number {
  if (!Number.isFinite(pagina) || !Number.isFinite(porPagina) || pagina <= 0 || porPagina <= 0) return 0;
  return Math.floor(pagina) * porPagina;
}
