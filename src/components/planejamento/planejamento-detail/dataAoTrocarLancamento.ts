// Sheet do Planejamento (e Dialog "Novo Modelo"): ao trocar o Lançamento, a Data de Lançamento (planejada) do RASCUNHO passa a ser a data do lançamento
// novo na coleção/subcoleção do card — a mesma regra do Mural (Task 21; dono, 23/dez: "a data deve mudar sozinha"). Regra em `@/lib/data-do-lancamento`.
// Nada grava aqui: a data nova aparece no formulário e vai no Salvar (junto da semana, no payload do rascunho inteiro). Chamado SÓ pelo Select do
// Lançamento — nunca por efeito sobre `draft.semana` (hidratação, merge de colaboração e troca de card mexem na semana e apagariam a data digitada).
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Draft } from "@/components/planejamento/modelo-shared";
import { carregarColecoesParaData, dataDoLancamento, dataNaTroca, type ClienteDatas } from "@/lib/data-do-lancamento";
import { nomeLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { dataParaTela } from "@/lib/produto-grade/celulas";

export const TEXTO_DATA_LANC_ERRO = "Não consegui conferir a data do lançamento. A data de lançamento (planejada) não foi alterada: confira na seção Lançamento.";
export const textoDataLancTrocou = (data: string, nomeLanc: string): string =>
  `A data de lançamento (planejada) passou a ser ${dataParaTela(data) ?? data}, a data do lançamento ${nomeLanc} na coleção. Ela só é gravada quando você salvar.`;
export const textoDataLancSemData = (nomeLanc: string, temData: boolean): string =>
  `O lançamento ${nomeLanc} não tem data cadastrada nesta coleção: a data de lançamento (planejada) ${temData ? "continua como estava" : "continua vazia"}.`;

export function criarAoTrocarLancamento(o: {
  /** O rascunho vivo (espelho do último render). */
  draftLiveRef: MutableRefObject<Draft>;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** A data está travada para esta pessoa (`perm.planBloqueado`): ela não muda sozinha. */
  dataTravada: boolean;
  lancamentos: readonly LancamentoOpcao[];
}): (semanaNova: string) => Promise<void> {
  return async (semanaNova: string) => {
    if (o.dataTravada) return;
    const antes = o.draftLiveRef.current;
    const colecaoId = antes.colecao_id;
    if (!colecaoId) return; // coleção só em texto (sem OTB): não há data de lançamento cadastrada para seguir
    let colecao;
    try {
      colecao = (await carregarColecoesParaData(supabase as unknown as ClienteDatas, [colecaoId])).get(colecaoId) ?? null;
    } catch {
      toast.error(TEXTO_DATA_LANC_ERRO);
      return;
    }
    // só aplica se, nesse meio-tempo, o lançamento, a coleção, a subcoleção e a data continuam como estavam (a pessoa pode ter mexido)
    const agora = o.draftLiveRef.current;
    if (agora.semana !== semanaNova || agora.colecao_id !== colecaoId || agora.subcolecao !== antes.subcolecao || agora.data_lancamento !== antes.data_lancamento) return;
    const r = dataNaTroca({ semanaNova, dataDoNovo: dataDoLancamento(colecao, agora.subcolecao, semanaNova), dataAtual: agora.data_lancamento });
    const nomeLanc = nomeLancamento(o.lancamentos, semanaNova) || semanaNova;
    if (r.aviso) {
      toast.warning(textoDataLancSemData(nomeLanc, !!agora.data_lancamento));
      return;
    }
    if (r.data === (agora.data_lancamento ? agora.data_lancamento : null)) return; // já era essa
    const dataAnterior = agora.data_lancamento;
    o.setDraftTracked((d) => (d.semana === semanaNova && d.data_lancamento === dataAnterior ? { ...d, data_lancamento: r.data } : d));
    if (r.data) toast.info(textoDataLancTrocou(r.data, nomeLanc));
  };
}
