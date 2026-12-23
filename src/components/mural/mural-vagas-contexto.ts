// Mural — o que o QUADRO precisa para as VAGAS (Task 10), por CONTEXTO (e não por prop pela árvore): o quadro é `memo` e o `MuralFila` desenha as ~300 peças.
// Quem decide (23/dez; `permissoesDoMural`): `podeEditar` = a opção Vagas + a BASE (criar, excluir e virar card); `podeAbrirRepeticao` = Vagas OU Duplicar (a vaga de Repetição abre também para quem só duplica); `aviso` = o texto da BASE que falta,
// só quando a pessoa TEM a opção Vagas e falta a BASE (`null` em todo o resto). Sem a opção o controle SOME (a pessoa VÊ a vaga, mas não a abre, não a exclui e não vê "+ vaga"); com a opção e `aviso` o controle fica à vista, DESLIGADO (`aria-disabled`),
// e o clique só mostra o aviso (a decisão é do anfitrião, `MuralVagasHost`). As três funções são os cliques: "+ vaga" (`aoNovaVaga`), a vaga (`aoAbrirVaga`) e o "×" (`aoExcluirVaga`).
// Os diálogos moram FORA do quadro (em `MuralVagasHost`, na aba): um diálogo dentro da janela com zoom herdaria o `transform` e o arrasto. O `value` do Provider tem de ser ESTÁVEL
// (funções em `useCallback`): valor novo a cada render redesenharia todas as filas.
import { createContext } from "react";
import type { MuralVaga } from "@/lib/mural/tipos";

/** O lugar de uma vaga nova: a coleção (com id), a subcoleção (nula = "Sem subcoleção"), o lançamento (nulo = "Sem lançamento") e o grupo; o tecido vem da fila (`artigoId`) ou, no "+ vaga" do grupo, é escolhido no diálogo (`null`). */
export type PedidoNovaVaga = { colecaoId: string; subcolecaoId: string | null; semana: string | null; grupo: "novidade" | "repeticao"; artigoId: string | null };

export type MuralVagas = {
  podeEditar: boolean;
  podeAbrirRepeticao: boolean;
  aviso: string | null;
  aoNovaVaga: (pedido: PedidoNovaVaga) => void;
  aoAbrirVaga: (vaga: MuralVaga) => void;
  aoExcluirVaga: (vaga: MuralVaga) => void;
};

const nada = () => {};

/** Sem Provider (o quadro solto, o leitor): ninguém edita, nada avisa e os cliques não fazem nada. */
export const MuralVagasContext = createContext<MuralVagas>({ podeEditar: false, podeAbrirRepeticao: false, aviso: null, aoNovaVaga: nada, aoAbrirVaga: nada, aoExcluirVaga: nada });
