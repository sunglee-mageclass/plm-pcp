// Deploy E (b) segurança — quais cards têm produto (Acabado/Importado) em PEDIDO DE COMPRA (OC encomendada ou recebida). O banco recusa excluir esse card (`42501 card_com_oc`);
// as telas do Excluir (Sheet, lista, Plan. Tecido) usam esta leitura para NÃO oferecer o que o banco recusaria e dizer o motivo ("OC nº <n>").
// Fonte: RPC `cards_com_oc(uuid[])` (login obrigatório; só cards da loja; no máximo 2.000 ids por chamada — aqui em blocos de 1.000, abaixo do teto de 1.000 linhas por resposta do PostgREST). "Tem OC" = o id está em `porId` (o nº pode vir vazio).
// Quem lê: UMA leitura por tela (Plan. Tecido: `PlanTecidoSheet`, por prop ao `ModelCard`; lista: `criacao.planejamento`; Sheet: o card aberto) — nunca uma consulta por card.
// ⚠️ Leitura que falha NUNCA vira "sem OC": o erro SOBE (a consulta fica em erro) e `pronto` só é verdade com a leitura inteira em dia.
import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";

/**
 * Ids por chamada. O banco aceita até 2.000 (`P0001 cards_com_oc_muitos` acima disto), mas a resposta tem uma linha por card COM OC e o PostgREST corta em 1.000 linhas SEM erro:
 * com 1.000 ids a resposta nunca passa do teto (no máximo 1 linha por id), então nenhum card com OC some do mapa como se estivesse "sem OC".
 */
export const TAMANHO_BLOCO_CARDS_COM_OC = 1000;

type RespostaBloco = { data: unknown; error: unknown };
type ChamarBloco = (bloco: string[]) => PromiseLike<RespostaBloco>;

const chamarRpc: ChamarBloco = (bloco) => supabase.rpc("cards_com_oc" as any, { _modelo_ids: bloco } as any) as unknown as PromiseLike<RespostaBloco>;

/**
 * Lê os pedidos de compra dos cards, em blocos de até 1.000 ids: `modelo_id → nº da OC` (`""` = há OC sem número). Um bloco com erro, ou uma resposta que não é lista, LANÇA —
 * nunca devolve um mapa parcial como se os outros cards não tivessem OC. `chamar` só existe para o teste.
 */
export async function buscarCardsComOc(ids: readonly string[], chamar: ChamarBloco = chamarRpc): Promise<Map<string, string>> {
  const porId = new Map<string, string>();
  for (let i = 0; i < ids.length; i += TAMANHO_BLOCO_CARDS_COM_OC) {
    const { data, error } = await chamar(ids.slice(i, i + TAMANHO_BLOCO_CARDS_COM_OC) as string[]);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("cards_com_oc: resposta inesperada do banco");
    for (const r of data as { modelo_id: string; oc_numero: string | null }[]) porId.set(r.modelo_id, r.oc_numero ?? "");
  }
  return porId;
}

const SEM_CARDS = new Map<string, string>();

export type CardsComOc = {
  /** `modelo_id → nº da OC` dos cards COM produto em pedido de compra (só vale quando `pronto`). */
  porId: Map<string, string>;
  /** A leitura chegou inteira (ou não há o que ler). Antes disso `porId` vazio NÃO quer dizer "sem OC". */
  pronto: boolean;
  /** A leitura falhou e não há dado nenhum: o Excluir fica travado + "Tentar de novo" (`recarregar`). */
  erro: boolean;
  recarregando: boolean;
  recarregar: () => Promise<unknown>;
};

/**
 * Chave própria `["cards-com-oc", loja, <ids ordenados>]` (ids repetidos contam uma vez): outra lista de ids = outra leitura, nunca o mapa da lista anterior. Sem `keepPreviousData`.
 * Sem ids (vaga sem card, Dialog "Novo card"): `pronto` sem consultar o banco. Relê a cada montagem (staleTime 0, padrão) e no foco da janela; qualquer recusa `card_com_oc` invalida o prefixo.
 */
export function useCardsComOc(ids: readonly string[]): CardsComOc {
  const tenantId = useActiveTenantId();
  const ordenados = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const q = useQuery({
    queryKey: ["cards-com-oc", tenantId, ordenados],
    enabled: ordenados.length > 0 && !!tenantId,
    retry: 1,
    queryFn: () => buscarCardsComOc(ordenados),
  });
  const { refetch } = q;
  const recarregar = useCallback(() => refetch(), [refetch]);
  const semIds = ordenados.length === 0;
  return {
    porId: semIds ? SEM_CARDS : (q.data ?? SEM_CARDS),
    pronto: semIds || q.data !== undefined,
    erro: !semIds && q.isError && q.data === undefined,
    recarregando: q.isError && q.isFetching,
    recarregar,
  };
}
