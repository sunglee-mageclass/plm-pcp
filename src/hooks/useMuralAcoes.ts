import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Mural — as AÇÕES que gravam: o pedido de troca de lançamento (Parte 3) e, depois, as das vagas/adesivos/referências (Tasks 10, 12 e 12B só ACRESCENTAM aqui).
 * Cada ação é uma RPC (`mural_pedir_troca`, `mural_cancelar_troca`, `mural_decidir_troca`, `mural_confirmar_resultado_troca`: o servidor é a autoridade — permissão, lacre, lançada, Integração, destino igual); a tela não grava
 * em tabela. Todas invalidam a leitura do quadro (`["mural-dados"]`: o contorno da peça e o lugar dela) e a lista de pedidos (`["mural-pedidos"]`: a aba Aprovações) — também quando o servidor recusa
 * (a recusa quase sempre quer dizer "o quadro que a pessoa vê está velho"). A releitura NÃO é esperada (o aviso de sucesso não espera o quadro inteiro refazer).
 * O ERRO NÃO vira toast aqui: quem chama mostra `mensagemErro(e, "…")` (`@/lib/erro-mensagem`; os textos do Mural estão em `mensagemMural`).
 */
export type PedirTrocaArgs = { modeloId: string; colecaoId: string; subcolecaoId: string | null; semana: string | null; motivo: string };
export type CancelarTrocaArgs = { pedidoId: string };
export type DecidirTrocaArgs = { pedidoId: string; aprovar: boolean; motivo: string };
/** Quem pediu (ou o admin) confirma o RESULTADO da troca (aprovada ou recusada): a peça deixa de ficar verde ou vermelha. */
export type ConfirmarResultadoArgs = { pedidoId: string };
/** `aviso` = `sem_data_no_destino` quando o lançamento de destino não tem data (o card ficou com a dele); senão `null`. */
export type ResultadoDecisao = { status: string; aviso: string | null };

export function useMuralAcoes(): {
  pedirTroca: UseMutationResult<string, unknown, PedirTrocaArgs>;
  cancelarTroca: UseMutationResult<void, unknown, CancelarTrocaArgs>;
  decidirTroca: UseMutationResult<ResultadoDecisao, unknown, DecidirTrocaArgs>;
  confirmarResultado: UseMutationResult<void, unknown, ConfirmarResultadoArgs>;
} {
  const qc = useQueryClient();
  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: ["mural-dados"] });
    void qc.invalidateQueries({ queryKey: ["mural-pedidos"] });
  };

  const pedirTroca = useMutation<string, unknown, PedirTrocaArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_pedir_troca" as any, {
        _modelo_id: v.modeloId, _para_colecao_id: v.colecaoId, _para_subcolecao_id: v.subcolecaoId, _para_semana: v.semana, _motivo: v.motivo,
      });
      if (error) throw error;
      return data as unknown as string;
    },
    onSettled: invalidar,
  });

  const cancelarTroca = useMutation<void, unknown, CancelarTrocaArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_cancelar_troca" as any, { _pedido_id: v.pedidoId });
      if (error) throw error;
    },
    onSettled: invalidar,
  });

  const decidirTroca = useMutation<ResultadoDecisao, unknown, DecidirTrocaArgs>({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc("mural_decidir_troca" as any, { _pedido_id: v.pedidoId, _aprovar: v.aprovar, _motivo: v.motivo });
      if (error) throw error;
      const r = (data ?? {}) as { status?: unknown; aviso?: unknown };
      return { status: typeof r.status === "string" ? r.status : "", aviso: typeof r.aviso === "string" ? r.aviso : null };
    },
    onSettled: invalidar,
  });

  const confirmarResultado = useMutation<void, unknown, ConfirmarResultadoArgs>({
    mutationFn: async (v) => {
      const { error } = await supabase.rpc("mural_confirmar_resultado_troca" as any, { _pedido_id: v.pedidoId });
      if (error) throw error;
    },
    onSettled: invalidar,
  });

  return { pedirTroca, cancelarTroca, decidirTroca, confirmarResultado };
}
