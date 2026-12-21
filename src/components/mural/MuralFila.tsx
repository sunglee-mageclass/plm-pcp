// Mural — uma FILA: as peças de um mesmo tecido (ou Acabado / Importado / Sem tecido) dentro de um grupo do lançamento. Desenho § 5.2 item 5–6.
// As vagas e o "+ vaga" do fim da fila entram na Parte 2.
import { MuralPeca } from "@/components/mural/MuralPeca";
import type { FilaMural, MuralCard } from "@/lib/mural/tipos";

export function MuralFila({ fila, mostrarDatas, onAbrirPeca }: { fila: FilaMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void }) {
  return (
    <div data-mural-fila={fila.chave} className="flex flex-col gap-1">
      <p title={fila.nome} className="truncate text-[11px] font-medium text-muted-foreground">{fila.nome}</p>
      <div className="flex flex-wrap gap-1.5">
        {fila.cards.map((c) => <MuralPeca key={c.id} card={c} mostrarDatas={mostrarDatas} onAbrir={onAbrirPeca} />)}
      </div>
    </div>
  );
}
