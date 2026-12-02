import { semAcento } from "@/lib/busca";

// Sugestão de "Produto Relacionado" por nome parecido (Sheet do Planejamento > Produto Relacionado > picker).
// Função PURA: dado o nome do modelo atual e os candidatos, devolve só os que dividem pelo menos 1 palavra
// significativa com ele, do mais parecido para o menos.
//
// Ranking (desempates em cascata):
//   1. nº de palavras em comum (mais primeiro);
//   2. Jaccard |A∩B| / |A∪B| (nome mais "enxuto" em torno das palavras comuns primeiro);
//   3. nº de palavras em comum no INÍCIO do nome (as peças de um conjunto costumam dividir o prefixo:
//      "Conjunto Guipir Saia" ~ "Conjunto Guipir Blusa" mais do que ~ "Vestido Saia Guipir");
//   4. nome em ordem alfabética (resultado estável, independente da ordem de entrada).
// Palavra trivial = 1 caractere ou número puro (tamanho/ordem, sem valor para casar produto).

type Candidato = { id: string; nome: string };

/** Palavras significativas do nome COMO ESCRITAS (com acento/caixa) — úteis para filtrar no banco (`ilike`). */
export function palavrasSignificativas(nome: string): string[] {
  return nome.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !/^\d+$/.test(w));
}

function tokens(nome: string): string[] {
  return palavrasSignificativas(nome).map(semAcento);
}

export function sugerirParecidos<T extends Candidato>(refNome: string, candidatos: readonly T[]): T[] {
  const refTokens = tokens(refNome);
  const ref = new Set(refTokens);
  if (ref.size === 0) return [];

  const pontuados = candidatos.flatMap((c) => {
    const lista = tokens(c.nome);
    const set = new Set(lista);
    let comum = 0;
    for (const t of set) if (ref.has(t)) comum++;
    if (comum === 0) return [];
    const uniao = ref.size + set.size - comum;
    let prefixo = 0;
    while (prefixo < refTokens.length && prefixo < lista.length && refTokens[prefixo] === lista[prefixo]) prefixo++;
    return [{ c, comum, jaccard: comum / uniao, prefixo }];
  });

  pontuados.sort(
    (a, b) =>
      b.comum - a.comum ||
      b.jaccard - a.jaccard ||
      b.prefixo - a.prefixo ||
      a.c.nome.localeCompare(b.c.nome, "pt-BR"),
  );
  return pontuados.map((p) => p.c);
}
