import { varianteLabel } from "@/lib/variante";

/** Variante do Tecido 1 como vem em `TecidoRow.variantes` (só o que o rótulo usa). */
export type VarianteTecido1Label = {
  ordem?: number | null;
  variante_nome?: string | null;
  variante_cor?: string | null;
  variante_apelido?: string | null;
};

/**
 * Rótulo das variantes da GRADE: `variante_numero` → "N - cor - apelido".
 * Usado pela Ficha Técnica/de Corte (via useFichaData) e pelo fallback-por-grade do CQ Pós e do Direcionamento.
 * ⚠️ O ramo "Tecido 1" do CQ Pós NÃO usa este helper (chaveia por `ordem`, que também liga vidByNum/grade_detalhe).
 *
 * ⚠️ A grade (`modelo_grades.variante_numero`) é chaveada pela POSIÇÃO (1..N) da variante no Tecido 1 — igual ao
 * Desenvolvimento (`tecido1VariantesInfo`, numero = i + 1) —, NÃO por `cad_tecido_variantes.ordem` (que pode estar
 * fora de 1..N ou com buracos). Chavear por `ordem` fazia o lookup falhar e a tela cair em "Variante N".
 * Por isso: ordena por `ordem` ASC (o SELECT do embed não tem ORDER BY) e indexa por posição i + 1.
 * Sem sigla de cor de propósito (o embed da Ficha não traz `sigla_sku`; mantém o escopo).
 * Variante sem nome/cor/apelido → só o número.
 */
export function montarLabelByNumero(
  variantesTecido1: readonly VarianteTecido1Label[] | null | undefined,
): Record<number, string> {
  const m: Record<number, string> = {};
  [...(variantesTecido1 ?? [])]
    .sort((a, b) => (a.ordem ?? Number.MAX_SAFE_INTEGER) - (b.ordem ?? Number.MAX_SAFE_INTEGER))
    .forEach((v, i) => {
      const n = i + 1;
      const lbl = varianteLabel({ nome: v.variante_nome, cor: v.variante_cor, apelido: v.variante_apelido });
      m[n] = lbl !== "—" ? `${n} - ${lbl}` : `${n}`;
    });
  return m;
}
