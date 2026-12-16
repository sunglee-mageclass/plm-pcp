/**
 * Nome dos 12 meses em português, pela ORDEM do mês (1..12) — fonte única no front do "nome em português da ordem".
 *
 * A identidade de um mês na loja é `meses.ordem`; o NOME que a loja dá (`meses.mes`) é rótulo editável (a loja French usa "01".."12").
 * Usos: as sugestões da Entrada da OC de Tecido (digitar "N" acha Novembro mesmo na loja que escreve "11"), os chips quando as opções
 * da loja ainda não chegaram e os rótulos legíveis da Auditoria.
 *
 * Espelho da lista `v_meses_pt` do `_exportar_tecidos_core` (Exportar › Tecido: "Sem data" à parte). Anti-drift em
 * `tests/unit/entrada-sugestoes.test.ts` (lê a migration MAIS NOVA que define o `_core` e compara): mexeu aqui, mexe lá.
 */
export const MESES_PT: readonly string[] = Object.freeze([
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
]);

/** Nome em português do mês de ordem 1..12; qualquer outra coisa (0, 13, fração, null, undefined, NaN) = `null`. */
export function nomeMesPt(ordem: number | null | undefined): string | null {
  if (typeof ordem !== "number" || !Number.isInteger(ordem) || ordem < 1 || ordem > 12) return null;
  return MESES_PT[ordem - 1];
}
