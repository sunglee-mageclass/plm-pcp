// Mural — o que o QUADRO precisa para os ADESIVOS (Task 12), por CONTEXTO (e não por prop pela árvore): o `MuralPage` já passa muita coisa ao quadro e o `MuralAdesivosHost` é dono dos diálogos e das gravações.
// `podeEditar` = quem edita o Planejamento: só ele cola (ferramenta "Adesivo"), e dentre os adesivos só os que ele mesmo colou (ou todos, se for administrador) abrem a edição e se arrastam; o leitor VÊ todos, com o nome de
// quem colou, e abre cada nota só para LER (o texto inteiro e a cor), sem editar, excluir nem arrastar. `usuarioId`/`ehAdmin` decidem isso na tela; o servidor confere de novo (`mural_sem_permissao_autor`). As funções são os 4 gestos: colar (ferramenta), abrir o adesivo, soltar o adesivo em outro lugar e esticá-lo pela alça (Task 12R).
// Os diálogos moram FORA da janela com zoom (em `MuralAdesivosHost`): um diálogo dentro dela herdaria o `transform` e o arrasto.
import { createContext } from "react";
import type { LugarDoAdesivo } from "@/lib/mural/ancora";
import type { TamanhoAdesivo } from "@/lib/mural/estica";
import type { MuralAdesivo } from "@/lib/mural/tipos";

export type MuralAdesivos = {
  /** Os adesivos das coleções do quadro, do mais antigo ao mais novo (o mais novo fica por cima). */
  lista: readonly MuralAdesivo[];
  podeEditar: boolean;
  usuarioId: string | null;
  ehAdmin: boolean;
  /** Clicou no quadro com a ferramenta "Adesivo": abre o diálogo do adesivo novo neste lugar. */
  aoNovo: (lugar: LugarDoAdesivo) => void;
  /** Clicou num adesivo (qualquer pessoa, Task 12R I2): abre o diálogo dele: "Editar adesivo" para quem pode mexer nele, a mesma janela só para ler para os outros (quem decide é o `MuralAdesivosHost`). */
  aoAbrir: (adesivo: MuralAdesivo) => void;
  /** Soltou o adesivo em outro lugar do quadro (outro painel, outra faixa ou outra posição): grava. */
  aoMover: (adesivo: MuralAdesivo, lugar: LugarDoAdesivo) => void;
  /** Soltou a alça do adesivo com outro tamanho (Task 12R): grava. Devolve `true` quando o servidor aceitou e `false` quando não (recusa, conflito de versão, outra gravação do mesmo adesivo em andamento): quem chama devolve a nota ao tamanho que ela tinha. */
  aoRedimensionar: (adesivo: MuralAdesivo, tamanho: TamanhoAdesivo) => Promise<boolean>;
};

const nada = () => {};
const SEM_ADESIVOS: readonly MuralAdesivo[] = [];

/** Sem Provider (o quadro solto): nenhum adesivo, ninguém edita e os cliques não fazem nada. */
export const MuralAdesivosContext = createContext<MuralAdesivos>({ lista: SEM_ADESIVOS, podeEditar: false, usuarioId: null, ehAdmin: false, aoNovo: nada, aoAbrir: nada, aoMover: nada, aoRedimensionar: async () => false });

/** Este adesivo pode ser editado, excluído e arrastado por quem olha? Quem edita o Planejamento E (colou o adesivo OU é administrador). */
export function podeMexerNoAdesivo(c: Pick<MuralAdesivos, "podeEditar" | "usuarioId" | "ehAdmin">, a: Pick<MuralAdesivo, "autorId">): boolean {
  return c.podeEditar && (c.ehAdmin || (c.usuarioId !== null && a.autorId === c.usuarioId));
}
