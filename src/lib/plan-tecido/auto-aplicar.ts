// Auto-aplicar do Plan.Tecido (espelha o card no BOM do modelo após o Salvar) — regras PURAS de exclusão.
// Task 11.6 (fechamento estrutural): a trava de custo do banco (gatilhos `trg_aab_custo_fechado`) recusa com 42501
// `custo_fechado` qualquer escrita de composição de card com custo fechado — inclusive `plan_tecido_aplicar_ao_modelo`.
// Chamá-la para um card fechado abortaria o auto-aplicar inteiro; por isso o card fechado é PULADO antes da chamada.

export interface ConjuntosAutoAplicar {
  /** Modelos lançados (BOM imutável). */
  lancadoSet: ReadonlySet<string>;
  /** Modelos enviados à Explosão/CAD (pós-explosão: o card não toca o BOM). */
  enviadoCadSet: ReadonlySet<string>;
  /** Modelos com `custo_fechado_em` preenchido (composição congelada). */
  custoFechadoSet: ReadonlySet<string>;
}

export type MotivoPuloAutoAplicar = "lancado" | "enviado_cad" | "custo_fechado";

/** Por que o card NÃO deve ser auto-aplicado (null = pode aplicar). Mesma ordem de precedência do laço do Sheet. */
export function motivoPuloAutoAplicar(modeloId: string, c: ConjuntosAutoAplicar): MotivoPuloAutoAplicar | null {
  if (c.lancadoSet.has(modeloId)) return "lancado";
  if (c.enviadoCadSet.has(modeloId)) return "enviado_cad";
  if (c.custoFechadoSet.has(modeloId)) return "custo_fechado";
  return null;
}

/**
 * O servidor devolveu `custo_fechado` (card fechado entre o último fetch e o Salvar — aba velha/corrida)? Então o card conta como
 * "pulado", não como erro: sem toast vermelho. Aceita o erro do PostgREST (`code` + `message`) ou texto puro.
 */
export function ehCustoFechadoPulado(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: unknown; message?: unknown };
  const msg = typeof err === "string" ? err : String(e.message ?? "");
  const code = typeof err === "string" ? "42501" : String(e.code ?? "");
  return code === "42501" && /^\s*custo_fechado\b/.test(msg);
}
