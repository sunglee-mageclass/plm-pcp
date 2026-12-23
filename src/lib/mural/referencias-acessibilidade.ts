/**
 * Mural — o que o leitor de tela diz quando a pessoa ordena as fotos de referência pelo teclado (Task 12B; revisão final 12B M2). O `dnd-kit` traz as frases dele em inglês e dizem o ID do item ("Picked up draggable item
 * nova:3"): aqui as frases são em português e falam da POSIÇÃO ("foto 2 de 7"), nunca do caminho do arquivo nem da chave interna. Puro: sem React, sem `dnd-kit` (só o formato `{ active, over }` que ele entrega).
 */

/** O que o `dnd-kit` entrega: o item na mão e o item sobre o qual ele está (`null` = fora da grade). Só o `id` importa. */
type ItemDoArrasto = { id: string | number };
type Lance = { active: ItemDoArrasto; over: ItemDoArrasto | null };

/** O texto escondido que o leitor de tela lê ao focar uma foto (`screenReaderInstructions.draggable`). */
export const INSTRUCOES_DAS_FOTOS = "Para pegar uma foto, aperte a barra de espaço. Com a foto na mão, use as setas para mudar a posição. Aperte espaço de novo para soltar, ou Esc para cancelar.";

/** "foto 2 de 7" (a posição vem da ordem de agora; durante o arrasto a ordem ainda é a de antes de soltar); item que não está na ordem = só "foto". */
function foto(ordem: readonly string[], id: string | number): string {
  const i = ordem.indexOf(String(id));
  return i < 0 ? "foto" : `foto ${i + 1} de ${ordem.length}`;
}
/** A posição de destino: "4 de 7". */
function destino(ordem: readonly string[], id: string | number): string {
  const i = ordem.indexOf(String(id));
  return i < 0 ? "nova" : `${i + 1} de ${ordem.length}`;
}

/** As frases do `dnd-kit` (`accessibility.announcements`) para a ordem de AGORA das fotos. */
export function anunciosDasFotos(ordem: readonly string[]) {
  return {
    onDragStart: ({ active }: Pick<Lance, "active">): string => `Pegou a ${foto(ordem, active.id)}.`,
    onDragOver: ({ active, over }: Lance): string => (over ? `A ${foto(ordem, active.id)} passou para a posição ${destino(ordem, over.id)}.` : `A ${foto(ordem, active.id)} saiu da grade.`),
    onDragEnd: ({ active, over }: Lance): string => (over ? `Soltou a foto na posição ${destino(ordem, over.id)}.` : `Soltou fora da grade: a ${foto(ordem, active.id)} ficou onde estava.`),
    onDragCancel: ({ active }: Lance): string => `Movimento cancelado: a ${foto(ordem, active.id)} ficou onde estava.`,
  };
}
