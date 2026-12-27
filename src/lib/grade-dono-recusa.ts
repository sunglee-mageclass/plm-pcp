// E2 (grade da revenda × OC × recebimento) — o motivo cru que o banco manda quando a GRADE já tem dono (PURO, sem imports): `grade_pela_oc: <nº>` (a OC encomendada manda)
// ou `grade_real_existe` (o produto já foi recebido). Lista (`produto-grade/grade-revenda.ts`) e Exportar (`exportar/salvar-grades.ts`) usam o MESMO predicado;
// fica fora dos dois para o Exportar não puxar o código da Lista.

/** O motivo (texto cru do banco) é "a grade já tem dono"? */
export function ehMotivoGradePeloDono(motivo: unknown): boolean {
  return typeof motivo === "string" && /^\s*(grade_pela_oc|grade_real_existe)\b/.test(motivo);
}
