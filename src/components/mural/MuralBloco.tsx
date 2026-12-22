// Mural — o BLOCO de um lançamento ("Lançamento <nome>" + a data) com os 2 grupos: NOVIDADES (versão 1, tom verde) e REPETIÇÕES (versão 2 em diante, tom vermelho).
// Os dois grupos aparecem sempre (um lançamento sem peça dá lugar às vagas, como a parede). Desenho § 5.2 itens 3–5.
// Largura = 5 peças por linha (`MuralFila`): 5 × 5rem (a peça, `w-20`) + 4 × 0,375rem (o espaço `gap-1.5`) = 26,5rem. Mexeu na peça, na grade ou no espaço: mexa aqui junto.
import { MuralFila } from "@/components/mural/MuralFila";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_BG, TONE_FG, type Tone } from "@/lib/chart-colors";
import { diaMes } from "@/lib/mural/formatar";
import type { BlocoMural, GrupoMural, MuralCard } from "@/lib/mural/tipos";

type Props = { mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void };

const GRUPOS: Record<"novidades" | "repeticoes", { titulo: string; tom: Tone }> = {
  novidades: { titulo: "NOVIDADES", tom: "success" },
  repeticoes: { titulo: "REPETIÇÕES", tom: "danger" },
};

function MuralGrupo({ tipo, grupo, mostrarDatas, onAbrirPeca }: { tipo: keyof typeof GRUPOS; grupo: GrupoMural } & Props) {
  const { titulo, tom } = GRUPOS[tipo];
  return (
    <div data-mural-grupo={tipo} className="flex flex-col gap-2">
      <p style={{ backgroundColor: TONE_BG[tom], color: TONE_FG[tom] }} className="rounded-sm px-2 py-0.5 text-[11px] font-bold tracking-wider">{titulo}</p>
      {grupo.filas.length === 0 ? (
        <p className="px-1 text-[11px] text-muted-foreground">Sem peças</p>
      ) : (
        grupo.filas.map((f) => <MuralFila key={f.chave} fila={f} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />)
      )}
    </div>
  );
}

export function MuralBloco({ bloco, mostrarDatas, onAbrirPeca }: { bloco: BlocoMural } & Props) {
  const data = diaMes(bloco.data);
  return (
    <section
      data-mural-bloco={bloco.chave}
      // lançamento de destino sob a peça arrastada: a marca (`data-mural-destino`) é posta direto no DOM pelo `useVistaQuadro` (as peças não são redesenhadas)
      className="flex w-[26.5rem] shrink-0 flex-col gap-2 rounded-md data-[mural-destino=true]:bg-primary/5 data-[mural-destino=true]:ring-2 data-[mural-destino=true]:ring-primary"
    >
      <header style={{ backgroundColor: TONE_BG.info, color: TONE_FG.info }} className="flex items-baseline justify-between gap-2 rounded px-2 py-1.5">
        <h4 className="text-sm font-semibold">{bloco.titulo}</h4>
        {data && <span className="text-xs font-medium">{data}</span>}
      </header>
      {bloco.tipo === "fora_da_lista" && (
        <StatusBadge tone="warning" className="self-start text-[11px]" title="Este lançamento não está na lista de lançamentos da subcoleção">lançamento fora da lista</StatusBadge>
      )}
      <MuralGrupo tipo="novidades" grupo={bloco.novidades} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />
      <MuralGrupo tipo="repeticoes" grupo={bloco.repeticoes} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />
    </section>
  );
}
