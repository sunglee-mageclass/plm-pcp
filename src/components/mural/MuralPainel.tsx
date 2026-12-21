// Mural — o PAINEL de uma subcoleção: nome + MÊS (das datas dos lançamentos) em cima, as fotos de referência dos cards, e os blocos de lançamento lado a lado.
// Desenho § 5.2 item 2 e § 5.4. A âncora (`data-mural-ancora`) é a chave estável que adesivos e cursores das Partes 2 e 3 usam para "grudar" no painel.
import { useMemo } from "react";
import { MuralBloco } from "@/components/mural/MuralBloco";
import { MuralReferencias, referenciasDoPainel } from "@/components/mural/MuralReferencias";
import { StatusBadge } from "@/components/shared/StatusBadge";
import type { MuralCard, PainelMural } from "@/lib/mural/tipos";

/** Todos os cards do painel, na ordem em que aparecem (lançamento › novidades/repetições › fila). */
export function cardsDoPainel(painel: PainelMural): MuralCard[] {
  return painel.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas].flatMap((f) => f.cards));
}

export function MuralPainel({ painel, mostrarDatas, onAbrirPeca }: { painel: PainelMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void }) {
  const referencias = useMemo(() => referenciasDoPainel(cardsDoPainel(painel)), [painel]);
  return (
    <article
      data-mural-ancora={painel.chave}
      data-mural-tipo="painel"
      className="flex w-max min-w-[24rem] flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-sm"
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
        {painel.blocos.map((b) => <MuralBloco key={b.chave} bloco={b} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />)}
      </div>
    </article>
  );
}
