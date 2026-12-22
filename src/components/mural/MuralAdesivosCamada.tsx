// Mural — a CAMADA dos adesivos (Task 12): irmã das faixas, DENTRO do quadro que recebe o zoom (cada nota anda e cresce com ele). Cada adesivo é posto em "canto da âncora + deslocamento" (`ancoraParaPonto`): a âncora é o
// painel da subcoleção ou a faixa da coleção, medidos na tela (`retangulos`, do `useRetangulosDoQuadro`); adesivo cuja âncora não está na tela (outra seleção de coleções, painel que sumiu) não é desenhado.
// O fundo da camada não pega o ponteiro (clicar, arrastar e a ferramenta "Adesivo" vão ao quadro); só as notas pegam. `memo` e props estáveis: o zoom e o arrasto da vista (dezenas de eventos por segundo) NÃO redesenham as notas.
import { memo } from "react";
import { MuralAdesivoNota } from "@/components/mural/MuralAdesivoNota";
import { podeMexerNoAdesivo } from "@/components/mural/mural-adesivos-contexto";
import { ancoraParaPonto, chaveDaAncoraDoAdesivo, type Retangulo } from "@/lib/mural/ancora";
import type { MuralAdesivo } from "@/lib/mural/tipos";

export type MuralAdesivosCamadaProps = {
  adesivos: readonly MuralAdesivo[];
  /** Os painéis de subcoleção e as faixas, medidos no quadro (coordenadas sem zoom). */
  retangulos: readonly Retangulo[];
  podeEditar: boolean;
  usuarioId: string | null;
  ehAdmin: boolean;
  onAbrir?: (adesivo: MuralAdesivo) => void;
  /** Os adesivos que ESTA pessoa recolheu (Task 12R2): cada um é desenhado como etiqueta, no mesmo lugar. Só os que mudam de aberto para recolhido redesenham (a nota é `memo` e recebe só um booleano). */
  recolhidos?: ReadonlySet<string>;
  onRecolher?: (adesivoId: string, recolher: boolean) => void;
};

export const MuralAdesivosCamada = memo(function MuralAdesivosCamada({ adesivos, retangulos, podeEditar, usuarioId, ehAdmin, onAbrir, recolhidos, onRecolher }: MuralAdesivosCamadaProps) {
  if (adesivos.length === 0) return null;
  return (
    <div data-mural-adesivos aria-label="Adesivos do quadro" role="group" className="pointer-events-none absolute left-0 top-0">
      {adesivos.map((a) => {
        const p = ancoraParaPonto({ chave: chaveDaAncoraDoAdesivo(a), dx: a.x, dy: a.y }, retangulos);
        if (!p) return null;
        return <MuralAdesivoNota key={a.id} adesivo={a} x={p.x} y={p.y} podeMexer={podeMexerNoAdesivo({ podeEditar, usuarioId, ehAdmin }, a)} onAbrir={onAbrir} recolhido={recolhidos?.has(a.id) ?? false} onRecolher={onRecolher} />;
      })}
    </div>
  );
});
