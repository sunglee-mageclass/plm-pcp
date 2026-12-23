// Os 6 campos que moravam na seção "Coleção" do Sheet/Dialog do Planejamento (Coleção · Subcoleção · Linha · Lançamento · Mês de
// Planejamento · Ano). Frente do Lançamento configurável (11/dez/2026): o dono mandou a seção inteira para DENTRO de "Informações Gerais
// do Produto", depois das Subcategorias e antes do Título para a página — `InfoGeraisSecao` recebe este bloco por um slot
// (`colecaoCampos`) para não repassar a lista toda de OTB/lançamento por props.
// MOVIDO como estava, SEM mudança de comportamento: OTB ligado = selects (com `orcLabel`), sem OTB = texto livre; Lançamento espera a
// lista da loja (M2: "Tentar de novo"); o `fieldset` compartilhado e o `planBloqueado` extra só na Coleção texto livre; os mesmos
// `setDraftTracked` (inclusive o que preenche Mês/Ano a partir da coleção do OTB). Componente PURO por props (os hooks ficam no orquestrador).
import type { Dispatch, SetStateAction } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { orcLabel, type useOrcamento } from "@/components/otb/orcamento";
import { opcoesLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { FieldSelect, FieldText } from "@/components/planejamento/planejamento-detail/campos";
import type { Draft, Opt } from "@/components/planejamento/modelo-shared";
import type { useFieldLabels } from "@/hooks/useFieldLabels";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";
import type { MudouNoDestino } from "@/components/planejamento/planejamento-detail/dataAoTrocarDestino";

export type ColecaoOtbOpt = { id: string; nome: string; mes_id: string | null; ano_id: string | null };

export function ColecaoCampos({
  draft, setDraftTracked, fl, otbOn, colecoes, orc, subcolecoesOpts, linhas, meses, anos,
  lancamentos, lancPronto, lancErro, lancRefetch, compartilhadoBloqueado, planBloqueado, onTrocarDestino,
}: {
  draft: Draft;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  fl: ReturnType<typeof useFieldLabels>;
  /** Módulo OTB ligado: Coleção/Subcoleção viram listas (as coleções planejadas); desligado = texto livre. */
  otbOn: boolean;
  colecoes: ColecaoOtbOpt[];
  orc: ReturnType<typeof useOrcamento>;
  /** Subcoleções da coleção escolhida (só com OTB). */
  subcolecoesOpts: string[];
  linhas: Opt[];
  meses: Opt[];
  anos: Opt[];
  /** Lançamento configurável da loja (Cadastro › Atributos): o card guarda o NÚMERO; o select mostra o NOME. */
  lancamentos: readonly LancamentoOpcao[];
  lancPronto: boolean;
  lancErro: boolean;
  lancRefetch: () => unknown;
  /** P-53 A: Coleção/Subcoleção/Linha/Semana/Mês/Ano são COMPARTILHADOS — o Dev também os grava; editável se qualquer um dos 2 Sheets deixava. */
  compartilhadoBloqueado: boolean;
  /** Fix 2 (item 2): a Coleção em texto livre (sem OTB) era campo só do Planejamento — trava extra SÓ nela. */
  planBloqueado: boolean;
  /** Task 21 (rodada 2): depois de gravar a Coleção, a Subcoleção OU o Lançamento novo no rascunho, o orquestrador acerta a Data de Lançamento (planejada) pela data do DESTINO inteiro (`criarAoTrocarDestino`). */
  onTrocarDestino?: (mudou: MudouNoDestino) => void | Promise<void>;
}) {
  return (
    <fieldset disabled={compartilhadoBloqueado} className="contents">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {otbOn ? (
        <FieldSelect
          label={fl("colecao")}
          value={draft.colecao_id ?? null}
          onChange={(v) => {
            const col = colecoes.find((c) => c.id === v);
            setDraftTracked((d) => ({ ...d, colecao_id: v, colecao: col?.nome ?? d.colecao,
              mes_id: d.mes_id ?? col?.mes_id ?? null, ano_id: d.ano_id ?? col?.ano_id ?? null }));
            void onTrocarDestino?.({ colecao_id: v });
          }}
          options={colecoes.map((c) => ({ id: c.id, nome: orcLabel(c.nome, orc.colecao(c.id)) }))}
          corvoAlvo="colecao_preenchida"
        />
      ) : (
        // Fix 2 (item 2, re-revisão) — Coleção texto livre (lojas SEM OTB): o Dev antigo nem MOSTRAVA esse campo sem OTB (era um campo só do
        // Sheet do Planejamento nesse modo) — trava adicional SÓ aqui com `planBloqueado`, por cima do fieldset compartilhado do bloco
        // (Coleção permanece em CAMPOS_COMPARTILHADOS_DRAFT — o select do OTB grava junto do `colecao_id`, que é compartilhado de verdade).
        <fieldset disabled={planBloqueado} className="contents">
          <FieldText label={fl("colecao")} value={draft.colecao} onChange={(v) => setDraftTracked((d) => ({ ...d, colecao: v }))} corvoAlvo="colecao_preenchida" />
        </fieldset>
      )}
      {otbOn ? (
        <FieldSelect
          label="Subcoleção"
          value={draft.subcolecao || null}
          onChange={(v) => { setDraftTracked((d) => ({ ...d, subcolecao: v })); void onTrocarDestino?.({ subcolecao: v }); }}
          options={Array.from(new Set([...subcolecoesOpts, ...(draft.subcolecao ? [draft.subcolecao] : [])])).map((s) => ({ id: s, nome: orcLabel(s, orc.subcolecao(draft.colecao_id, s)) }))}
          corvoAlvo="subcolecao_preenchida"
        />
      ) : (
        <FieldText label="Subcoleção" value={draft.subcolecao ?? ""} onChange={(v) => setDraftTracked((d) => ({ ...d, subcolecao: v }))} corvoAlvo="subcolecao_preenchida" />
      )}
      <FieldSelect label={fl("linha")} value={draft.linha_id} onChange={(v) => setDraftTracked((d) => ({ ...d, linha_id: v }))} options={linhas.map((l) => ({ id: l.id, nome: orcLabel(l.nome, orc.nivel3(draft.colecao_id, draft.subcolecao, l.id)) }))} corvoAlvo="linha_definida" />
      <div className="grid gap-1">
        <Label>Lançamento</Label>
        {/* M2: sem a lista da loja (carregando / 1ª carga com erro) o select NÃO oferece o padrão 1..5 — gravaria um número que a loja removeu */}
        {/* Task 21: trocar o Lançamento (como a Coleção e a Subcoleção acima, só no OTB) troca também a Data de Lançamento (planejada) do rascunho, pela data do destino inteiro (`onTrocarDestino`; só a troca, nunca um efeito) */}
        <Select value={draft.semana || ""} onValueChange={(v) => { setDraftTracked((d) => ({ ...d, semana: v })); void onTrocarDestino?.({ semana: v }); }} disabled={!lancPronto}>
          <SelectTrigger data-corvo-alvo="lancamento_semana_preenchido"><SelectValue placeholder={lancPronto ? "Selecione…" : "Carregando…"} /></SelectTrigger>
          <SelectContent>
            {opcoesLancamento(lancamentos, draft.semana).map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
          </SelectContent>
        </Select>
        {lancErro && (
          <p className="text-xs text-destructive">
            Não foi possível carregar os lançamentos.{" "}
            <BotaoNavegacao como="span" className="underline" onAtivar={() => void lancRefetch()}>Tentar de novo</BotaoNavegacao>
          </p>
        )}
      </div>
      <FieldSelect label="Mês de Planejamento" value={draft.mes_id} onChange={(v) => setDraftTracked((d) => ({ ...d, mes_id: v }))} options={meses} corvoAlvo="mes_definido" />
      <FieldSelect label="Ano" value={draft.ano_id} onChange={(v) => setDraftTracked((d) => ({ ...d, ano_id: v }))} options={anos} corvoAlvo="ano_definido" />
      {/* Data de Lançamento vive APENAS na seção Lançamento (junto do botão Lançar) — antes aparecia duas vezes no mesmo Sheet,
          editando o mesmo campo (laudo jul/2026). */}
    </div>
    </fieldset>
  );
}
