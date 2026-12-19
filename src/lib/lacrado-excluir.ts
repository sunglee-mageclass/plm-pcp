// Lacrado × Excluir (dez/2026, junta item 5): o banco RECUSA excluir um produto fechado (`lacrado_card_excluir`, 42501). As telas não deixam chegar lá:
// o Excluir de um card (Sheet e lista) fica desabilitado com o motivo, e o Excluir EM LOTE separa os fechados ANTES do DELETE — como já fazia com os travados pela Integração.
// Regras (puras, sem tela): a Integração vem PRIMEIRO (um card fechado e travado pela Integração conta só como Integração) e cada card conta uma vez.
import type { QueryClient } from "@tanstack/react-query";

/** Motivo mostrado no botão Excluir desabilitado de um produto fechado (Sheet e card da lista). */
export const TEXTO_EXCLUIR_LACRADO = "Produto fechado: reabra o lacrado para excluir";

/** Motivo dos botões do menu "Mais ações" do card de produto comprado (Criar card, Aplicar ao modelo, Limpar card, Excluir) para quem só LÊ a página: o menu abre fora do fieldset de leitura. */
export const TEXTO_SO_LEITURA = "Você só tem permissão para ver";

/**
 * Por que UM card não pode ser excluído (`null` = pode). Quem só lê vem primeiro (nada do menu vale para ele); depois a Integração: o texto dela continua quando o produto também está fechado.
 */
export function motivoExcluirTravado(o: { integracao: string | null | undefined; fechado: boolean; leitura?: boolean }): string | null {
  if (o.leitura) return TEXTO_SO_LEITURA;
  if (o.integracao) return o.integracao;
  return o.fechado ? TEXTO_EXCLUIR_LACRADO : null;
}

export type DivisaoExclusao = {
  /** Os que o DELETE leva. */
  excluir: string[];
  /** Travados pela Integração (integrável/integrado): ficam. */
  travadosIntegracao: string[];
  /** Fechados (lacrado) e livres da Integração: ficam. */
  fechados: string[];
};

/** Separa a seleção em quem exclui, quem a Integração trava e quem está fechado. Ordem da seleção mantida; id repetido conta uma vez; Integração primeiro. */
export function dividirParaExcluir(
  ids: Iterable<string>,
  o: { integracao: (id: string) => boolean; fechado: (id: string) => boolean },
): DivisaoExclusao {
  const d: DivisaoExclusao = { excluir: [], travadosIntegracao: [], fechados: [] };
  const vistos = new Set<string>();
  for (const id of ids) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    if (o.integracao(id)) d.travadosIntegracao.push(id);
    else if (o.fechado(id)) d.fechados.push(id);
    else d.excluir.push(id);
  }
  return d;
}

/** Aviso do fim do lote: quantos NÃO foram excluídos e por quê (cada motivo uma vez). `null` = todos saíram. O texto da Integração é o de sempre. */
export function textoNaoExcluidos(d: Pick<DivisaoExclusao, "travadosIntegracao" | "fechados">): string | null {
  const partes: string[] = [];
  if (d.travadosIntegracao.length > 0) partes.push(`${d.travadosIntegracao.length} produto(s) integrável/integrado não foram excluídos (travados pela Integração).`);
  if (d.fechados.length > 0) partes.push(`${d.fechados.length} produto(s) fechado(s) (lacrado) não foram excluídos: reabra o lacrado para excluir.`);
  return partes.length > 0 ? partes.join(" ") : null;
}

/** O diálogo de confirmação do lote: conta só o que SAI e diz o que fica. Sem nada para excluir, não oferece "Excluir" (`podeExcluir: false`). */
export function textoConfirmarExclusaoEmLote(d: DivisaoExclusao): { titulo: string; descricao: string; podeExcluir: boolean; cancelar: string } {
  const ficam: string[] = [];
  if (d.fechados.length > 0) ficam.push(`${d.fechados.length} fechado(s) (reabra o lacrado antes de excluir)`);
  if (d.travadosIntegracao.length > 0) ficam.push(`${d.travadosIntegracao.length} travado(s) pela Integração`);
  const aviso = ficam.length > 0 ? ` Não serão excluídos: ${ficam.join(" e ")}.` : "";
  if (d.excluir.length === 0) {
    return {
      titulo: "Nenhum card pode ser excluído",
      descricao: `Os cards selecionados não podem ser excluídos agora.${aviso}`,
      podeExcluir: false,
      cancelar: "Fechar",
    };
  }
  return {
    titulo: `Excluir ${d.excluir.length} card(s)?`,
    descricao: `Exclui os cards selecionados do Planejamento. Esta ação não pode ser desfeita.${aviso}`,
    podeExcluir: true,
    cancelar: "Cancelar",
  };
}

/**
 * Exclui em lote: separa ANTES (fechados e travados pela Integração ficam), chama `deletar` só com os que saem e devolve as contas.
 * Nenhum para excluir = nem chama o banco. Erro do banco sobe como veio (a tela mostra `mensagemErro` dele): se o lacre chegou entre a leitura
 * e o DELETE, o banco recusa o lote inteiro e quem chama relê a lista (`aoFalharExcluirEmLote`) para a próxima tentativa já separar o fechado.
 */
export async function excluirCardsEmLote(a: {
  ids: Iterable<string>;
  integracao: (id: string) => boolean;
  fechado: (id: string) => boolean;
  deletar: (ids: string[]) => PromiseLike<{ error: unknown }>;
}): Promise<{ excluidos: number; travados: string[]; fechados: string[] }> {
  const d = dividirParaExcluir(a.ids, { integracao: a.integracao, fechado: a.fechado });
  if (d.excluir.length === 0) return { excluidos: 0, travados: d.travadosIntegracao, fechados: d.fechados };
  const { error } = await a.deletar(d.excluir);
  if (error) throw error;
  return { excluidos: d.excluir.length, travados: d.travadosIntegracao, fechados: d.fechados };
}

/** O lote falhou: relê a lista (o lacre pode ter chegado no meio). A SELEÇÃO não é limpa — quem chama a mantém. */
export function aoFalharExcluirEmLote(qc: Pick<QueryClient, "invalidateQueries">): void {
  void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
}
