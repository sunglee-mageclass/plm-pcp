// Mural — o BLOCO de um lançamento ("Lançamento <nome>" + a data) com os 2 grupos: NOVIDADES (versão 1, tom verde) e REPETIÇÕES (versão 2 em diante, tom vermelho).
// Os dois grupos aparecem sempre (um lançamento sem peça dá lugar às vagas, como a parede). Desenho § 5.2 itens 3–5.
// VAGAS (Task 10): cada grupo fecha com um "+ vaga" de OUTRO tecido (o diálogo pede o tecido; o "+ vaga" de cada fila de tecido já traz o dele) — só quem tem a opção Vagas (desligado, com o aviso, se falta a BASE) e só onde a coleção tem id e a subcoleção está cadastrada
// (`destinoVaga`, de `MuralPainel`; `null` = não aceita vaga). O grupo, a semana do bloco e a subcoleção do painel completam o lugar da vaga nova. Os botões levam fundo PRÓPRIO (`bg-card`): ficam direto sobre a cor escolhida para o painel (Task 12C, correção 1).
// Largura = 5 peças por linha (`MuralFila`): 5 × 5rem (a peça, `w-20`) + 4 × 0,375rem (o espaço `gap-1.5`) = 26,5rem. Mexeu na peça, na grade ou no espaço: mexa aqui junto.
import { useContext } from "react";
import { MuralFila } from "@/components/mural/MuralFila";
import { MuralVagasContext } from "@/components/mural/mural-vagas-contexto";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_BG, TONE_FG, type Tone } from "@/lib/chart-colors";
import { diaMes } from "@/lib/mural/formatar";
import type { BlocoMural, GrupoMural, MuralCard } from "@/lib/mural/tipos";

/** Onde as vagas deste painel nascem: a coleção (com id) e a subcoleção (nula = "Sem subcoleção"). */
export type DestinoDeVaga = { colecaoId: string; subcolecaoId: string | null };

type Props = { mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void; destinoVaga: DestinoDeVaga | null };

const GRUPOS: Record<"novidades" | "repeticoes", { titulo: string; tom: Tone }> = {
  novidades: { titulo: "NOVIDADES", tom: "success" },
  repeticoes: { titulo: "REPETIÇÕES", tom: "danger" },
};

function MuralGrupo({ tipo, grupo, semana, blocoChave, mostrarDatas, onAbrirPeca, destinoVaga }: { tipo: keyof typeof GRUPOS; grupo: GrupoMural; semana: string | null; blocoChave: string } & Props) {
  const { titulo, tom } = GRUPOS[tipo];
  const { podeEditar, aviso, aoNovaVaga } = useContext(MuralVagasContext);
  const desligada = !podeEditar;   // com a opção e sem a BASE: à vista, desligado (o clique só avisa)
  const grupoDaVaga = tipo === "novidades" ? "novidade" : "repeticao";
  const lugar = destinoVaga ? { ...destinoVaga, semana, grupo: grupoDaVaga } as const : null;
  return (
    <div data-mural-grupo={tipo} className="flex flex-col gap-2">
      <p style={{ backgroundColor: TONE_BG[tom], color: TONE_FG[tom] }} className="rounded-sm px-2 py-0.5 text-[11px] font-bold tracking-wider">{titulo}</p>
      {grupo.filas.length === 0 ? (
        <p className="mural-tinta-suave px-1 text-[11px]">Sem peças</p>
      ) : (
        grupo.filas.map((f) => <MuralFila key={f.chave} fila={f} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} novaVaga={lugar} />)
      )}
      {(podeEditar || !!aviso) && lugar && (
        <button
          type="button"
          data-mural-nova-vaga={`grupo:${blocoChave}:${tipo}`}
          aria-disabled={desligada ? true : undefined}
          title={desligada ? `Adicionar uma vaga de outro tecido em ${titulo.toLowerCase()} — ${aviso}` : `Adicionar uma vaga de outro tecido em ${titulo.toLowerCase()}`}
          onClick={() => aoNovaVaga({ ...lugar, artigoId: null })}
          className="self-start rounded-md border-2 border-dashed border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground"
        >
          + vaga em outro tecido
        </button>
      )}
    </div>
  );
}

export function MuralBloco({ bloco, mostrarDatas, onAbrirPeca, destinoVaga }: { bloco: BlocoMural } & Props) {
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
      <MuralGrupo tipo="novidades" grupo={bloco.novidades} semana={bloco.semana} blocoChave={bloco.chave} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} destinoVaga={destinoVaga} />
      <MuralGrupo tipo="repeticoes" grupo={bloco.repeticoes} semana={bloco.semana} blocoChave={bloco.chave} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} destinoVaga={destinoVaga} />
    </section>
  );
}
