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

export type NivelEscopo = "colecao" | "colsub" | "mesano";

export type EscopoSel = {
  nivel: NivelEscopo;
  colecaoId: string | null;
  subcolecaoId: string | null;
  mesId: string | null;
  anoId: string | null;
};

/** Uma combinação como volta do `markup_matriz` (6 dims + nomes + custos/preços + arquitetura salva). */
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
  return {
    nivel: (r.nivel as NivelEscopo) ?? e.nivel,
    faixas: Array.isArray(r.faixas) ? r.faixas.map(Number).filter((n) => n > 0) : [],
    combinacoes: Array.isArray(r.combinacoes) ? (r.combinacoes as ComboMatriz[]) : [],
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

/** Um modelo da combinação, com os caminhos de foto (p/ o hover no bloco expandido). */
export type ModeloCombo = {
  id: string;
  nome: string | null;
  preco_venda: number | null;
  fotos_modelo: string[] | null;
  croqui_url: string | null;
  desenho_tecnico_url: string | null;
};

/** O caminho de foto preferido (ordem do dono): fotos_modelo[0] ‖ croqui_url → desenho_tecnico_url. */
export function fotoDoModelo(m: ModeloCombo): string | null {
  const primeira = Array.isArray(m.fotos_modelo) && m.fotos_modelo.length ? m.fotos_modelo[0] : null;
  return primeira || m.croqui_url || m.desenho_tecnico_url || null;
}

/**
 * Modelos de UMA combinação (dims diretas de `modelos`: linha/categoria/subcategoria1) dentro do
 * escopo atual, para o bloco expandido (nome + custo/preço + fotos no hover).
 *
 * ⚠️ Filtra pelas dimensões que vivem direto em `modelos` (linha_id, categoria_principal_id,
 * subcategoria1_id) + o escopo. A Cat./Subcat. de tecido do `markup_matriz` é DERIVADA do Tecido 1
 * (via modelo_tecidos→artigos) e NÃO é reproduzida aqui — quando duas combinações só diferem por
 * categoria de tecido, o bloco expandido pode listar modelos das duas. É honesto para o hover de
 * foto/custo; se precisar de precisão por cat.tecido, a RPC T3 passa a devolver modelos por
 * combinação (ver relatório).
 */
export function useModelosDaCombinacao(
  escopo: EscopoSel,
  dims: { linha_id: string | null; categoria_id: string | null; subcategoria1_id: string | null },
  ativo: boolean,
) {
  return useQuery({
    queryKey: [
      "markup-combo-modelos", escopo.nivel, escopo.colecaoId, escopo.subcolecaoId, escopo.mesId, escopo.anoId,
      dims.linha_id, dims.categoria_id, dims.subcategoria1_id,
    ],
    enabled: ativo && escopoPronto(escopo),
    queryFn: async () => {
      let q = supabase
        .from("modelos")
        .select("id, nome, preco_venda, fotos_modelo, croqui_url, desenho_tecnico_url")
        .not("status_desenvolvimento", "ilike", "reprovado")
        .not("status_planejamento", "ilike", "reprovado");
      // escopo
      if (escopo.nivel === "colecao") q = q.eq("colecao_id", escopo.colecaoId!);
      else if (escopo.nivel === "colsub") q = q.eq("colecao_id", escopo.colecaoId!);
      else q = q.eq("mes_id", escopo.mesId!).eq("ano_id", escopo.anoId!);
      // dims diretas (null = IS NULL)
      q = dims.linha_id ? q.eq("linha_id", dims.linha_id) : q.is("linha_id", null);
      q = dims.categoria_id ? q.eq("categoria_principal_id", dims.categoria_id) : q.is("categoria_principal_id", null);
      q = dims.subcategoria1_id ? q.eq("subcategoria1_id", dims.subcategoria1_id) : q.is("subcategoria1_id", null);
      const { data, error } = await q.order("nome");
      if (error) throw error;
      return (data ?? []) as ModeloCombo[];
    },
  });
}
