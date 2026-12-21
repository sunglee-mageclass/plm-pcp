/**
 * Mural — o filtro de coleções GUARDADO por usuário (`useUserPref("filtro", "mural", "colecoes", [])`) × as coleções que existem hoje.
 * O que se guarda é a `chave` da coleção ("id:<uuid>" = cadastrada · "txt:<rótulo>" = só em texto), para caber os dois tipos num `string[]`.
 *
 * A pref pode ter coleção que foi apagada/renomeada: `filtroDeChaves` deixa passar SÓ o que está nas opções. A pref guardada NUNCA é regravada com o
 * resultado (outra loja, outra carga ou uma falha passageira da lista de opções não pode apagar a escolha da pessoa).
 */
import type { FiltroMural } from "@/lib/mural/consulta";
import type { MuralColecao } from "@/lib/mural/tipos";

export function filtroDeChaves(guardadas: readonly string[], opcoes: readonly MuralColecao[]): { chaves: string[]; filtro: FiltroMural } {
  const querem = new Set(guardadas);
  const validas = opcoes.filter((o) => querem.has(o.chave));   // na ordem das opções; repetidas na pref viram uma só
  return {
    chaves: validas.map((o) => o.chave),
    filtro: {
      colecaoIds: validas.flatMap((o) => (o.id ? [o.id] : [])),
      textos: validas.flatMap((o) => (o.id ? [] : [o.nome])),
    },
  };
}
