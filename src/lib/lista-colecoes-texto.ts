// Texto do ESTADO VAZIO da grade de coleções (Plan. Tecido, Produto Acabado, Produto Importado) quando nenhuma coleção passa nos filtros/na busca.
// Com a lupa de produto (D10) a mesma busca também alimenta o bloco "Produtos" logo abaixo: se ele tem resultado, dizer "nenhuma coleção corresponde aos
// filtros" por cima de produtos achados passa a impressão de busca sem resultado (revisão final do lote 61, M3).
export const TEXTO_NENHUMA_COLECAO = "Nenhuma coleção corresponde aos filtros.";
export const TEXTO_NENHUMA_COLECAO_VEJA_PRODUTOS = "Nenhuma coleção com esse nome — veja os produtos abaixo.";

/** `haProdutosAbaixo` = o bloco "Produtos" mostra pelo menos 1 resultado (os que dá para abrir: com coleção que a loja lista). */
export const textoNenhumaColecao = (haProdutosAbaixo: boolean): string =>
  haProdutosAbaixo ? TEXTO_NENHUMA_COLECAO_VEJA_PRODUTOS : TEXTO_NENHUMA_COLECAO;
