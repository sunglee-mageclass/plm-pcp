// Rótulo da PROPORÇÃO LIDA por cor no cabeçalho do Direcionamento (ex.: "recebido 9·10·21·22·9·10 → lido 1·1·2·2·1·1").
// Puro e testável — a tela só chama. NÃO entra em gate nenhum (invariante #10): é só leitura de referência.

const SEP = "·";

/** Marca de "sem proporção" que o Romaneio impresso ainda compara (a tela só passa cores COM rótulo; mantido por compatibilidade). */
export const ROTULO_PROPORCAO_VAZIA = "—";

/** `[1,1,2,2,1,1]` → `"1·1·2·2·1·1"`. Valor não-finito vira 0; vetor vazio/ausente → `null`. */
export function rotuloVetor(v: readonly number[] | null | undefined): string | null {
  if (!v || v.length === 0) return null;
  return v.map((n) => (Number.isFinite(n) ? Math.round(n) : 0)).join(SEP);
}

/** Proporção sem nenhum peso (tudo 0) não diz nada — não mostrar. */
const temPeso = (v: readonly number[] | null | undefined) => !!v && v.some((n) => Number.isFinite(n) && n > 0);

/**
 * O texto do cabeçalho da cor, ou `null` quando não há proporção a mostrar (sem leitura / vazia / tudo 0).
 * `recebido` (a Grade Real na ordem dos tamanhos) só aparece quando bate em tamanho com o vetor lido e tem alguma peça;
 * senão mostra só "lido …".
 */
export function rotuloProporcao(
  recebido: readonly number[] | null | undefined,
  lido: readonly number[] | null | undefined,
): string | null {
  if (!temPeso(lido)) return null;
  const l = rotuloVetor(lido)!;
  if (recebido && recebido.length === lido!.length && temPeso(recebido)) return `recebido ${rotuloVetor(recebido)} → lido ${l}`;
  return `lido ${l}`;
}
