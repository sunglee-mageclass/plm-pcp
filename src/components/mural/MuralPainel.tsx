// Mural — o PAINEL de uma subcoleção: nome + MÊS (das datas dos lançamentos) em cima, as fotos de referência dos cards, e os blocos de lançamento lado a lado.
// Desenho § 5.2 item 2 e § 5.4. A âncora (`data-mural-ancora`) é a chave estável que adesivos e cursores das Partes 2 e 3 usam para "grudar" no painel.
// ZONA DE SOLTURA (Task 16E): soltar a peça no painel, FORA dos blocos, é pedir a troca para esta subcoleção SEM lançamento. `data-mural-zona` = a chave do "Sem lançamento" do painel
// (`chaveSemLancamento`); quem decide se ela serve é `destinosDeTroca` (painel de subcoleção só em texto não serve). A moldura azul do destino é posta direto no DOM pelo `useVistaQuadro`.
import { useMemo } from "react";
import { MuralBloco } from "@/components/mural/MuralBloco";
import { MuralReferencias, referenciasDoPainel } from "@/components/mural/MuralReferencias";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { chaveSemLancamento } from "@/lib/mural/organizar";
import type { MuralCard, PainelMural } from "@/lib/mural/tipos";

/** Todos os cards do painel, na ordem em que aparecem (lançamento › novidades/repetições › fila). */
export function cardsDoPainel(painel: PainelMural): MuralCard[] {
  return painel.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas].flatMap((f) => f.cards));
}

export function MuralPainel({ painel, colecaoId, mostrarDatas, onAbrirPeca }: { painel: PainelMural; colecaoId: string | null; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void }) {
  const referencias = useMemo(() => referenciasDoPainel(cardsDoPainel(painel)), [painel]);
  // VAGAS (Task 10): a vaga precisa do id da coleção (a FK) e de uma subcoleção cadastrada (ou "Sem subcoleção" de verdade): a coleção só em texto e o painel de subcoleção que não existe na coleção NÃO aceitam vaga
  // (a vaga cairia em "Sem subcoleção", o lugar errado).
  const destinoVaga = colecaoId && painel.tipo !== "nao_cadastrada" ? { colecaoId, subcolecaoId: painel.subcolecaoId } : null;
  return (
    <article
      data-mural-ancora={painel.chave}
      data-mural-tipo="painel"
      data-mural-zona={chaveSemLancamento(painel.chave)}
      className="flex w-max min-w-[24rem] flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-sm data-[mural-destino=true]:bg-primary/5 data-[mural-destino=true]:ring-2 data-[mural-destino=true]:ring-primary"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-display text-xl font-medium">{painel.nome}</h3>
        {painel.mes && <span className="text-xs font-bold tracking-wider text-muted-foreground">{painel.mes}</span>}
      </header>
      {painel.tipo === "nao_cadastrada" && (
        <StatusBadge tone="warning" className="self-start text-[11px]" title="Os cards apontam para uma subcoleção que não existe na coleção">subcoleção não cadastrada</StatusBadge>
      )}
      <MuralReferencias referencias={referencias} />
      <div className="flex items-start gap-3">
        {painel.blocos.map((b) => <MuralBloco key={b.chave} bloco={b} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} destinoVaga={destinoVaga} />)}
      </div>
    </article>
  );
}
