// Regras PURAS (sem React, sem Supabase) da PRÉVIA do Exportar dados com UMA ABA POR NÍVEL e das COLUNAS PRÓPRIAS de um nível.
//
// - Aba da prévia: com 2+ níveis marcados (modo exportar) a prévia ganha uma aba por nível marcado; a pessoa escolhe qual ver. A aba escolhida só vale
//   enquanto o nível dela segue marcado (`nivelDaPrevia`); sem escolha, ou se o nível saiu da marcação, vale o PRIMEIRO marcado (o de sempre).
// - Colunas PRÓPRIAS de um nível = as que só têm valor nele (`CampoExport.niveis` é exatamente `[nivel]`): ex.: as `mov_*` do nível 4 "Movimentações" e as 7 do nível 5 "SLA por etapa".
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

/** As colunas que dizem DE QUE PRODUTO é a linha (Nome e REF / SKU, do nível 1): sem elas uma aba só de passagens ou de etapas não serve a quem a baixa. */
const COLUNAS_DE_IDENTIFICACAO = ["nome", "ref_sku"] as const;

/**
 * Nova marcação de colunas ao LIGAR o `nivel`: `prefAtual` ∪ as colunas próprias dele. Mantém a ordem da pref e põe as que faltavam no fim (na ordem do
 * catálogo); sem duplicata e sem tirar nada (chave fora do catálogo e coluna de outro nível ficam). Devolve sempre uma cópia; não muta a entrada.
 * Com a marcação de colunas VAZIA (ninguém marcou nada ainda) entram primeiro o Nome e a REF / SKU (as que o catálogo tem): uma aba só com as colunas do nível,
 * sem dizer de que produto cada linha é, não serve (Ruling da Task 2). Com qualquer coluna já marcada, a pessoa decidiu: nada além das próprias do nível.
 */
export function marcacaoAoLigarNivel(prefAtual: readonly string[], catalogo: readonly CampoExport[], nivel: string): string[] {
  const proprias = colunasPropriasDoNivel(catalogo, nivel);
  // nível sem coluna própria não marca nada (nem identificação): não há o que ligar
  const base = prefAtual.length > 0 || proprias.length === 0
    ? [...prefAtual]
    : COLUNAS_DE_IDENTIFICACAO.filter((k) => catalogo.some((c) => c.key === k && !c.oculto));
  const jaMarcadas = new Set(base);
  return [...base, ...proprias.filter((k) => !jaMarcadas.has(k))];
}

/** O nível tem colunas próprias e NENHUMA delas está em `colunasSel`? (Nível sem coluna própria = `false`: não há o que avisar.) */
export function nivelSemColunaPropria(colunasSel: readonly string[], catalogo: readonly CampoExport[], nivel: string): boolean {
  const proprias = colunasPropriasDoNivel(catalogo, nivel);
  return proprias.length > 0 && !proprias.some((k) => colunasSel.includes(k));
}
