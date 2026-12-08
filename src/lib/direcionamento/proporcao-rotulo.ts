// Reforma do Direcionamento — rótulo da PROPORÇÃO lida por cor (ex.: "1-1-2-2-1-1"), só EXIBIÇÃO (tela e romaneio).
// PURO. Formato 1ª escolha (a confirmar na prévia 5190): junta os pesos NÃO-ZERO, na ordem dos tamanhos, com "-"
// (peso 0 = o tamanho não veio, é omitido). Sem leitura / toda-zero (acessório, grade vazia) = "—".
// Para mostrar TODOS os pesos (inclusive os 0) basta trocar o `filter` abaixo — é o único ponto de ajuste.
import type { ResultadoLeitura } from "./leitura-proporcao";

export const ROTULO_PROPORCAO_VAZIA = "—";

/** `real` (grade real da cor, opcional) fica reservado para um formato futuro; hoje não altera o rótulo. */
export function rotuloProporcao(r: ResultadoLeitura | undefined, _real?: number[]): string {
  const pesos = (r?.proporcao ?? []).filter((p) => Number.isFinite(p) && p > 0);
  return pesos.length === 0 ? ROTULO_PROPORCAO_VAZIA : pesos.join("-");
}
