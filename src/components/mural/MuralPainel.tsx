// Mural — o PAINEL de uma subcoleção: nome + MÊS (das datas dos lançamentos) em cima, as fotos de referência dos cards, e os blocos de lançamento lado a lado.
// Desenho § 5.2 item 2 e § 5.4. A âncora (`data-mural-ancora`) é a chave estável que adesivos e cursores das Partes 2 e 3 usam para "grudar" no painel.
// ZONA DE SOLTURA (Task 16E): soltar a peça no painel, FORA dos blocos, é pedir a troca para esta subcoleção SEM lançamento. `data-mural-zona` = a chave do "Sem lançamento" do painel
// (`chaveSemLancamento`); quem decide se ela serve é `destinosDeTroca` (painel de subcoleção só em texto não serve). A moldura azul do destino é posta direto no DOM pelo `useVistaQuadro`.
// FOTOS DE REFERÊNCIA (Task 12B): as dos cards do painel + as subidas no Mural, na ordem do arranjo e sem as escondidas (`ordenarReferencias`); só o painel de coleção cadastrada, de subcoleção cadastrada ou "Sem subcoleção" tem escopo (arranjo e fotos
// subidas). O painel "não cadastrada" e a coleção só em texto mostram só as fotos dos cards, na ordem dos cards. Quem lê o contexto das fotos é um filho (`MuralReferenciasDoPainel`), não o painel: uma foto nova ou outra ordem redesenha só a área das fotos.
// APARÊNCIA (Task 12C): o painel NÃO recebe a aparência por prop (isso redesenharia as peças). Leva `data-mural-ap` (a chave que o `<style>` do quadro usa) e as classes `mural-painel-fundo` e `mural-painel-titulo`, que leem as variáveis do `<style>` e, sem
// aparência gravada, caem no fundo e na letra de sempre; o mês leva `mural-tinta-suave` (o texto direto sobre o fundo escolhido). SÓ o painel de subcoleção cadastrada e o "Sem subcoleção" de coleção cadastrada têm onde gravar (marca e pincel); o de
// subcoleção "não cadastrada" e o de coleção só em texto não têm.
import { useContext, useMemo } from "react";
import { MuralBloco } from "@/components/mural/MuralBloco";
import { MuralPincel, type AlvoDaAparencia } from "@/components/mural/MuralPincel";
import { MuralReferencias, referenciasDoPainel } from "@/components/mural/MuralReferencias";
import { MuralReferenciasContext } from "@/components/mural/mural-referencias-contexto";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { chaveAparencia } from "@/lib/mural/aparencia";
import { chaveSemLancamento } from "@/lib/mural/organizar";
import { chaveEscopoReferencias, ordenarReferencias, type FotoReferencia } from "@/lib/mural/referencias";
import type { MuralCard, PainelMural } from "@/lib/mural/tipos";

/** Todos os cards do painel, na ordem em que aparecem (lançamento › novidades/repetições › fila). */
export function cardsDoPainel(painel: PainelMural): MuralCard[] {
  return painel.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas].flatMap((f) => f.cards));
}

/** A chave do escopo das fotos do painel (coleção + subcoleção), ou `null` quando o painel não tem escopo: coleção só em texto (sem id) ou painel de subcoleção que não existe na coleção. */
export function escopoDasFotos(painel: Pick<PainelMural, "tipo" | "subcolecaoId">, colecaoId: string | null): string | null {
  return colecaoId && painel.tipo !== "nao_cadastrada" ? chaveEscopoReferencias(colecaoId, painel.subcolecaoId) : null;
}

const SEM_FOTOS_DO_MURAL: readonly never[] = [];

/** A área das fotos do painel: junta as fotos dos cards com as subidas (se o painel tem escopo), mostra só as visíveis e abre a janela ao clicar. */
function MuralReferenciasDoPainel({ painel, colecaoId }: { painel: PainelMural; colecaoId: string | null }) {
  const { porEscopo, onAbrir } = useContext(MuralReferenciasContext);
  const chaveEscopo = escopoDasFotos(painel, colecaoId);
  const escopo = chaveEscopo ? porEscopo.get(chaveEscopo) : undefined;
  const doCard = useMemo(() => referenciasDoPainel(cardsDoPainel(painel)), [painel]);
  const fotos = useMemo<FotoReferencia[]>(
    () => ordenarReferencias(doCard, escopo?.doMural ?? SEM_FOTOS_DO_MURAL, escopo?.arranjo ?? null).visiveis,
    [doCard, escopo],
  );
  return <MuralReferencias fotos={fotos} nomePainel={painel.nome} onAbrir={() => onAbrir(painel.chave)} />;
}

type PainelProps = { painel: PainelMural; colecaoId: string | null; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void; onAbrirAparencia?: (alvo: AlvoDaAparencia) => void };

export function MuralPainel({ painel, colecaoId, mostrarDatas, onAbrirPeca, onAbrirAparencia }: PainelProps) {
  // VAGAS (Task 10): a vaga precisa do id da coleção (a FK) e de uma subcoleção cadastrada (ou "Sem subcoleção" de verdade): a coleção só em texto e o painel de subcoleção que não existe na coleção NÃO aceitam vaga
  // (a vaga cairia em "Sem subcoleção", o lugar errado).
  const destinoVaga = colecaoId && painel.tipo !== "nao_cadastrada" ? { colecaoId, subcolecaoId: painel.subcolecaoId } : null;
  // a aparência tem o MESMO escopo da vaga: onde dá para gravar (coleção cadastrada e subcoleção cadastrada ou "Sem subcoleção")
  const ap = destinoVaga ? chaveAparencia("painel", destinoVaga.colecaoId, destinoVaga.subcolecaoId) : undefined;
  return (
    <article
      data-mural-ancora={painel.chave}
      data-mural-tipo="painel"
      data-mural-zona={chaveSemLancamento(painel.chave)}
      data-mural-ap={ap}
      className="mural-painel-fundo flex w-max min-w-[24rem] flex-col gap-3 rounded-lg border p-4 text-card-foreground shadow-sm data-[mural-destino=true]:bg-primary/5 data-[mural-destino=true]:ring-2 data-[mural-destino=true]:ring-primary"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <h3 className="mural-painel-titulo">{painel.nome}</h3>
          {destinoVaga && <MuralPincel alvo={{ alvo: "painel", colecaoId: destinoVaga.colecaoId, subcolecaoId: destinoVaga.subcolecaoId, titulo: painel.nome }} onAbrir={onAbrirAparencia} />}
        </div>
        {painel.mes && <span className="mural-tinta-suave text-xs font-bold tracking-wider">{painel.mes}</span>}
      </header>
      {painel.tipo === "nao_cadastrada" && (
        <StatusBadge tone="warning" className="self-start text-[11px]" title="Os cards apontam para uma subcoleção que não existe na coleção">subcoleção não cadastrada</StatusBadge>
      )}
      <MuralReferenciasDoPainel painel={painel} colecaoId={colecaoId} />
      <div className="flex items-start gap-3">
        {painel.blocos.map((b) => <MuralBloco key={b.chave} bloco={b} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} destinoVaga={destinoVaga} />)}
      </div>
    </article>
  );
}
