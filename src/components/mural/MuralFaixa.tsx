// Mural — a FAIXA de uma coleção (nome grande + os painéis das subcoleções). Desenho § 5.2 item 1.
// Âncora da faixa = `chavePainel(coleção, null)` ("faixa:<chave da coleção>"). ⚠️ O painel "Sem subcoleção" tem a MESMA chave (organizar.ts): quem procura uma
// âncora por `[data-mural-ancora="…"]` distingue os dois por `data-mural-tipo` ("faixa" | "painel").
import { MuralPainel } from "@/components/mural/MuralPainel";
import { chavePainel } from "@/lib/mural/organizar";
import type { FaixaMural, MuralCard } from "@/lib/mural/tipos";

export function MuralFaixa({ faixa, mostrarDatas, onAbrirPeca }: { faixa: FaixaMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void }) {
  return (
    <section
      data-mural-ancora={chavePainel(faixa.chave, null)}
      data-mural-tipo="faixa"
      className="flex shrink-0 flex-col gap-3 rounded-xl bg-muted/60 p-4"
    >
      <h2 className="font-display text-3xl font-semibold tracking-wide text-foreground">{faixa.nome}</h2>
      {faixa.paineis.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card/60 px-4 py-6 text-sm text-muted-foreground">
          Esta coleção ainda não tem subcoleção nem peça.
        </p>
      ) : (
        <div className="flex items-start gap-4">
          {faixa.paineis.map((p) => <MuralPainel key={p.chave} painel={p} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />)}
        </div>
      )}
    </section>
  );
}
