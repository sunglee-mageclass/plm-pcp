// Mural — tira do cache o que o Plan. Tecido guarda de UMA coleção (Task 10a, I1 da revisão da Task 10).
// Por quê: criar o card pelo Mural ("virar card" e "repetir") seguido de "Ir para o Plan. Tecido" abre `/criacao/plan-tecido?colecao=…&focoModelo=<card novo>`. Quem abriu o Plan. Tecido dessa coleção nos últimos
// minutos volta com a lista de cards (`plan-tecido-modelos`) e a árvore (`plan-tecido-arvore`) EM CACHE (gcTime 5 min); o Sheet monta com a lista velha, não acha o card novo, mostra "Este produto não está mais
// nesta coleção." e gasta o foco. `invalidateQueries` não basta: query inativa ainda serve o dado velho no 1º render. `removeQueries` apaga a entrada, e o Plan. Tecido espera a leitura nova.
// As chaves são as do `PlanTecidoSheet.tsx` (`["plan-tecido-modelos", colecaoId]` e `["plan-tecido-arvore", colecaoId]`); outras coleções e `plan-tecido-modelos-da-oc` ficam como estão.
import type { QueryClient } from "@tanstack/react-query";

/** As chaves do Plan. Tecido de uma coleção que o Mural apaga do cache quando cria um card nela. */
export const chavesPlanTecidoDaColecao = (colecaoId: string): ReadonlyArray<readonly [string, string]> => [
  ["plan-tecido-modelos", colecaoId],
  ["plan-tecido-arvore", colecaoId],
];

export function limparCachePlanTecido(qc: QueryClient, colecaoId: string): void {
  for (const queryKey of chavesPlanTecidoDaColecao(colecaoId)) qc.removeQueries({ queryKey: [...queryKey], exact: true });
}
