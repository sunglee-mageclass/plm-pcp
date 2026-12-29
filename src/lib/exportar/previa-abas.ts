// Regras PURAS (sem React, sem Supabase) da PRÉVIA do Exportar dados com UMA ABA POR NÍVEL e das COLUNAS PRÓPRIAS de um nível.
//
// - Aba da prévia: com 2+ níveis marcados (modo exportar) a prévia ganha uma aba por nível marcado; a pessoa escolhe qual ver. A aba escolhida só vale
//   enquanto o nível dela segue marcado (`nivelDaPrevia`); sem escolha, ou se o nível saiu da marcação, vale o PRIMEIRO marcado (o de sempre).
// - Colunas PRÓPRIAS de um nível = as que só têm valor nele (`CampoExport.niveis` é exatamente `[nivel]`): ex.: as `mov_*` do nível 4 "Movimentações".
//   Ao LIGAR um nível que `marcaColunasProprias` (ver `NivelExport`), a tela marca essas colunas no mesmo clique (`marcacaoAoLigarNivel`) — senão a aba
//   ficaria só com as colunas comuns (nome, REF…) e a pessoa não saberia que as do nível existem. Se, já com o nível ligado, nenhuma delas está marcada,
//   a aba avisa e oferece marcar (`nivelSemColunaPropria`). Desmarcar o nível NUNCA desmarca coluna (ocultar ≠ apagar: ver `./visibilidade`).
import type { CampoExport } from "@/lib/integracao/campos-export";

/** O nível que a prévia mostra: a aba escolhida se ainda está marcada; senão o primeiro marcado; nada marcado = `undefined`. */
export function nivelDaPrevia(niveisSel: readonly string[], abaEscolhida: string | null): string | undefined {
  if (abaEscolhida !== null && niveisSel.includes(abaEscolhida)) return abaEscolhida;
  return niveisSel[0];
}

/** Chaves das colunas PRÓPRIAS do nível (`niveis` exatamente `[nivel]`), não `oculto`, na ordem do catálogo. Coluna que vale em 2+ níveis ou em todos NÃO é própria. */
export function colunasPropriasDoNivel(catalogo: readonly CampoExport[], nivel: string): string[] {
  return catalogo
    .filter((c) => !c.oculto && c.niveis?.length === 1 && c.niveis[0] === nivel)
    .map((c) => c.key);
}

/**
 * Nova marcação de colunas ao LIGAR o `nivel`: `prefAtual` ∪ as colunas próprias dele. Mantém a ordem da pref e põe as que faltavam no fim (na ordem do
 * catálogo); sem duplicata e sem tirar nada (chave fora do catálogo e coluna de outro nível ficam). Devolve sempre uma cópia; não muta a entrada.
 */
export function marcacaoAoLigarNivel(prefAtual: readonly string[], catalogo: readonly CampoExport[], nivel: string): string[] {
  const jaMarcadas = new Set(prefAtual);
  return [...prefAtual, ...colunasPropriasDoNivel(catalogo, nivel).filter((k) => !jaMarcadas.has(k))];
}

/** O nível tem colunas próprias e NENHUMA delas está em `colunasSel`? (Nível sem coluna própria = `false`: não há o que avisar.) */
export function nivelSemColunaPropria(colunasSel: readonly string[], catalogo: readonly CampoExport[], nivel: string): boolean {
  const proprias = colunasPropriasDoNivel(catalogo, nivel);
  return proprias.length > 0 && !proprias.some((k) => colunasSel.includes(k));
}
