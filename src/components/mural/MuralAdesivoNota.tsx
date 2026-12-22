// Mural — a NOTA de um adesivo no quadro (Task 12; desenho § 5.6; mockup aprovado): um papel colorido com o NOME de quem colou (só o nome: a nota não escreve "Adesivo") e o texto. Só mostra: criar, editar, trocar a cor e excluir são do
// diálogo (`MuralAdesivoDialog`), fora da janela com zoom (um campo de texto dentro dela seria `select-none`, perderia a roda para o zoom e arrastar para selecionar texto viraria arrasto do quadro).
//  · QUALQUER pessoa abre a nota (clique, toque, Enter ou Espaço: `role="button"`, `tabIndex` 0), sem exceção de permissão (revisão da Task 12R, I2): quem PODE mexer (edita o Planejamento E é o autor ou administrador) abre a janela de EDITAR;
//    quem só lê (o leitor, ou o editor que não é o autor) abre a mesma janela SÓ PARA LER (o texto inteiro, rolável, e a cor; o `MuralAdesivosHost` decide qual das duas). Só quem pode mexer leva `data-mural-pega="adesivo"`: a marca que o
//    `useVistaQuadro` lê para arrastar o adesivo pelo MESMO árbitro de ponteiros da peça (D29; nenhum listener próprio aqui) e a alça de tamanho. Quem só lê não leva marca: apertar e arrastar sobre a nota move o quadro, e o clique que termina esse arrasto é
//    engolido pelo hook (a mesma regra do fim de arrasto da peça), então só o toque/clique sem arrasto abre a leitura.
//  · A nota é posicionada pelo pai (`x`/`y` = o canto dela no quadro, em px sem zoom); o papel inclinado fica DENTRO do elemento de medida (`data-mural-adesivo`), que não gira: o canto que se grava e o que se arrasta são os mesmos.
//  · TAMANHO (Task 12R): sem tamanho guardado (`largura`/`altura` nulas) a nota tem a largura padrão (`w-44`) e a altura do conteúdo; com tamanho, o elemento de medida ganha as duas medidas (px do quadro, o zoom escala tudo) e o texto que
//    não cabe ROLA dentro do papel (`overflow-y-auto`; a letra nunca muda; o hook do quadro deixa a roda do mouse rolar o texto, `data-mural-rolavel`). A ALÇA do canto de baixo e da direita (`data-mural-pega="adesivo-alca"`) mora no mesmo
//    elemento que não gira e só existe para quem pode mexer; quem a lê é o `useVistaQuadro` (3ª máquina, `criarGestoEsticar`). O ALVO é uma área invisível que sai para FORA do canto (só uma faixa dela cobre a nota, o resto passa da
//    borda): 44 px NA TELA com toque (`any-pointer-coarse`) e 20 px com o mouse; o lado é dividido pelo zoom (`--mural-zoom`, posto pelo hook no quadro), então a medida na tela não muda com o zoom e a alça não come a nota a 35%.
//    A marca visível (o cantinho) é outro elemento, dentro da nota.
//  · EMPILHAMENTO (I1 da revisão): a nota é um contexto de empilhamento próprio (`isolate`) e a alça NÃO leva `z-*`. A camada dos adesivos não cria contexto (as notas são irmãs, a mais nova por cima), então um `z-10` na alça de uma nota antiga pintaria
//    a área invisível dela ACIMA de uma nota mais nova que a cubra e apertar o canto da nova esticaria a antiga. Com `isolate` a alça só fica acima do conteúdo da PRÓPRIA nota (vem depois do papel no DOM e é `absolute`, então pinta por cima sem z-index).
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
  /** Pode editar, excluir, arrastar e esticar este adesivo (`podeMexerNoAdesivo`). Quem não pode abre a nota só para ler. */
  podeMexer: boolean;
  /** A nota foi aberta (qualquer pessoa): o `Host` decide entre a janela de editar e a de só leitura. */
  onAbrir?: (adesivo: MuralAdesivo) => void;
};

