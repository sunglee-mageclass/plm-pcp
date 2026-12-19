// Áreas da Auditoria global (Deploy B): as 13 áreas FECHADAS que `_auditoria_area(tabela)` (650000) devolve e o texto de cada uma para a tela.
// Área que o site ainda não conhece NUNCA some da lista: sai como "Outros". Puro: sem React, sem Supabase.
// Anti-drift TS ⇄ SQL em `tests/unit/auditoria-verbos-areas.test.ts` (fixture `audit-campos-sensiveis.ts` + a lista de áreas aceitas da 650000).

export const AREAS = [
  "planejamento", "explosao", "pcp_servicos", "cq_expedicao", "estoque", "compras", "financeiro", "cadastros", "usuarios", "configuracoes", "integracao", "sistema", "outros",
] as const;

export type AreaAuditoria = (typeof AREAS)[number];

/** O texto neutro de uma área que o site ainda não conhece (a mesma da área `outros`). */
export const ROTULO_AREA_DESCONHECIDA = "Outros";

export const ROTULO_AREA: Record<AreaAuditoria, string> = {
  planejamento: "Planejamento e Desenvolvimento",
  explosao: "Explosão",
  pcp_servicos: "PCP e Serviços",
  cq_expedicao: "CQ e Expedição",
  estoque: "Estoque",
  compras: "Compras",
  financeiro: "Financeiro",
  cadastros: "Cadastros",
  usuarios: "Usuários e permissões",
  configuracoes: "Configurações",
  integracao: "Integração",
  sistema: "Sistema",
  outros: ROTULO_AREA_DESCONHECIDA,
};

const CONHECIDAS: ReadonlySet<string> = new Set(AREAS);

export function ehAreaConhecida(a: unknown): a is AreaAuditoria {
  return typeof a === "string" && CONHECIDAS.has(a);
}

/** Texto da área para a tela. Desconhecida, vazia ou nula = "Outros" (a linha continua na lista). */
export function rotuloArea(a: string | null | undefined): string {
  return ehAreaConhecida(a) ? ROTULO_AREA[a] : ROTULO_AREA_DESCONHECIDA;
}

export const OPCOES_AREA: ReadonlyArray<{ value: AreaAuditoria; label: string }> = AREAS.map((value) => ({ value, label: ROTULO_AREA[value] }));
