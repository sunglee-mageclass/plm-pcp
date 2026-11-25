/**
 * Ordena as colunas MARCADAS pela ordem do usuário; chaves sem posição na pref vão ao fim, na ordem do catálogo.
 * Só sai chave que está marcada E existe no catálogo (mantém o filtro antigo de `colunasSel`), sem duplicar.
 */
export function ordenarColunas(marcadas: string[], ordem: string[], catalogo: string[]): string[] {
  const marcadasSet = new Set(marcadas);
  const catalogoSet = new Set(catalogo);
  const valida = (k: string) => marcadasSet.has(k) && catalogoSet.has(k);
  const naOrdem = [...new Set(ordem)].filter(valida);
  const naOrdemSet = new Set(naOrdem);
  const resto = catalogo.filter((k) => valida(k) && !naOrdemSet.has(k));
  return [...naOrdem, ...resto];
}
