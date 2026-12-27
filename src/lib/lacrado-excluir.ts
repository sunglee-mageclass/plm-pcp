// Lacrado × Excluir (dez/2026, junta item 5): o banco RECUSA excluir um produto fechado (`lacrado_card_excluir`, 42501). As telas não deixam chegar lá:
// o Excluir de um card (Sheet e lista) fica desabilitado com o motivo, e o Excluir EM LOTE separa os fechados ANTES do DELETE — como já fazia com os travados pela Integração.
// Regras (puras, sem tela): a Integração vem PRIMEIRO (um card fechado e travado pela Integração conta só como Integração) e cada card conta uma vez.
// Deploy E (b): o banco também recusa excluir card cujo produto (Acabado/Importado) está numa OC (`card_com_oc`, 42501, DETAIL = nº da OC). Ordem dos motivos: só leitura → Integração → Lacrado → OC.
import type { QueryClient } from "@tanstack/react-query";

/** Motivo mostrado no botão Excluir desabilitado de um produto fechado (Sheet e card da lista). */
export const TEXTO_EXCLUIR_LACRADO = "Produto fechado: reabra o lacrado para excluir";

/** Motivo dos botões do menu "Mais ações" do card de produto comprado (Criar card, Limpar card, Excluir) para quem só LÊ a página: o menu abre fora do fieldset de leitura. */
export const TEXTO_SO_LEITURA = "Você só tem permissão para ver";

/** A leitura dos pedidos de compra ainda não chegou: o Excluir fica travado (vazio de "ainda não sei" não é "sem OC"). */
export const TEXTO_OC_CONFERINDO = "Conferindo os pedidos de compra…";
/** A leitura dos pedidos de compra falhou: o Excluir fica travado até dar certo ("Tentar de novo"). */
export const TEXTO_OC_NAO_CONFERIDA = "Não foi possível conferir os pedidos de compra.";

/**
 * A frase do dono (27/dez) para o card cujo produto está em pedido de compra (encomendada ou recebida). `numero` = nº da OC (DETAIL da recusa do banco ou o da consulta `cards_com_oc`);
 * sem número (nulo, vazio, só espaço) a MESMA frase sai sem o parêntese — nunca some o motivo.
 */
export function textoCardComOc(numero: string | null | undefined): string {
  const n = (numero ?? "").trim();
  return `Este card tem produto em pedido de compra${n ? ` (OC nº ${n})` : ""}. Para excluir o card, tire antes o produto da OC.`;
}

/** A recusa do banco é a de excluir card com produto em OC? (42501 `card_com_oc`, ASCII; o PostgREST pode devolver `code`/`message` direto ou dentro de `error`.) */
export function ehRecusaCardComOc(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null | undefined;
  const code = String(x?.code ?? x?.error?.code ?? "");
  const msg = String(x?.message ?? x?.error?.message ?? "").trim();
  return code === "42501" && /^card_com_oc\b/.test(msg);
}

/** O texto da recusa `card_com_oc` (nº da OC no DETAIL), ou `null` se o erro é outro. Quem traduz erro é `mensagemErro` (`erro-mensagem.ts`), que chama esta. */
export function mensagemCardComOc(e: unknown): string | null {
  if (!ehRecusaCardComOc(e)) return null;
  const x = e as { details?: unknown; error?: { details?: unknown } };
  const d = x.details ?? x.error?.details;
  return textoCardComOc(typeof d === "string" ? d : null);
}

/** Em toda recusa `card_com_oc` a tela relê o que sabe dos pedidos de compra (a OC chegou depois da leitura). A lista/Sheet de cada tela relê o que é dela. */
export function aoRecusarCardComOc(qc: Pick<QueryClient, "invalidateQueries">): void {
  void qc.invalidateQueries({ queryKey: ["cards-com-oc"] });
}

/**
 * O portão do Excluir diante da leitura dos pedidos de compra: só `liberado` quando ela chegou SEM erro. Carregando = "Conferindo…"; erro = o texto do dono + "Tentar de novo".
 * A leitura que falha NUNCA vira "sem OC".
 */
export function portaoConferenciaOc(o: { pronto: boolean; erro: boolean }): { liberado: boolean; aviso: string | null; tentarDeNovo: boolean } {
  if (o.erro) return { liberado: false, aviso: TEXTO_OC_NAO_CONFERIDA, tentarDeNovo: true };
  if (!o.pronto) return { liberado: false, aviso: TEXTO_OC_CONFERINDO, tentarDeNovo: false };
  return { liberado: true, aviso: null, tentarDeNovo: false };
}

/**
 * Por que UM card não pode ser excluído (`null` = pode). Quem só lê vem primeiro (nada do menu vale para ele); depois a Integração: o texto dela continua quando o produto também está fechado;
 * depois o Lacrado e por último o pedido de compra. `comOc` = o nº da OC do produto do card (`""` = há OC mas sem número; `null`/`undefined` = sem OC).
 */
