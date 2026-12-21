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

/**
 * O filtro que o quadro REALMENTE lê: o marcado, ou — com nada marcado (ou só coleção que não existe mais) — TODAS as coleções que o filtro oferece, na ordem das
 * opções ("o filtro nasce em todas"). `chaves` segue sendo só o que a pessoa marcou e existe (vazia = "todas"): é o que o filtro mostra marcado e o que forma a chave da vista.
 * "Todas" é só leitura: NUNCA se grava de volta na preferência.
 */
export function filtroComTodas(guardadas: readonly string[], opcoes: readonly MuralColecao[]): { chaves: string[]; filtro: FiltroMural; todas: boolean } {
  const marcado = filtroDeChaves(guardadas, opcoes);
  if (marcado.chaves.length > 0) return { ...marcado, todas: false };
  return { chaves: [], filtro: filtroDeChaves(opcoes.map((o) => o.chave), opcoes).filtro, todas: true };
}
