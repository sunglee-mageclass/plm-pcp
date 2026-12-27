// Fechar / reabrir o lacrado no Sheet do Planejamento (dez/2026, Task 6). Uma mutation só para as 2 ações (RPCs `fechar_lacrado` e `reabrir_lacrado`),
// no molde do `useFechamento`: chama a RPC, usa o jsonb de retorno ({lacrado, em, por_nome, rev}) para atualizar a linha do card em cache SEM reler
// (o botão, o Status "Lacrado" e a trava da grade mudam na hora) e depois invalida a query do card e as listas — a releitura confirma e traz o `rev` novo
// (o merge colaborativo do Sheet adota o `rev` sem tocar no rascunho: `lacrado` NÃO faz parte do `Draft`).
// O servidor é a autoridade (permissão, grade, reprovado, gatilho da grade); a tela só chama e traduz o erro. P0409 (`conflito_versao: modelo`) = alguém salvou
// o card depois de a tela abrir: avisa "confira a grade e feche de novo" e relê o card (a tela mostra a grade nova) — tratado ANTES do `mensagemErro` genérico.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { avisoGradeOcDoRetorno } from "@/lib/fechamento";
import {
  aplicarRetornoLacre, ehConflitoVersaoLacrado, rpcLacrado, textoSucessoLacrado, TEXTO_LACRADO_OUTRA_PESSOA_SALVOU,
  type AcaoLacrado, type RetornoLacrado,
} from "@/lib/lacrado";

/** Queries que dependem do lacre (a lista do Planejamento e o quadro do Desenvolvimento pintam a borda verde; o Plan. Tecido lê o card). */
export const QUERY_KEYS_LACRADO = [["modelos-planejamento"], ["modelos-desenvolvimento"], ["plan-tecido-modelos"]] as const;

export type VariaveisLacrado = { acao: AcaoLacrado; rev: number };

export function useLacrado(modeloId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ acao, rev }: VariaveisLacrado): Promise<RetornoLacrado | null> => {
      if (!modeloId) throw new Error("Salve o modelo primeiro.");
      const { nome, args } = rpcLacrado(acao, modeloId, rev);
      const { data, error } = await supabase.rpc(nome as any, args as any);
      if (error) throw error;
      return (data ?? null) as RetornoLacrado | null;
    },
    onSuccess: (retorno, { acao }) => {
      // Atualiza o card em cache já com o retorno (botão, Status e trava mudam na hora); a invalidação abaixo relê e confirma.
      qc.setQueryData(["modelo", modeloId], (old: Record<string, unknown> | null | undefined) => (old ? aplicarRetornoLacre(old, retorno) : old));
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      for (const k of QUERY_KEYS_LACRADO) void qc.invalidateQueries({ queryKey: [...k] });
      toast.success(textoSucessoLacrado(acao));
      // E2: a grade do card acompanha a OC ao reabrir o lacre (e o card relê a dela); se o espelho foi recusado só nele, o aviso diz (o lacre reabriu do mesmo jeito).
      void qc.invalidateQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
      void qc.invalidateQueries({ queryKey: ["plan-comprado-produto", modeloId] });
      if (acao === "reabrir") {
        // A grade do PRODUTO também muda (a OC chega a ele): as listas do Produto Acabado e do Importado releem.
        void qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
        void qc.invalidateQueries({ queryKey: ["produtos-importados"] });
      }
      const aviso = acao === "reabrir" ? avisoGradeOcDoRetorno(retorno) : null;
      if (aviso) toast.warning(aviso, { duration: 12000 });
    },
    onError: (e) => {
      // O card mudou no servidor (alguém salvou): o estado local está velho — avisa e relê para a grade nova aparecer.
      toast.error(ehConflitoVersaoLacrado(e) ? TEXTO_LACRADO_OUTRA_PESSOA_SALVOU : mensagemErro(e, "Não foi possível alterar o lacrado."));
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
    },
  });
}
