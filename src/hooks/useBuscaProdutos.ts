import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { buscarTodas } from "@/lib/buscar-todas";
import { filtrarProdutos } from "@/lib/direcionamento-indice";
import { ehReprovadoStatus } from "@/lib/reprovado";
import type { ItemLupa } from "@/components/shared/LupaProduto";

export type TelaBuscaProdutos = "plan-tecido" | "produto-acabado" | "produto-importado";

/** `ItemLupa` + a coleção do produto (a lista de coleções resolve o NOME dela; este hook não pede `modelos.colecao`). */
export type ItemLupaLoja = ItemLupa & { colecaoId: string | null };

/** Resultados devolvidos ao bloco "Produtos" da lista de coleções (D10). */
export const LIMITE_BUSCA_PRODUTOS = 30;
/** Abaixo disto não consulta nem lista (1 letra casaria a loja inteira). */
const MIN_CARACTERES = 2;

type Linha = {
  id: string;
  nome: string | null;
  ref: string | null;
  colecao_id: string | null;
  subcolecao: string | null;
  status_desenvolvimento?: string | null;
  status_planejamento?: string | null;
  status?: string | null;
};

async function carregar(tela: TelaBuscaProdutos): Promise<ItemLupaLoja[]> {
  if (tela === "plan-tecido") {
    // Mesmo recorte do `PlanTecidoSheet` (só interno/origem nula: comprado não consome tecido). NUNCA a coluna `colecao`
    // (anti-drift `colecao-rotulo-antidrift`): a coleção sai por `colecao_id`, o nome o chamador já tem.
    const rows = await buscarTodas<Linha>(
      (de, ate) =>
        (supabase.from("modelos") as any)
          .select("id, nome, ref, colecao_id, subcolecao, status_desenvolvimento, status_planejamento")
          .or("origem.is.null,origem.eq.interno")
          .order("id")
          .range(de, ate),
    );
    return rows.map((r) => paraItem(r, ehReprovadoStatus(r.status_desenvolvimento, r.status_planejamento)));
  }
  const tabela = tela === "produto-acabado" ? "produtos_acabados" : "produtos_importados";
  const rows = await buscarTodas<Linha>(
    (de, ate) =>
      (supabase.from(tabela as any) as any)
        .select("id, nome, ref, colecao_id, subcolecao, status")
        .order("id")
        .range(de, ate),
  );
  return rows.map((r) => paraItem(r, r.status === "reprovado"));
}

const paraItem = (r: Linha, reprovado: boolean): ItemLupaLoja => ({
  id: r.id,
  nome: r.nome ?? null,
  ref: r.ref ?? null,
  sub: r.subcolecao || null,
  detalhe: null,
  reprovado,
  colecaoId: r.colecao_id ?? null,
});

/**
 * Busca de produtos da LOJA inteira para a lupa da LISTA de coleções (Plan. Tecido, Produto Acabado, Produto Importado):
 * achar um produto que está em OUTRA coleção. Query leve (id, nome, REF, coleção, sub, status), paginada por `buscarTodas`
 * (o PostgREST corta em 1.000), guardada por (tela, loja) — o termo NÃO entra na key: digitar mais refina no cliente,
 * sem nova consulta. Só consulta com termo ≥ 2 caracteres; antes disso devolve lista vazia.
 */
export function useBuscaProdutos(
  tela: TelaBuscaProdutos,
  termo: string,
): { itens: ItemLupaLoja[]; carregando: boolean; erro: boolean } {
  const tenantId = useActiveTenantId();
  const ativo = termo.trim().length >= MIN_CARACTERES;
  const q = useQuery({
    queryKey: ["busca-produtos", tela, tenantId],
    enabled: ativo && !!tenantId,
    staleTime: 5 * 60 * 1000,
    retry: 1, // ~1 s até o aviso (convenção "carregar sem enganar"), não os ~7 s do padrão
    queryFn: () => carregar(tela),
  });
  const dados = q.data;
  // O filtro e o corte são locais: a lista inteira fica no cache, o termo só escolhe o que mostrar.
  const itens = useMemo(
    () => (ativo && dados ? filtrarProdutos(dados, termo).slice(0, LIMITE_BUSCA_PRODUTOS) : []),
    [ativo, dados, termo],
  );
  return {
    itens,
    carregando: ativo && q.isLoading,
    // Refetch que falha com lista já guardada NÃO é erro de tela (mantém o último valor bom).
    erro: ativo && q.isError && dados === undefined,
  };
}
