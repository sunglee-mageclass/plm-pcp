// Mural — as ETAPAS da loja (nomes das colunas do kanban de Desenvolvimento e das Etapas PL) que o QUADRO entrega às peças por CONTEXTO (e não por prop pela árvore): o quadro é `memo` e o `MuralFila` desenha as ~300 peças.
// `null` (o padrão) = sem etapas: a peça solta, a que está fora do quadro e o quadro enquanto a config não chegou NÃO desenham as 2 linhas. O `value` do Provider tem de ser ESTÁVEL (`useMuralEtapas` o devolve em `useMemo`):
// valor novo a cada render redesenharia só as linhas de etapa (quem lê o contexto é o filho `LinhasDeEtapa`, não a peça).
import { createContext } from "react";
import type { EtapasDoQuadro } from "@/lib/mural/etapas";

export const MuralEtapasContext = createContext<EtapasDoQuadro | null>(null);
