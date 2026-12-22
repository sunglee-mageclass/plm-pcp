import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { buscarTodas } from "@/lib/buscar-todas";
import { espelhoFotoDoModelo, type FontesFoto } from "@/lib/foto-principal";
import { COLUNAS_PEDIDO_TROCA, type ClienteMural } from "@/lib/mural/consulta";
import { pedidoDaLinha, type PedidoTroca } from "@/lib/mural/troca";

/**
 * Mural › aba Aprovações — a LEITURA dos pedidos de troca de lançamento de UM status. Desenho § 6.4; Task 16.
 * A aba lista TODOS os pedidos da loja (RLS de loja; nenhum filtro de coleção: ela não depende do filtro do quadro), do mais novo ao mais antigo, cada um com a peça embedada (foto, REF, nome).
 * O erro SOBE no `queryFn` (padrão Backend F1: refetch que falha mantém a última lista boa; 1ª carga com erro vira `erro` e a tela mostra "Tentar de novo" — nunca "Nenhum pedido").
 * As colunas são as de `COLUNAS_PEDIDO_TROCA`, que desde a Task 16C trazem `visto_em` e `visto_por_nome`: Aprovados e Recusados dizem se quem pediu já confirmou o resultado.
 */
export type StatusAbaPedidos = "pendente" | "aprovado" | "recusado";

/** O que a aba mostra da peça do pedido. As 4 fontes de foto vão sem escolha: quem decide é `fotoPrincipal`/`useFotoUrl` (hierarquia), na tela. */
export type PecaDoPedido = { id: string; nome: string; ref: string | null; versao: number | null; fontesFoto: FontesFoto };

export type PedidoComPeca = { pedido: PedidoTroca; /** `null` = a peça não veio no embed (a lista não esconde o pedido por isso). */ peca: PecaDoPedido | null };

/** `queryKey` da lista de UM status. O token `"mural-pedidos"` está no mapa do Realtime (`mural_pedidos_troca`) e é invalidado por `useMuralAcoes` depois de pedir, cancelar ou decidir. */
export const chaveMuralPedidos = (tenantId: string, status: StatusAbaPedidos) => ["mural-pedidos", tenantId, status] as const;

/** As colunas da peça embedada (`modelos` é to-one: a FK `modelo_id` aponta para a chave primária). */
export const EMBED_PECA_DO_PEDIDO = "modelos(id, nome, ref, ref_auto, versao, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia)";

const txt = (v: unknown): string | null => (typeof v === "string" ? v.trim() || null : null);

/** O embed `modelos` (objeto, ou lista de um por segurança) como a peça que a aba mostra. Sem peça legível = `null`. A REF é a do card ou a automática, como no quadro. */
export function pecaDoEmbed(embed: unknown): PecaDoPedido | null {
  const bruto = Array.isArray(embed) ? embed[0] : embed;
  if (!bruto || typeof bruto !== "object") return null;
  const m = bruto as Record<string, unknown>;
  const id = txt(m.id);
  if (!id) return null;
  const versao = Number(m.versao);
  return {
    id, nome: txt(m.nome) ?? "", ref: txt(m.ref) ?? txt(m.ref_auto),
    versao: Number.isFinite(versao) && versao > 0 ? versao : null,
    fontesFoto: espelhoFotoDoModelo(m as FontesFoto) ?? {},
  };
}

/** Lê os pedidos de `status` da loja (paginado: o PostgREST corta em 1.000 linhas sem erro). Linha torta (sem id, sem `modelo_id`, status que não existe) e qualquer erro SOBEM. */
export async function buscarPedidosDoStatus(cliente: ClienteMural, status: StatusAbaPedidos): Promise<PedidoComPeca[]> {
  const linhas = await buscarTodas<Record<string, unknown>>((de, ate) =>
    cliente.from("mural_pedidos_troca")
      .select(`${COLUNAS_PEDIDO_TROCA}, de_colecao_id, ${EMBED_PECA_DO_PEDIDO}`)
      .eq("status", status)
      .order("pedido_em", { ascending: false }).order("id")   // pedido_em desc; o id desempata (a paginação precisa de ordem estável)
      .range(de, ate));
  return linhas.map((linha) => ({ pedido: pedidoDaLinha(linha), peca: pecaDoEmbed(linha.modelos) }));
}

export type MuralPedidos = {
  /** A lista lida; `undefined` = ainda não há dado (carregando ou erro). `[]` só quer dizer "nenhum pedido" quando vem de uma leitura que deu certo. */
  itens: PedidoComPeca[] | undefined;
  /** 1ª carga em andamento (a loja ainda resolvendo OU a leitura sem dado e sem falha). */
  carregando: boolean;
  /** A 1ª carga falhou (sem lista anterior): a tela mostra o erro + "Tentar de novo". Falha de REFETCH mantém a última lista boa. */
  erro: boolean;
  /** Uma releitura em andamento (para o botão "Tentando…"). */
  tentando: boolean;
  tentarDeNovo: () => void;
};

export function useMuralPedidos(status: StatusAbaPedidos): MuralPedidos {
  const loja = useActiveTenant();
  const habilitado = !!loja.tenantId;
  const q = useQuery({
    queryKey: chaveMuralPedidos(loja.tenantId, status),
    enabled: habilitado,
    retry: 1, // ~1 s até o erro (em vez dos 3 retries padrão, ~7 s): a aba não fica em branco esperando o aviso
    queryFn: () => buscarPedidosDoStatus(supabase as unknown as ClienteMural, status),
  });

  const itens = q.data;
  // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" o status volta a "pending" (sem dado), mas o erro NÃO some da tela.
  const falhouALeitura = habilitado && itens === undefined && q.errorUpdateCount > 0;
  const erro = loja.erro || falhouALeitura;
  // loja ainda resolvendo = "ainda não sei" (não "sem loja"); resolvida e com loja = lendo, até chegar o dado ou a falha
  const carregando = !loja.erro && (!loja.resolvido || (habilitado && itens === undefined && !falhouALeitura));

  const refetch = q.refetch;
  const tentarDeNovoLoja = loja.tentarDeNovo;
  const tentarDeNovo = useCallback(() => {
    if (loja.erro) tentarDeNovoLoja();
    else void refetch();
  }, [loja.erro, tentarDeNovoLoja, refetch]);

  const tentando = q.isFetching || loja.tentando;
  return useMemo(() => ({ itens, carregando, erro, tentando, tentarDeNovo }), [itens, carregando, erro, tentando, tentarDeNovo]);
}
