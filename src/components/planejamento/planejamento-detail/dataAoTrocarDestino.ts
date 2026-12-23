// Sheet do Planejamento (e Dialog "Novo Modelo"): ao trocar a Coleção, a Subcoleção OU o Lançamento, a Data de Lançamento (planejada) do RASCUNHO passa a ser a data do
// DESTINO inteiro (coleção + subcoleção + lançamento), a mesma regra do Mural (Task 21; dono, 23/dez: "a data deve mudar sozinha"; decisão do coordenador, rodada 2:
// a data segue o destino INTEIRO, não só o lançamento). Regra em `@/lib/data-do-lancamento`.
// Nada grava aqui: a data nova aparece no formulário e vai no Salvar (junto do destino, no payload do rascunho inteiro). Chamado SÓ pelos Selects de Coleção, Subcoleção e
// Lançamento (a lista da Coleção/Subcoleção do OTB; o texto livre, sem OTB, não chama) — nunca por efeito sobre o rascunho (hidratação, merge de colaboração e troca de card
// mexem nesses campos e apagariam a data digitada).
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Draft } from "@/components/planejamento/modelo-shared";
import { carregarColecoesParaData, dataDoLancamento, dataNaTroca, type ClienteDatas } from "@/lib/data-do-lancamento";
import { nomeLancamento, numeroEmTexto, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { dataParaTela } from "@/lib/produto-grade/celulas";

export const TEXTO_DATA_LANC_ERRO = "Não consegui conferir a data do lançamento. A data de lançamento (planejada) não foi alterada: confira na seção Lançamento.";
export const textoDataLancTrocou = (data: string, nomeLanc: string): string =>
  `A data de lançamento (planejada) passou a ser ${dataParaTela(data) ?? data}, a data do lançamento ${nomeLanc} na coleção. Ela só é gravada quando você salvar.`;
/**
 * O aviso de "sem data no destino". A causa não é só o lançamento: a data é a do lançamento DENTRO da subcoleção, na coleção escolhida, e trocar só a Coleção mantém o nome da subcoleção que o card já tinha
 * (que pode nem existir na coleção nova). Por isso o texto diz "esta coleção não tem data para o lançamento X na subcoleção Y"; sem subcoleção no card, fala só do lançamento.
 */
export const textoDataLancSemData = (nomeLanc: string, temData: boolean, subcolecao?: string): string => {
  const sub = (subcolecao ?? "").trim();
  return `Esta coleção não tem data cadastrada para o lançamento ${nomeLanc}${sub ? ` na subcoleção ${sub}` : ""}: a data de lançamento (planejada) ${temData ? "continua como estava" : "continua vazia"}.`;
};

/** O que o Select trocou: só os campos do destino que mudaram (os outros vêm do rascunho vivo). */
export type MudouNoDestino = Partial<Pick<Draft, "colecao_id" | "subcolecao" | "semana">>;
const txt = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

export function criarAoTrocarDestino(o: {
  /** O rascunho vivo (espelho do último render). */
  draftLiveRef: MutableRefObject<Draft>;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** A data está travada para esta pessoa (`perm.planBloqueado`): ela não muda sozinha. */
  dataTravada: boolean;
  lancamentos: readonly LancamentoOpcao[];
}): (mudou: MudouNoDestino) => Promise<void> {
  return async (mudou: MudouNoDestino) => {
    if (o.dataTravada) return;
    const antes = o.draftLiveRef.current;
    // o destino INTEIRO depois da troca: o que o Select acabou de trocar + o que o rascunho já tinha (o rascunho só reflete a troca no próximo render)
    const colecaoId = ("colecao_id" in mudou ? mudou.colecao_id : antes.colecao_id) ?? null;
    const subcolecao = txt("subcolecao" in mudou ? mudou.subcolecao : antes.subcolecao);
    const semana = txt("semana" in mudou ? mudou.semana : antes.semana);
    if (!colecaoId) return; // coleção só em texto (sem OTB): não há data de lançamento cadastrada para seguir
    if (!numeroEmTexto(semana)) return; // sem lançamento escolhido não há data a seguir: a data que está no card (inclusive a digitada à mão) fica
    let colecao;
    try {
      colecao = (await carregarColecoesParaData(supabase as unknown as ClienteDatas, [colecaoId])).get(colecaoId) ?? null;
    } catch {
      toast.error(TEXTO_DATA_LANC_ERRO);
      return;
    }
    // só aplica se, nesse meio-tempo, o destino (coleção, subcoleção, lançamento) e a data continuam como estavam (a pessoa pode ter mexido)
    const agora = o.draftLiveRef.current;
    if (txt(agora.colecao_id) !== colecaoId || txt(agora.subcolecao) !== subcolecao || txt(agora.semana) !== semana || agora.data_lancamento !== antes.data_lancamento) return;
    const r = dataNaTroca({ semanaNova: semana, dataDoNovo: dataDoLancamento(colecao, subcolecao, semana), dataAtual: agora.data_lancamento });
    const nomeLanc = nomeLancamento(o.lancamentos, semana) || semana;
    if (r.aviso) {
      toast.warning(textoDataLancSemData(nomeLanc, !!agora.data_lancamento, subcolecao));
      return;
    }
    if (r.data === (agora.data_lancamento ? agora.data_lancamento : null)) return; // já era essa
    const dataAnterior = agora.data_lancamento;
    o.setDraftTracked((d) => (txt(d.colecao_id) === colecaoId && txt(d.subcolecao) === subcolecao && txt(d.semana) === semana && d.data_lancamento === dataAnterior ? { ...d, data_lancamento: r.data } : d));
    if (r.data) toast.info(textoDataLancTrocou(r.data, nomeLanc));
  };
}
