// Mural — o que o QUADRO precisa saber do pedido de troca de lançamento, por CONTEXTO (e não por prop pela árvore): o quadro é `memo` e o `MuralFila` desenha as ~300 peças.
// `pendentes` = os ids dos cards com pedido pendente (a peça ganha a borda vermelha); `podePedir` = quem edita o Planejamento (o leitor não pede, não arrasta e não vê a área do painel).
// O `value` do Provider tem de ser ESTÁVEL (`useMemo` sobre referências estáveis): valor novo a cada render redesenharia todas as filas.
import { createContext } from "react";

export type MuralTroca = { pendentes: ReadonlySet<string>; podePedir: boolean };

export const MuralTrocaContext = createContext<MuralTroca>({ pendentes: new Set(), podePedir: false });
