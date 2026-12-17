/**
 * Markup Avançado — tipos, leitura de config e queries (T5/T6).
 *
 * `markup_matriz` / `markup_arquitetura_salvar` são RPCs novas que ainda não entraram no
 * `types.ts` gerado do Supabase — por isso os `.rpc(... as any)`.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useOpts } from "@/components/planejamento/modelo-shared";
import { fotoPrincipal } from "@/lib/foto-principal";

export type NivelEscopo = "colecao" | "colsub" | "mesano";

export type EscopoSel = {
  nivel: NivelEscopo;
  colecaoId: string | null;
  subcolecaoId: string | null;
  mesId: string | null;
  anoId: string | null;
};

/** Um modelo da combinação, como volta do `markup_matriz` (array `modelos`). */
export type ModeloCombo = {
  id: string;
  nome: string | null;
  /** custo do modelo (null = sem custo OU usuário sem permissão de ver custos) */
  custo: number | null;
  preco: number | null;
  fotos_modelo: string[] | null;
  croqui_url: string | null;
  desenho_tecnico_url: string | null;
};

/** Uma combinação como volta do `markup_matriz` (6 dims + nomes + custos/preços + arquitetura salva + modelos). */
export type ComboMatriz = {
  linha_id: string | null;
  linha_nome: string | null;
  grupo_id: string | null;
  grupo_nome: string | null;
  categoria_id: string | null;
  categoria_nome: string | null;
  subcategoria1_id: string | null;
  subcategoria1_nome: string | null;
  categoria_tecido_id: string | null;
  categoria_tecido_nome: string | null;
  subcategoria_tecido_id: string | null;
  subcategoria_tecido_nome: string | null;
  qtd: number;
  precos: number[];
  custos: number[];
  markup: number | null;
  preco_min: number | null;
  preco_max: number | null;
  modelos_alvo: number | null;
  ocasiao: string | null;
  /** modelos da combinação (id/nome/custo/preço + 3 caminhos de foto), ordenados por nome (T3 estendida). */
  modelos: ModeloCombo[];
};

export type MatrizResposta = {
  nivel: NivelEscopo;
  faixas: number[];
  combinacoes: ComboMatriz[];
};

/** Régua de faixas padrão (do mockup v12) — usada quando o escopo ainda não tem faixas salvas. */
export const FAIXAS_PADRAO: number[] = [58, 68, 78, 88, 98, 118, 148, 198, 248, 298, 348, 398, 498, 598, 798, 998];

/** O escopo está "completo" o bastante para consultar a matriz? */
export function escopoPronto(e: EscopoSel): boolean {
  if (e.nivel === "colecao") return !!e.colecaoId;
  if (e.nivel === "colsub") return !!e.colecaoId && !!e.subcolecaoId;
  return !!e.mesId && !!e.anoId;
}

/** Modo de markup da loja (simples | avançado). Cai em "simples" por padrão (como o banco). */
export function useMarkupModo(): { modo: "simples" | "avancado"; isLoading: boolean } {
  const tenantId = useActiveTenantId();
  const { data, isLoading } = useQuery({
    queryKey: ["tenant_config", "markup_modo", tenantId],
    enabled: !!tenantId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tenant_config")
        .select("markup_modo")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return (data as { markup_modo?: string | null } | null)?.markup_modo === "avancado" ? "avancado" : "simples";
    },
  });
  return { modo: data ?? "simples", isLoading };
}

export type OpcaoId = { id: string; nome: string };

/** Opções dos filtros de escopo: coleções (OTB), meses e anos — todas com id+nome (da loja). */
export function useOpcoesEscopo() {
  const colecoes = useQuery({
    queryKey: ["markup-opts", "colecoes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("colecoes").select("id, nome").order("nome");
      if (error) throw error;
      return (data ?? []) as OpcaoId[];
    },
  });
  // meses/anos: colunas `mes`/`ano` (não `nome`) e ordenação própria — reusa o `useOpts` do Planejamento.
  const meses = useOpts("meses", "mes");
  const anos = useOpts("anos", "ano");
  return {
    colecoes: colecoes.data ?? [],
    meses: (meses.data ?? []) as OpcaoId[],
    anos: (anos.data ?? []) as OpcaoId[],
    isLoading: colecoes.isLoading || meses.isLoading || anos.isLoading,
  };
}

/** Subcoleções de UMA coleção (id+nome), para o nível colsub. */
export function useSubcolecoes(colecaoId: string | null) {
  const { data } = useQuery({
    queryKey: ["markup-opts", "subcolecoes", colecaoId],
    enabled: !!colecaoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("colecao_subcolecoes")
        .select("id, nome")
        .eq("colecao_id", colecaoId!)
        .order("ordem");
      if (error) throw error;
      return (data ?? []) as OpcaoId[];
    },
  });
  return data ?? [];
}

/** Lê a arquitetura/mix de preços de UM escopo via `markup_matriz`. Erro SOBE (não engole). */
export async function buscarMatriz(e: EscopoSel, micro: boolean): Promise<MatrizResposta> {
  const { data, error } = await (supabase.rpc as any)("markup_matriz", {
    _nivel: e.nivel,
    _colecao_id: e.colecaoId,
    _subcolecao_id: e.subcolecaoId,
    _mes_id: e.mesId,
    _ano_id: e.anoId,
    _micro: micro,
  });
  if (error) throw error;
  const r = (data ?? {}) as Partial<MatrizResposta>;
  const combinacoes = Array.isArray(r.combinacoes)
    ? (r.combinacoes as ComboMatriz[]).map((c) => ({ ...c, modelos: Array.isArray(c.modelos) ? c.modelos : [] }))
    : [];
  return {
    nivel: (r.nivel as NivelEscopo) ?? e.nivel,
    faixas: Array.isArray(r.faixas) ? r.faixas.map(Number).filter((n) => n > 0) : [],
    combinacoes,
  };
}

/** Query da matriz do escopo atual. `enabled` só quando o escopo está pronto. */
export function useMatriz(e: EscopoSel, micro: boolean) {
  return useQuery({
    queryKey: ["markup-matriz", e.nivel, e.colecaoId, e.subcolecaoId, e.mesId, e.anoId, micro],
    enabled: escopoPronto(e),
    queryFn: () => buscarMatriz(e, micro),
  });
}

/**
 * O caminho de foto do modelo pela hierarquia do dono (fonte única `foto-principal.ts`): modelo > croqui > desenho técnico > referência.
 * Residual documentado (desenho §3.2, sem SQL): a RPC `_markup_matriz_core` NÃO devolve `fotos_referencia`, então aqui a referência não entra (modelo sem as 3 fotos = sem foto).
 */
export function fotoDoModelo(m: ModeloCombo): string | null {
  return fotoPrincipal(m);
}

/**
 * Markup MÉDIO da combinação = média do (preço ÷ custo) dos modelos que têm custo>0 E preço>0.
 * null se nenhum modelo qualifica (sem custo — inclui usuário sem permissão de ver custos — ou sem preço).
 */
export function markupMedio(modelos: ModeloCombo[]): number | null {
  const mks = (modelos ?? [])
    .filter((m) => (m.custo ?? 0) > 0 && (m.preco ?? 0) > 0)
    .map((m) => (m.preco as number) / (m.custo as number));
  if (!mks.length) return null;
  return mks.reduce((a, b) => a + b, 0) / mks.length;
}
