/**
 * Rótulo do DESTINO no romaneio impresso: SEMPRE em duas linhas (pedido do dono, 09/dez/2026).
 *
 * A maioria dos nomes cabe em uma linha, mas alguns (ex.: "Lojas Físicas (3)") quebram de qualquer jeito
 * e desalinham a tabela. Então todo destino ocupa a altura de 2 linhas:
 *   - nome com contagem no fim, "(N)"  → linha 1 = nome, linha 2 = "(N)"
 *   - qualquer outro nome              → linha 1 = nome, linha 2 = vazia (reservada)
 *
 * Função pura (sem React): o romaneio só desenha as duas partes numa célula de altura fixa de 2 linhas.
 */
export function destinoDuasLinhas(nome: string | null | undefined): [string, string] {
  const limpo = (nome ?? "").trim();
  // Só contagem NUMÉRICA no fim vira a 2ª linha; "(Centro)" continua parte do nome.
  const m = limpo.match(/^(.*\S)\s*(\(\d+\))$/);
  if (m) return [m[1], m[2]];
  return [limpo, ""];
}
