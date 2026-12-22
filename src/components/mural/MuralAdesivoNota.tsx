// Mural — a NOTA de um adesivo no quadro (Task 12; desenho § 5.6; mockup aprovado): um papel colorido com "Adesivo · <quem colou>" e o texto. Só mostra: criar, editar, trocar a cor e excluir são do diálogo (`MuralAdesivoDialog`),
// fora da janela com zoom (um campo de texto dentro dela seria `select-none`, perderia a roda para o zoom e arrastar para selecionar texto viraria arrasto do quadro).
//  · Quem PODE mexer (edita o Planejamento E é o autor ou administrador) leva `data-mural-pega="adesivo"`: a marca que o `useVistaQuadro` lê para arrastar o adesivo pelo MESMO árbitro de ponteiros da peça (D29; nenhum
//    listener próprio aqui), e a nota vira um botão (`role="button"`, Enter/Espaço) que abre o diálogo. Quem só vê (o leitor, ou o editor que não é o autor) lê a nota e o nome de quem colou, sem botão nem marca.
//  · A nota é posicionada pelo pai (`x`/`y` = o canto dela no quadro, em px sem zoom); o papel inclinado fica DENTRO do elemento de medida (`data-mural-adesivo`), que não gira: o canto que se grava e o que se arrasta são os mesmos.
//  · Cor: só `MURAL_ADESIVO_COR`/`MURAL_ADESIVO_TEXTO` (tokens de `styles.css`; o texto é sempre escuro, o papel é claro nos dois temas).
import { memo, type KeyboardEvent } from "react";
import { MURAL_ADESIVO_COR, MURAL_ADESIVO_TEXTO } from "@/lib/chart-colors";
import type { MuralAdesivo } from "@/lib/mural/tipos";
import { cn } from "@/lib/utils";

export type MuralAdesivoNotaProps = {
  adesivo: MuralAdesivo;
  /** O canto de cima e à esquerda da nota no quadro (px, sem zoom). */
  x: number;
  y: number;
  /** Pode editar, excluir e arrastar este adesivo (`podeMexerNoAdesivo`). */
  podeMexer: boolean;
  onAbrir?: (adesivo: MuralAdesivo) => void;
};

const NOME_SEM_AUTOR = "Sem nome";

export const MuralAdesivoNota = memo(function MuralAdesivoNota({ adesivo, x, y, podeMexer, onAbrir }: MuralAdesivoNotaProps) {
  const autor = adesivo.autorNome?.trim() || NOME_SEM_AUTOR;
  const cor = MURAL_ADESIVO_COR[adesivo.cor];
  const abrir = () => { if (podeMexer) onAbrir?.(adesivo); };
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!podeMexer || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    abrir();
  };
  return (
    // o pai da camada não pega o ponteiro (os cliques no fundo vão ao quadro); só a nota pega
    <div className="absolute" style={{ left: x, top: y }}>
      <div
        data-mural-adesivo={adesivo.id}
        data-mural-pega={podeMexer ? "adesivo" : undefined}
        role={podeMexer ? "button" : "note"}
        tabIndex={podeMexer ? 0 : undefined}
        aria-label={`Adesivo ${cor.nome.toLowerCase()} de ${autor}: ${adesivo.texto}${podeMexer ? ". Abrir para editar" : ""}`}
        title={podeMexer ? `Adesivo de ${autor}. Clique para editar, arraste para mudar de lugar.` : `Adesivo de ${autor}`}
        onClick={abrir}
        onKeyDown={aoTeclar}
        className={cn(
          "pointer-events-auto w-44 select-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          podeMexer ? "cursor-pointer" : "cursor-grab",
          // o adesivo na mão (arrasto): a sombra segue o ponteiro e a nota de origem fica apagada; a marca é posta direto no DOM pelo hook
          "data-[mural-arrastando=true]:opacity-40",
        )}
      >
        <div
          style={{ backgroundColor: cor.fundo, color: MURAL_ADESIVO_TEXTO }}
          className="-rotate-1 rounded-sm p-2.5 shadow-md"
        >
          <p className="text-[11px] font-bold leading-tight">{`Adesivo · ${autor}`}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-snug">{adesivo.texto}</p>
        </div>
      </div>
    </div>
  );
});
