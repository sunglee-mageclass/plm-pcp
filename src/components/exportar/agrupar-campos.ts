import type { CampoExport } from "@/lib/exportar/campos-por-tipo";

/** Grupo dos campos sem `grupo` (aviamento/insumo; o tecido tem os seus: Cadastro/OC/Estoque/CQ/Compras): a tela os mostra num grid só, sem subtítulo. */
export const GRUPO_PADRAO = "Colunas";

/**
 * Agrupa os campos por `grupo` preservando a ordem de 1ª aparição de cada grupo e a ordem dos campos dentro dele.
 * Campo sem `grupo` cai em "Colunas". Nenhum campo se perde (a união dos grupos = a entrada).
 */
export function agruparPorGrupo(campos: readonly CampoExport[]): { grupo: string; campos: CampoExport[] }[] {
  const porGrupo = new Map<string, CampoExport[]>();
  for (const c of campos) {
    const g = c.grupo ?? GRUPO_PADRAO;
    const lista = porGrupo.get(g);
    if (lista) lista.push(c);
    else porGrupo.set(g, [c]);
  }
  return [...porGrupo].map(([grupo, lista]) => ({ grupo, campos: lista }));
}
