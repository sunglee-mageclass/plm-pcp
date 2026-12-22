// Mural — uma FILA: as peças de um mesmo tecido (ou Acabado / Importado / Sem tecido) dentro de um grupo do lançamento. Desenho § 5.2 item 5–6.
// As vagas e o "+ vaga" do fim da fila entram na Parte 2.
// Cada peça com pedido de troca (contexto `MuralTrocaContext`, Parte 3) leva o contorno do estado: pendente amarelo escuro; recusado vermelho e aprovado verde até quem pediu confirmar (Task 16C). Quem edita o Planejamento (`podePedir`) pode ARRASTAR a peça (Task 15B): ela leva
// `pega` (`pegaDaPeca`: livre, lançada ou com pedido; a lacrada é livre, Task 16E) e o quadro a trata como peça; quem só vê fica sem a marca e arrastar sobre a peça move o quadro.
// As peças ficam numa grade de 5 colunas (a largura de uma peça, `w-20` = 5rem): da 6ª peça em diante a fila quebra para a linha de baixo. A largura do bloco (`MuralBloco`) cabe as 5 colunas.
import { useContext } from "react";
import { MuralPeca } from "@/components/mural/MuralPeca";
import { MuralTrocaContext } from "@/components/mural/mural-troca-contexto";
import type { FilaMural, MuralCard } from "@/lib/mural/tipos";
import { pegaDaPeca } from "@/lib/mural/troca";

/** Quantas peças cabem por linha na fila de um lançamento. */
export const PECAS_POR_LINHA = 5;

export function MuralFila({ fila, mostrarDatas, onAbrirPeca }: { fila: FilaMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void }) {
  // Peça com pedido de troca pendente = contorno amarelo; com resultado não confirmado = vermelho (recusado) ou verde (aprovado). Vem por CONTEXTO (não por prop pela árvore): o quadro é `memo` e o
  // valor só muda quando a lista de pedidos pendentes ou a de resultados muda.
  const { pendentes, resultados, podePedir } = useContext(MuralTrocaContext);
  return (
    <div data-mural-fila={fila.chave} className="flex flex-col gap-1">
      <p title={fila.nome} className="truncate text-[11px] font-medium text-muted-foreground">{fila.nome}</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${PECAS_POR_LINHA}, 5rem)` }}>
        {fila.cards.map((c) => {
          const pendente = pendentes.has(c.id);
          return <MuralPeca key={c.id} card={c} mostrarDatas={mostrarDatas} pendente={pendente} resultado={resultados.get(c.id)} pega={podePedir ? pegaDaPeca(c, pendente) : undefined} onAbrir={onAbrirPeca} />;
        })}
      </div>
    </div>
  );
}
