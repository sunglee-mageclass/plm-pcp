// Filtros Status / Lacrado / Molde do Planejamento e do Desenvolvimento (dez/2026; desenho
// docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md, decisão 6) — PURO: sem React nem Supabase.
//
// As 2 telas (lista do Planejamento e quadro do Desenvolvimento) usam O MESMO predicado, para os filtros nunca divergirem:
//  • Status  — pelo valor EXIBIDO (`statusExibido`, `@/lib/status-planejamento`): o efetivo gravado (NULL/vazio = `em_planejamento`, como o Exportar o mostra),
//    MAS card lacrado aparece em "Lacrado" (e não no status gravado) e Reprovado vence o lacre — reprovado no Planejamento OU só no kanban (`status_desenvolvimento`).
//    Assim o filtro mostra o que o selo do card mostra.
//    O card com status NULL aparece quando se marca "Em planejamento" (o filtro antigo, `includes(status ?? "")`, o perdia). As opções do filtro são as 5
//    de `STATUS_EXIBIDO` (`OPCOES_STATUS_FILTRO`); o Select da seção 1 e o BulkEdit seguem com as 4 gravadas — só o botão Fechar lacra.
//  • Lacrado — Sim/Não (`modelos.lacrado`; NULL conta como Não, como a tela e o Exportar).
//  • Molde   — o texto livre APARADO (`modelos.molde`, vazio = sem molde); o card sem molde nunca passa num filtro de Molde não vazio.
// Lista vazia = não filtra (padrão de todos os filtros multi da tela).

import { STATUS_EXIBIDO, statusExibido } from "@/lib/status-planejamento";

export type OpcaoFiltro = { id: string; nome: string };

/** Opções do filtro de Status (Planejamento e Desenvolvimento), nesta ordem: as 4 gravadas + "Lacrado" antes de "Reprovado" (array mutável: o `FilterButton` tipa `options` como `FilterOption[]`). */
export const OPCOES_STATUS_FILTRO: OpcaoFiltro[] = STATUS_EXIBIDO.map((s) => ({ id: s.value, nome: s.label }));

/** Opções do filtro Lacrado, nesta ordem (array mutável: o `FilterButton` tipa `options` como `FilterOption[]`). */
export const OPCOES_LACRADO: OpcaoFiltro[] = [
  { id: "sim", nome: "Sim" },
  { id: "nao", nome: "Não" },
];

/** Chave do filtro Lacrado de um card: só `true` é "sim"; false/NULL/ausente = "nao". */
export function chaveLacrado(v: boolean | null | undefined): "sim" | "nao" {
  return v === true ? "sim" : "nao";
}

/** Molde de um card como o filtro o enxerga: aparado; vazio/NULL/só espaço = "" (sem molde). */
function moldeAparado(v: string | null | undefined): string {
  return (v ?? "").trim();
}

/** Opções do filtro Molde: os moldes digitados nos cards (aparados, distintos, sem vazio), em ordem alfabética pt-BR. */
export function opcoesMolde(modelos: readonly { molde?: string | null }[]): OpcaoFiltro[] {
  const vistos = new Set<string>();
  for (const m of modelos) {
    const t = moldeAparado(m.molde);
    if (t) vistos.add(t);
  }
  return [...vistos].sort((a, b) => a.localeCompare(b, "pt-BR")).map((t) => ({ id: t, nome: t }));
}

export type FiltrosStatusLacradoMolde = { status: readonly string[]; lacrado: readonly string[]; molde: readonly string[] };

/** O card passa nos 3 filtros? (E entre eles; OU dentro de cada um; lista vazia = não filtra.) */
export function passaStatusLacradoMolde(
  m: { status_planejamento?: string | null; status_desenvolvimento?: string | null; lacrado?: boolean | null; molde?: string | null },
  f: FiltrosStatusLacradoMolde,
): boolean {
  if (f.status.length && !f.status.includes(statusExibido(m.status_planejamento, m.lacrado, m.status_desenvolvimento))) return false;
  if (f.lacrado.length && !f.lacrado.includes(chaveLacrado(m.lacrado))) return false;
  if (f.molde.length) {
    const t = moldeAparado(m.molde);
    if (!t || !f.molde.includes(t)) return false;
  }
  return true;
}
