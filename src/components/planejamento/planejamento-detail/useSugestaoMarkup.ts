/**
 * T8 (Markup Avançado) — SUGESTÃO INTELIGENTE de preço no Sheet do Planejamento.
 *
 * SÓ no modo `tenant_config.markup_modo === 'avancado'`. No modo SIMPLES este hook devolve
 * `ativo: false` e NADA muda (a seção de Preço segue com a sugestão ,90 de hoje, byte a byte).
 *
 * No avançado, busca a matriz de markup da COLEÇÃO do modelo (`markup_matriz('colecao', …, _micro=false)`)
 * e acha a COMBINAÇÃO daquele card casando as dims que o Sheet conhece (linha / grupo / categoria /
 * sub1). cat.tecido/sub.tecido do `markup_matriz` são DERIVADAS do Tecido 1 e NÃO são reproduzíveis
 * a partir do draft — por isso o casamento ignora essas 2 dims (decisão pragmática da T8): com MACRO
 * (`_micro=false`) sem sub.tecido, o único "resto" é a cat.tecido; quando 2 combinações só diferem por
 * cat.tecido, pegamos a de MAIOR qtd (a mais representativa). Achou → markup da combinação + faixas do
 * escopo. Não achou (modelo sem arquitetura salva) → markup da LINHA (fallback), ainda com as faixas do
 * escopo — a ,90 some no avançado de qualquer jeito (requisito da T8).
 *
 * A sugestão em si é a lib pura `sugestaoInteligente(custo, markup, faixas)` (fonte única, T4); este
 * hook só decide o markup/faixas da combinação. Custo mascarado (sem permissão) é tratado pelo chamador
 * (custo 0 ⇒ `sugestaoInteligente` devolve null ⇒ sem faixas sugeridas).
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { FAIXAS_PADRAO, type ComboMatriz, type MatrizResposta } from "@/components/cadastro/markup/markup-data";

/** O que o Sheet conhece do card para casar a combinação (6 dims; cat.tecido/sub.tecido ficam de fora). */
export type DimsModelo = {
  linhaId: string | null;
  grupoId: string | null;
  categoriaId: string | null;
  subcategoria1Id: string | null;
};

export type SugestaoMarkupResultado = {
  /** true SÓ quando a loja está no modo avançado (e a coleção está pronta). No simples sempre false. */
  ativo: boolean;
  /** carregando a matriz (só relevante quando `ativo`). */
  carregando: boolean;
  /** markup da combinação casada; null = sem combinação (o chamador cai no markup da LINHA). */
  markupCombinacao: number | null;
  /** faixas (pontos de preço) do escopo; cai na régua padrão se o escopo ainda não tem faixas salvas. */
  faixas: number[];
  /** faixa-alvo da combinação (só p/ destacar "no alvo"); null quando não há arquitetura salva. */
  precoMin: number | null;
  precoMax: number | null;
};

/** Mesmo COALESCE-sentinela do banco: null vira "" só p/ comparar chaves de combinação. */
function eq(a: string | null, b: string | null): boolean {
  return (a ?? "") === (b ?? "");
}

/**
 * Acha a combinação do modelo na matriz casando linha/grupo/categoria/sub1 (as dims que o Sheet tem).
 * Pode haver 2+ combinações que só diferem por cat.tecido (derivada do Tecido 1, que o draft não expõe):
 * escolhe a de MAIOR qtd (a mais representativa do grupo). null se nenhuma casa.
 */
export function acharCombinacao(combinacoes: readonly ComboMatriz[], dims: DimsModelo): ComboMatriz | null {
  const casam = combinacoes.filter(
    (c) =>
      eq(c.linha_id, dims.linhaId) &&
      eq(c.grupo_id, dims.grupoId) &&
      eq(c.categoria_id, dims.categoriaId) &&
      eq(c.subcategoria1_id, dims.subcategoria1Id),
  );
  if (casam.length === 0) return null;
  return casam.reduce((best, c) => (c.qtd > best.qtd ? c : best), casam[0]);
}

/**
 * Hook: no avançado, busca a matriz da coleção do modelo e devolve markup/faixas da combinação dele.
 * `enabled` só quando o modo é avançado E há coleção — no simples nem consulta.
 */
export function useSugestaoMarkup(params: {
  modo: "simples" | "avancado";
  colecaoId: string | null;
  dims: DimsModelo;
}): SugestaoMarkupResultado {
  const { modo, colecaoId, dims } = params;
  const ativo = modo === "avancado" && !!colecaoId;

  const { data, isLoading } = useQuery({
    queryKey: ["markup-sugestao-sheet", colecaoId],
    enabled: ativo,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<MatrizResposta> => {
      const { data, error } = await (supabase.rpc as any)("markup_matriz", {
        _nivel: "colecao",
        _colecao_id: colecaoId,
        _subcolecao_id: null,
        _mes_id: null,
        _ano_id: null,
        _micro: false,
      });
      if (error) throw error;
      const r = (data ?? {}) as Partial<MatrizResposta>;
      return {
        nivel: "colecao",
        faixas: Array.isArray(r.faixas) ? r.faixas.map(Number).filter((n) => n > 0) : [],
        combinacoes: Array.isArray(r.combinacoes) ? (r.combinacoes as ComboMatriz[]) : [],
      };
    },
  });

  if (!ativo) {
    return { ativo: false, carregando: false, markupCombinacao: null, faixas: [], precoMin: null, precoMax: null };
  }

  const combo = data ? acharCombinacao(data.combinacoes, dims) : null;
  // Faixas do escopo; sem faixas salvas ainda, usa a régua padrão (o avançado nunca cai na ,90).
  const faixas = data && data.faixas.length > 0 ? data.faixas : FAIXAS_PADRAO;

  return {
    ativo: true,
    carregando: isLoading,
    markupCombinacao: combo?.markup ?? null,
    faixas,
    precoMin: combo?.preco_min ?? null,
    precoMax: combo?.preco_max ?? null,
  };
}
