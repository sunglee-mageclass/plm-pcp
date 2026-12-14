import { useBuscaProdutos, produtosAbriveis, type TelaBuscaProdutos } from "@/hooks/useBuscaProdutos";
import { textoNenhumaColecao } from "@/lib/lista-colecoes-texto";

/**
 * Texto do estado vazio da grade de coleções (nenhuma coleção passa nos filtros/na busca). Sem produto achado abaixo: "Nenhuma coleção corresponde aos
 * filtros."; com produto no bloco "Produtos" (o mesmo que a lista mostra — `produtosAbriveis`): "Nenhuma coleção com esse nome — veja os produtos abaixo.".
 * Usa o MESMO `useBuscaProdutos` do bloco (mesma key de cache: não gera consulta nova).
 */
export function TextoNenhumaColecao({
  tela, termo, colecoes,
}: {
  tela: TelaBuscaProdutos;
  /** O texto da busca da lista (o mesmo que vai ao bloco "Produtos"). */
  termo: string;
  /** TODAS as coleções da loja (não só as que passam nos filtros): é o que decide quais produtos dá para abrir. */
  colecoes: { id: string }[];
}) {
  const { itens } = useBuscaProdutos(tela, termo);
  return <>{textoNenhumaColecao(produtosAbriveis(itens, colecoes).length > 0)}</>;
}
