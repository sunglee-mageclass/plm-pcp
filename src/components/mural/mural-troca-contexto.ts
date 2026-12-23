// Mural — o que o QUADRO precisa saber do pedido de troca de lançamento, por CONTEXTO (e não por prop pela árvore): o quadro é `memo` e o `MuralFila` desenha as ~300 peças.
// `pendentes` = os ids dos cards com pedido pendente (a peça ganha o contorno AMARELO); `resultados` = card → resultado ainda NÃO confirmado por quem pediu (aprovado = contorno verde,
// recusado = vermelho; Task 16C); `podePedir` = quem tem a opção "Mover card para outro lançamento" (`criacao_mural:mover_lancamento`: pede, cancela, arrasta e "Confirma"; Ver ou Editar do Mural, sozinhos, não bastam).
// `avisaSemMover` = o `MuralPage` o liga quando falta a opção: a peça leva a marca `sem_permissao` e o arrasto AVISA (sem mover o quadro, como a peça lançada). Fora do `MuralPage` (outros usos do quadro, testes) fica desligado e a peça não leva marca nenhuma.
// O `value` do Provider tem de ser ESTÁVEL (`useMemo` sobre referências estáveis): valor novo a cada render redesenharia todas as filas.
import { createContext } from "react";
import { SEM_RESULTADOS, type ResultadoTroca } from "@/lib/mural/troca";

export type MuralTroca = { pendentes: ReadonlySet<string>; resultados: ReadonlyMap<string, ResultadoTroca>; podePedir: boolean; avisaSemMover?: boolean };

export const MuralTrocaContext = createContext<MuralTroca>({ pendentes: new Set(), resultados: SEM_RESULTADOS, podePedir: false });
