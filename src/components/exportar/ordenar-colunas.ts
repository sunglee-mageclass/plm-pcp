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

/**
 * Nova pref `ordem` depois de o usuário ARRASTAR colunas na prévia. A prévia só conhece as colunas VISÍVEIS (`nova`, já na ordem arrastada), mas a pref
 * também guarda a posição das OCULTAS (as de outro nível): gravar `nova` direto apagaria a posição delas (ocultar ≠ apagar) e, ao voltar ao outro
 * nível, a coluna cairia no fim. Aqui cada posição antiga ocupada por uma coluna de `nova` passa a receber a próxima de `nova` (a ordem relativa das
 * visíveis fica exatamente a pedida); as demais posições (ocultas) ficam onde estavam; o que sobrar de `nova` (coluna sem posição antiga) vai ao fim.
 * Sem duplicar; não muta as entradas.
 */
export function mesclarOrdem(ordemAtual: string[], nova: string[]): string[] {
  const novas = [...new Set(nova)];
  const novasSet = new Set(novas);
  const vistas = new Set<string>();
  const saida: string[] = [];
  let proxima = 0;
  for (const k of ordemAtual) {
    if (vistas.has(k)) continue; // chave repetida na pref antiga
    vistas.add(k);
    if (novasSet.has(k)) saida.push(novas[proxima++]);
    else saida.push(k);
  }
  return [...saida, ...novas.slice(proxima)];
}