export function motivoExcluirTravado(o: { integracao: string | null | undefined; fechado: boolean; comOc?: string | null; leitura?: boolean }): string | null {
  if (o.leitura) return TEXTO_SO_LEITURA;
  if (o.integracao) return o.integracao;
  if (o.fechado) return TEXTO_EXCLUIR_LACRADO;
  return o.comOc != null ? textoCardComOc(o.comOc) : null;
}

export type DivisaoExclusao = {
  /** Os que o DELETE leva. */
  excluir: string[];
  /** Travados pela Integração (integrável/integrado): ficam. */
  travadosIntegracao: string[];
  /** Fechados (lacrado) e livres da Integração: ficam. */
  fechados: string[];
  /** Com produto em pedido de compra (OC) e livres da Integração e do lacre: ficam. */
  comOc: string[];
};

/** Separa a seleção em quem exclui, quem a Integração trava, quem está fechado e quem tem produto em OC. Ordem da seleção mantida; id repetido conta uma vez; Integração, depois Lacrado, depois OC. */
export function dividirParaExcluir(
  ids: Iterable<string>,
  o: { integracao: (id: string) => boolean; fechado: (id: string) => boolean; comOc: (id: string) => boolean },
): DivisaoExclusao {
  const d: DivisaoExclusao = { excluir: [], travadosIntegracao: [], fechados: [], comOc: [] };
  const vistos = new Set<string>();
  for (const id of ids) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    if (o.integracao(id)) d.travadosIntegracao.push(id);
    else if (o.fechado(id)) d.fechados.push(id);
    else if (o.comOc(id)) d.comOc.push(id);
    else d.excluir.push(id);
  }
  return d;
}

/** Aviso do fim do lote: quantos NÃO foram excluídos e por quê (cada motivo uma vez). `null` = todos saíram. O texto da Integração é o de sempre. */
export function textoNaoExcluidos(d: Pick<DivisaoExclusao, "travadosIntegracao" | "fechados" | "comOc">): string | null {
  const partes: string[] = [];
  if (d.travadosIntegracao.length > 0) partes.push(`${d.travadosIntegracao.length} produto(s) integrável/integrado não foram excluídos (travados pela Integração).`);
  if (d.fechados.length > 0) partes.push(`${d.fechados.length} produto(s) fechado(s) (lacrado) não foram excluídos: reabra o lacrado para excluir.`);
  if (d.comOc.length > 0) partes.push(`${d.comOc.length} card(s) com produto em pedido de compra não foram excluídos (tire antes o produto da OC).`);
  return partes.length > 0 ? partes.join(" ") : null;
}

/** O diálogo de confirmação do lote: conta só o que SAI e diz o que fica. Sem nada para excluir, não oferece "Excluir" (`podeExcluir: false`). */
export function textoConfirmarExclusaoEmLote(d: DivisaoExclusao): { titulo: string; descricao: string; podeExcluir: boolean; cancelar: string } {
  const ficam: string[] = [];
  if (d.fechados.length > 0) ficam.push(`${d.fechados.length} fechado(s) (reabra o lacrado antes de excluir)`);
  if (d.travadosIntegracao.length > 0) ficam.push(`${d.travadosIntegracao.length} travado(s) pela Integração`);
  if (d.comOc.length > 0) ficam.push(`${d.comOc.length} com produto em pedido de compra (tire antes o produto da OC)`);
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
 * Exclui em lote: separa ANTES (fechados, com produto em OC e travados pela Integração ficam), chama `deletar` só com os que saem e devolve as contas.
 * Nenhum para excluir = nem chama o banco. Erro do banco sobe como veio (a tela mostra `mensagemErro` dele): se o lacre chegou entre a leitura
 * e o DELETE, o banco recusa o lote inteiro e quem chama relê a lista (`aoFalharExcluirEmLote`) para a próxima tentativa já separar o fechado.
 */
export async function excluirCardsEmLote(a: {
  ids: Iterable<string>;
  integracao: (id: string) => boolean;
  fechado: (id: string) => boolean;
  comOc: (id: string) => boolean;
  deletar: (ids: string[]) => PromiseLike<{ error: unknown }>;
}): Promise<{ excluidos: number; travados: string[]; fechados: string[]; comOc: string[] }> {
  const d = dividirParaExcluir(a.ids, { integracao: a.integracao, fechado: a.fechado, comOc: a.comOc });
  if (d.excluir.length === 0) return { excluidos: 0, travados: d.travadosIntegracao, fechados: d.fechados, comOc: d.comOc };
  const { error } = await a.deletar(d.excluir);
  if (error) throw error;
  return { excluidos: d.excluir.length, travados: d.travadosIntegracao, fechados: d.fechados, comOc: d.comOc };
}

/** O lote falhou: relê a lista e os pedidos de compra (o lacre ou a OC podem ter chegado no meio). A SELEÇÃO não é limpa — quem chama a mantém. */
export function aoFalharExcluirEmLote(qc: Pick<QueryClient, "invalidateQueries">): void {
  void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
  aoRecusarCardComOc(qc);
}
