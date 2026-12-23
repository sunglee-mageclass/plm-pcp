// Mural — uma FILA: as peças de um mesmo tecido (ou Acabado / Importado / Sem tecido) dentro de um grupo do lançamento. Desenho § 5.2 item 5–6.
// As VAGAS (Task 10) vêm depois das peças, na mesma grade (`MuralVagaCartao`: tracejadas, sem `pega`), e o "+ vaga" fecha a fila de TECIDO (fora da grade das peças: a grade de 5 colunas só tem peças e vagas) quando quem olha tem a opção Vagas (e, sem a BASE, ele fica DESLIGADO com o aviso: `aviso`) e o lugar aceita vaga (`novaVaga`; Acabado, Importado e Sem tecido não têm). O botão leva fundo PRÓPRIO (`bg-card`): ele fica direto sobre a cor que a pessoa escolheu para o painel e sem isso o texto sumia em fundo escuro (Task 12C, correção 1).
// Cada peça com pedido de troca (contexto `MuralTrocaContext`, Parte 3) leva o contorno do estado: pendente amarelo escuro; recusado vermelho e aprovado verde até quem pediu confirmar (Task 16C). Quem tem a opção Mover (`podePedir`) pode ARRASTAR a peça (Task 15B): ela leva
// `pega` (`pegaDaPeca`: livre, lançada ou com pedido; a lacrada é livre, Task 16E) e o quadro a trata como peça. Quem NÃO tem a opção, no `MuralPage` (`avisaSemMover`), leva a marca `sem_permissao`: arrastar sobre a peça não move o quadro e avisa; sem `avisaSemMover` a peça fica sem a marca e arrastar sobre ela move o quadro.
// As peças ficam numa grade de 5 colunas (a largura de uma peça, `w-20` = 5rem): da 6ª peça em diante a fila quebra para a linha de baixo. A largura do bloco (`MuralBloco`) cabe as 5 colunas.
import { useContext } from "react";
import { MuralPeca } from "@/components/mural/MuralPeca";
import { MuralVagaCartao } from "@/components/mural/MuralVagaCartao";
import { MuralVagasContext, type PedidoNovaVaga } from "@/components/mural/mural-vagas-contexto";
import { MuralTrocaContext } from "@/components/mural/mural-troca-contexto";
import type { FilaMural, MuralCard } from "@/lib/mural/tipos";
import { pegaDaPeca } from "@/lib/mural/troca";

/** Quantas peças cabem por linha na fila de um lançamento. */
export const PECAS_POR_LINHA = 5;

/** O lugar onde uma vaga nasce (sem o tecido): `null` = este lugar não aceita vaga (coleção só em texto, subcoleção não cadastrada). */
export type LugarDeVagaNova = Omit<PedidoNovaVaga, "artigoId"> | null;

export function MuralFila({ fila, mostrarDatas, onAbrirPeca, novaVaga = null }: { fila: FilaMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void; novaVaga?: LugarDeVagaNova }) {
  // Peça com pedido de troca pendente = contorno amarelo; com resultado não confirmado = vermelho (recusado) ou verde (aprovado). Vem por CONTEXTO (não por prop pela árvore): o quadro é `memo` e o
  // valor só muda quando a lista de pedidos pendentes ou a de resultados muda.
  const { pendentes, resultados, podePedir, avisaSemMover } = useContext(MuralTrocaContext);
  const { podeEditar, aviso, aoNovaVaga } = useContext(MuralVagasContext);
  const artigoId = fila.artigoId;
  const podeNovaVaga = (podeEditar || !!aviso) && novaVaga !== null && fila.tipo === "tecido" && !!artigoId;
  const desligada = !podeEditar;   // com a opção e sem a BASE: à vista, desligado (o clique só avisa)
  return (
    <div data-mural-fila={fila.chave} className="flex flex-col gap-1">
      <p title={fila.nome} className="mural-tinta-suave truncate text-[11px] font-medium">{fila.nome}</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${PECAS_POR_LINHA}, 5rem)` }}>
        {fila.cards.map((c) => {
          const pendente = pendentes.has(c.id);
          return <MuralPeca key={c.id} card={c} mostrarDatas={mostrarDatas} pendente={pendente} resultado={resultados.get(c.id)} pega={podePedir ? pegaDaPeca(c, pendente) : avisaSemMover ? pegaDaPeca(c, pendente, false) : undefined} onAbrir={onAbrirPeca} />;
        })}
        {fila.vagas.map((v) => <MuralVagaCartao key={v.id} vaga={v} />)}
      </div>
      {podeNovaVaga && (
        <button
          type="button"
          data-mural-nova-vaga={`fila:${fila.chave}`}
          aria-disabled={desligada ? true : undefined}
          title={desligada ? `Adicionar uma vaga de ${fila.nome} — ${aviso}` : `Adicionar uma vaga de ${fila.nome}`}
          onClick={() => aoNovaVaga({ ...novaVaga, artigoId })}
          className="h-7 self-start rounded-md border-2 border-dashed border-border bg-card px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground"
        >
          + vaga
        </button>
      )}
    </div>
  );
}
