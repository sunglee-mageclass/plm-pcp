// Mural — o que o QUADRO precisa para as VAGAS (Task 10), por CONTEXTO (e não por prop pela árvore): o quadro é `memo` e o `MuralFila` desenha as ~300 peças.
// `podeEditar` = quem edita o Planejamento (o leitor VÊ a vaga, mas não a abre, não a exclui e não vê "+ vaga"); as três funções são os cliques: "+ vaga" (`aoNovaVaga`), a vaga (`aoAbrirVaga`) e o "×" (`aoExcluirVaga`).
// Os diálogos moram FORA do quadro (em `MuralVagasHost`, na aba): um diálogo dentro da janela com zoom herdaria o `transform` e o arrasto. O `value` do Provider tem de ser ESTÁVEL
// (funções em `useCallback`): valor novo a cada render redesenharia todas as filas.
import { createContext } from "react";
import type { MuralVaga } from "@/lib/mural/tipos";

/** O lugar de uma vaga nova: a coleção (com id), a subcoleção (nula = "Sem subcoleção"), o lançamento (nulo = "Sem lançamento") e o grupo; o tecido vem da fila (`artigoId`) ou, no "+ vaga" do grupo, é escolhido no diálogo (`null`). */
export type PedidoNovaVaga = { colecaoId: string; subcolecaoId: string | null; semana: string | null; grupo: "novidade" | "repeticao"; artigoId: string | null };

export type MuralVagas = {
  podeEditar: boolean;
  aoNovaVaga: (pedido: PedidoNovaVaga) => void;
  aoAbrirVaga: (vaga: MuralVaga) => void;
  aoExcluirVaga: (vaga: MuralVaga) => void;
};

const nada = () => {};

/** Sem Provider (o quadro solto, o leitor): ninguém edita e os cliques não fazem nada. */
export const MuralVagasContext = createContext<MuralVagas>({ podeEditar: false, aoNovaVaga: nada, aoAbrirVaga: nada, aoExcluirVaga: nada });
