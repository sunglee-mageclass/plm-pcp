// Mural — o que o QUADRO precisa para os ADESIVOS (Task 12), por CONTEXTO (e não por prop pela árvore): o `MuralPage` já passa muita coisa ao quadro e o `MuralAdesivosHost` é dono dos diálogos e das gravações.
// `podeEditar` = a opção Adesivos do Mural + a BASE (editar o Planejamento ou o Desenvolvimento; `permissoesDoMural().adesivos`, 23/dez): só quem a tem cola (ferramenta "Adesivo"), e dentre os adesivos só os que ela mesma colou (ou todos, se for administrador) abrem a edição e se arrastam;
// quem não a tem VÊ todos, com o nome de quem colou, e abre cada nota só para LER (o texto inteiro e a cor), sem editar, excluir nem arrastar. `usuarioId`/`ehAdmin` decidem isso na tela; o servidor confere de novo (`mural_sem_permissao_autor`). As funções são os 4 gestos: colar (ferramenta), abrir o adesivo, soltar o adesivo em outro lugar e esticá-lo pela alça (Task 12R).
// `aviso` = o que falta (`permissoesDoMural().aviso.adesivos`): só vem quando a pessoa TEM a opção e falta a BASE; aí a ferramenta "Adesivo" fica à vista, desligada, e o clique mostra o aviso. Sem a opção `aviso` é `null` e a ferramenta some.
// RECOLHER (Task 12R2): cada pessoa recolhe o adesivo na PRÓPRIA vista (uma etiqueta com o nome de quem criou); `recolhidos` são os ids que ESTA pessoa recolheu e `aoRecolher` recolhe/abre de novo. É preferência dela (`user_ui_prefs`), nunca do
// adesivo: nada muda no banco do adesivo, os outros o veem aberto, e o tamanho gravado segue valendo (é o que o quadro usa para os adesivos não se sobreporem).
// Os diálogos moram FORA da janela com zoom (em `MuralAdesivosHost`): um diálogo dentro dela herdaria o `transform` e o arrasto.
import { createContext } from "react";
import type { LugarDoAdesivo } from "@/lib/mural/ancora";
import type { TamanhoAdesivo } from "@/lib/mural/estica";
import type { MuralAdesivo } from "@/lib/mural/tipos";

export type MuralAdesivos = {
  /** Os adesivos das coleções do quadro, do mais antigo ao mais novo (o mais novo fica por cima). */
  lista: readonly MuralAdesivo[];
  podeEditar: boolean;
  /** O que falta para a pessoa que TEM a opção Adesivos mas não a BASE (`AVISO_FALTA_BASE`); `null` = nada a avisar (pode, ou nem tem a opção). */
  aviso: string | null;
  usuarioId: string | null;
  ehAdmin: boolean;
  /** Clicou no quadro com a ferramenta "Adesivo": abre o diálogo do adesivo novo neste lugar (o lugar livre mais perto do clique, já conferido com o tamanho padrão da nota: Task 12R3). Ao gravar vale esse lugar: o texto não muda o retângulo. */
  aoNovo: (lugar: LugarDoAdesivo) => void;
  /** Clicou num adesivo (qualquer pessoa, Task 12R I2): abre o diálogo dele: "Editar adesivo" para quem pode mexer nele, a mesma janela só para ler para os outros (quem decide é o `MuralAdesivosHost`). */
  aoAbrir: (adesivo: MuralAdesivo) => void;
  /** Soltou o adesivo em outro lugar do quadro (outro painel, outra faixa ou outra posição): grava. */
  aoMover: (adesivo: MuralAdesivo, lugar: LugarDoAdesivo) => void;
  /** Soltou a alça do adesivo com outro tamanho (Task 12R): grava. Devolve `true` quando o servidor aceitou e `false` quando não (recusa, conflito de versão, outra gravação do mesmo adesivo em andamento): quem chama devolve a nota ao tamanho que ela tinha. */
  aoRedimensionar: (adesivo: MuralAdesivo, tamanho: TamanhoAdesivo) => Promise<boolean>;
  /** Os ids dos adesivos que ESTA pessoa recolheu (só a vista dela; Task 12R2). Quem não está aqui está aberto, como o adesivo novo. */
  recolhidos: ReadonlySet<string>;
  /** Recolheu (`true`) ou abriu de novo (`false`) o adesivo, SÓ na vista desta pessoa (qualquer pessoa pode, inclusive quem só lê e quem não pode mexer no adesivo). Não grava nada do adesivo. */
  aoRecolher: (adesivoId: string, recolher: boolean) => void;
};

const nada = () => {};
const SEM_ADESIVOS: readonly MuralAdesivo[] = [];
const SEM_RECOLHIDOS: ReadonlySet<string> = new Set();

/** Sem Provider (o quadro solto): nenhum adesivo, ninguém edita e os cliques não fazem nada. */
export const MuralAdesivosContext = createContext<MuralAdesivos>({
  lista: SEM_ADESIVOS, podeEditar: false, aviso: null, usuarioId: null, ehAdmin: false, aoNovo: nada, aoAbrir: nada, aoMover: nada, aoRedimensionar: async () => false, recolhidos: SEM_RECOLHIDOS, aoRecolher: nada,
});

/** Este adesivo pode ser editado, excluído e arrastado por quem olha? Quem tem a opção Adesivos (+ a BASE) E (colou o adesivo OU é administrador). */
export function podeMexerNoAdesivo(c: Pick<MuralAdesivos, "podeEditar" | "usuarioId" | "ehAdmin">, a: Pick<MuralAdesivo, "autorId">): boolean {
  return c.podeEditar && (c.ehAdmin || (c.usuarioId !== null && a.autorId === c.usuarioId));
}
