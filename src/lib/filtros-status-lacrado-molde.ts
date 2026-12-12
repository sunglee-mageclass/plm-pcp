// Filtros Status / Lacrado / Molde do Planejamento e do Desenvolvimento (dez/2026; desenho
// docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md, decisão 6) — PURO: sem React nem Supabase.
//
// As 2 telas (lista do Planejamento e quadro do Desenvolvimento) usam O MESMO predicado, para os filtros nunca divergirem:
//  • Status  — pelo valor EFETIVO (`statusPlanejamentoEfetivo`: NULL/vazio = `em_planejamento`), como o Select da seção 1 e o Exportar o mostram;
//    por isso o card com status NULL aparece quando se marca "Em planejamento" (o filtro antigo, `includes(status ?? "")`, o perdia).
//  • Lacrado — Sim/Não (`modelos.lacrado`; NULL conta como Não, como a tela e o Exportar).
//  • Molde   — o texto livre APARADO (`modelos.molde`, vazio = sem molde); o card sem molde nunca passa num filtro de Molde não vazio.
// Lista vazia = não filtra (padrão de todos os filtros multi da tela).

import { statusPlanejamentoEfetivo } from "@/lib/status-planejamento";

export type OpcaoFiltro = { id: string; nome: string };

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
  m: { status_planejamento?: string | null; lacrado?: boolean | null; molde?: string | null },
  f: FiltrosStatusLacradoMolde,
): boolean {
  if (f.status.length && !f.status.includes(statusPlanejamentoEfetivo(m.status_planejamento))) return false;
  if (f.lacrado.length && !f.lacrado.includes(chaveLacrado(m.lacrado))) return false;
  if (f.molde.length) {
    const t = moldeAparado(m.molde);
    if (!t || !f.molde.includes(t)) return false;
  }
  return true;
}
