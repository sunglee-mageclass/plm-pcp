// Fechamento de custo/preço no Sheet do Planejamento (dez/2026, Task 4). Uma mutation só para as 4 ações (fechar/reabrir custo, fechar/reabrir
// preço varejo|atacado): chama a RPC, usa o jsonb de retorno ({custo, preco_varejo, preco_atacado} → {em, por_nome}) para atualizar a linha
// do card em cache SEM reler e depois invalida a query do card (e as listas) — a releitura confirma e traz o `rev` novo (o merge colaborativo
// do Sheet adota o `rev` sem tocar no rascunho: as colunas de fechamento não fazem parte do `Draft`).
// O servidor é a autoridade (gatilhos de trava + permissão + ordem custo→preço); a tela só chama e traduz o erro (`mensagemErro`).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { aplicarRetornoNaLinha, avisoGradeOcDoRetorno, rpcDaAcao, textoSucessoAcao, type AcaoFechamento, type EstadoFechamento, type RetornoComGradeOc } from "@/lib/fechamento";

/** Queries que dependem dos flags de fechamento (a lista do Planejamento filtra por eles — Task 5). */
export const QUERY_KEYS_FECHAMENTO = [["modelos-planejamento"], ["modelos-desenvolvimento"]] as const;

export function useFechamento(modeloId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (acao: AcaoFechamento): Promise<(Partial<EstadoFechamento> & RetornoComGradeOc) | null> => {
      if (!modeloId) throw new Error("Salve o modelo primeiro.");
      const { nome, args } = rpcDaAcao(acao, modeloId);
      const { data, error } = await supabase.rpc(nome as any, args as any);
      if (error) throw error;
      return (data ?? null) as (Partial<EstadoFechamento> & RetornoComGradeOc) | null;
    },
    onSuccess: (retorno, acao) => {
      // Atualiza o card em cache já com o retorno (o selo/trava mudam na hora); a invalidação abaixo relê e confirma.
      qc.setQueryData(["modelo", modeloId], (old: Record<string, unknown> | null | undefined) => (old ? aplicarRetornoNaLinha(old, retorno) : old));
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      for (const k of QUERY_KEYS_FECHAMENTO) void qc.invalidateQueries({ queryKey: [...k] });
      toast.success(textoSucessoAcao(acao));
      if (acao.tipo === "reabrir_custo") {
        // E2: reabrir o custo leva a grade do pedido (OC) ao produto e ao card: a grade do card relê; se o espelho foi recusado só nele, o aviso diz (o custo reabriu do mesmo jeito).
        void qc.invalidateQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
        void qc.invalidateQueries({ queryKey: ["plan-comprado-produto", modeloId] });
        // A grade do PRODUTO também muda (a OC chega a ele): as listas do Produto Acabado e do Importado releem.
        void qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
        void qc.invalidateQueries({ queryKey: ["produtos-importados"] });
        const aviso = avisoGradeOcDoRetorno(retorno);
        if (aviso) toast.warning(aviso, { duration: 12000 });
      }
    },
    onError: (e) => {
      // Recusa do servidor (ordem custo→preço, custo pendente, permissão, aba velha): mostra o texto PT e relê o card (o estado local pode estar velho).
      toast.error(mensagemErro(e, "Não foi possível alterar o fechamento."));
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
    },
  });
}