const NOME_SEM_AUTOR = "Sem nome";
/**
 * A área da alça: um quadrado de `--alca` px NA TELA (dividido pelo zoom, que escala o quadro todo) cujo canto de baixo e da direita passa `--alca-fora` px (na tela) da borda da nota; o que fica dentro dela é `--alca` − `--alca-fora`
 * (14 px com o mouse, 15 px com o dedo). Sem teto pelo tamanho da nota: o alvo de toque é de 44 px na tela em qualquer zoom (a 35% o quadrado tem 126 px do quadro, e só 43 cobrem a nota).
 */
const ESTILO_ALCA = {
  width: "calc(var(--alca) / var(--mural-zoom, 1))",
  height: "calc(var(--alca) / var(--mural-zoom, 1))",
  right: "calc(var(--alca-fora) / var(--mural-zoom, 1) * -1)",
  bottom: "calc(var(--alca-fora) / var(--mural-zoom, 1) * -1)",
} as const;

export const MuralAdesivoNota = memo(function MuralAdesivoNota({ adesivo, x, y, podeMexer, onAbrir }: MuralAdesivoNotaProps) {
  const autor = adesivo.autorNome?.trim() || NOME_SEM_AUTOR;
  const cor = MURAL_ADESIVO_COR[adesivo.cor];
  const comTamanho = adesivo.largura !== null && adesivo.altura !== null;
  const abrir = () => onAbrir?.(adesivo);
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    abrir();
  };
  return (
    // o pai da camada não pega o ponteiro (os cliques no fundo vão ao quadro); só a nota pega
    <div className="absolute" style={{ left: x, top: y }}>
      <div
        data-mural-adesivo={adesivo.id}
        data-mural-pega={podeMexer ? "adesivo" : undefined}
        role="button"
        tabIndex={0}
        aria-label={`Nota de ${autor} (${cor.nome.toLowerCase()}): ${adesivo.texto}. ${podeMexer ? "Abrir para editar" : "Abrir para ler"}`}
        title={podeMexer ? `${autor}. Clique para editar, arraste para mudar de lugar.` : `${autor}. Clique para ler o texto inteiro.`}
        onClick={abrir}
        onKeyDown={aoTeclar}
        // o tamanho guardado vai em `style` (px do quadro); o hook do quadro também escreve `width`/`height` direto aqui enquanto a alça está na mão (e devolve o que estava se a gravação não vale)
        style={comTamanho ? { width: adesivo.largura!, height: adesivo.altura! } : undefined}
        className={cn(
          // `isolate`: a nota é uma pilha própria (ver o cabeçalho, I1): a alça não pode passar por cima das notas mais novas
          "pointer-events-auto relative isolate cursor-pointer select-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          !comTamanho && "w-44",
          // o adesivo na mão (arrasto): a sombra segue o ponteiro e a nota de origem fica apagada; a marca é posta direto no DOM pelo hook
          "data-[mural-arrastando=true]:opacity-40",
        )}
      >
        {/* o papel enche o elemento de medida (`h-full`; sem altura guardada o elemento tem a altura do conteúdo e o papel também): quem encolhe e rola é o texto */}
        <div
          style={{ backgroundColor: cor.fundo, color: MURAL_ADESIVO_TEXTO }}
          className="-rotate-1 flex h-full flex-col rounded-sm p-2.5 shadow-md"
        >
          <p className="shrink-0 text-[11px] font-bold leading-tight">{autor}</p>
          <p data-mural-rolavel className="mt-1 min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-snug">{adesivo.texto}</p>
        </div>
        {podeMexer && (
          <>
            <span
              aria-hidden="true"
              style={{ borderColor: MURAL_ADESIVO_TEXTO }}
              className="pointer-events-none absolute bottom-1 right-1 block h-2.5 w-2.5 rounded-br-sm border-b-2 border-r-2 opacity-60"
            />
            <div
              data-mural-pega="adesivo-alca"
              aria-hidden="true"
              // um clique na alça (sem puxar) não abre o diálogo da nota
              onClick={(e) => e.stopPropagation()}
              style={ESTILO_ALCA}
              className="absolute cursor-nwse-resize touch-none [--alca:20px] [--alca-fora:6px] any-pointer-coarse:[--alca:44px] any-pointer-coarse:[--alca-fora:29px]"
            />
          </>
        )}
      </div>
    </div>
  );
});
