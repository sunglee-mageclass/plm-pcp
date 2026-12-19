// [urg R13 T7] Regras PURAS da OC com VÁRIOS produtos, comuns às duas famílias (Produto Acabado e Importado — a T8 reusa).
// Sem React e sem supabase: a tela só desenha o que estas funções devolvem. O servidor confere tudo de novo
// (`item_recebido_nao_sai:`, `oc_sem_produtos:`, `excluir_oc_*`); aqui só se evita oferecer o que ele recusaria.

import { MOTIVO_LACRADO_NAO_EXCLUI_OC, MOTIVO_LACRADO_NAO_SAI_DA_OC, type Lacre } from "@/lib/lacrado";
import { itemTemPecaPedida, type GradeOc } from "@/lib/lacrado-oc";

export type StatusItemOc = "encomendado" | "recebido";

/** O que o lacrado precisa saber do item: o lacre do card do produto e a pedida (quantidade total e/ou grade). Itens sem isso valem como "sem lacre". */
export type ItemComLacre = { status: StatusItemOc; lacre?: Lacre | null; qtd_total?: number | string | null; grade?: GradeOc | null };

/** Textos aprovados no mockup R13 (superfície 3 · OC com vários produtos). */
export const TEXTO_ITEM_RECEBIDO_NAO_SAI = "Já recebido — não sai da OC";
export const TEXTO_UNICO_PRODUTO = "Único produto — exclua a OC para desvincular";
export const TEXTO_OC_COM_RECEBIDO_NAO_EXCLUI = "Há produto recebido — não dá para excluir a OC";
export const TEXTO_GRAVA_AO_SALVAR = "Estes dados são gravados ao salvar a OC. Marcar este produto como recebido é uma ação à parte (só ela libera o CQ e o Direcionamento).";

export const produtosTexto = (n: number): string => `${n} ${n === 1 ? "produto" : "produtos"}`;

/** Topo da OC: "X de N produtos recebidos" (singular com N = 1). */
export function textoRecebidos(recebidos: number, total: number): string {
  return `${recebidos} de ${total} ${total === 1 ? "produto recebido" : "produtos recebidos"}`;
}

export function contarRecebidos(itens: ReadonlyArray<{ status: StatusItemOc }>): { recebidos: number; total: number } {
  return { recebidos: itens.filter((i) => i.status === "recebido").length, total: itens.length };
}

/**
 * "Tirar da OC": `null` = pode; senão o motivo (texto do botão desabilitado). Recebido não sai (o servidor recusa
 * `item_recebido_nao_sai:`); o ÚNICO produto não sai — o caminho é excluir a OC (`oc_sem_produtos:`).
 * `nItens` conta os produtos da OC no rascunho (inclui os ainda não salvos).
 */
export function motivoNaoTirar(item: ItemComLacre, nItens: number): string | null {
  if (item.status === "recebido") return TEXTO_ITEM_RECEBIDO_NAO_SAI;
  // Lacrado: produto fechado com peça pedida não sai da OC (tirar mudaria o pedido; o banco recusa `lacrado_pedido_travado`). Vale também para o único produto.
  if (item.lacre?.lacrado && itemTemPecaPedida(item)) return MOTIVO_LACRADO_NAO_SAI_DA_OC;
  if (nItens <= 1) return TEXTO_UNICO_PRODUTO;
  return null;
}

/** "Excluir OC": `null` = pode; com QUALQUER produto recebido o servidor recusa. */
export function motivoNaoExcluirOc(itens: ReadonlyArray<ItemComLacre>): string | null {
  if (itens.some((i) => i.status === "recebido")) return TEXTO_OC_COM_RECEBIDO_NAO_EXCLUI;
  // Lacrado: excluir a OC tira o produto lacrado com peça pedida (o banco recusa).
  if (itens.some((i) => i.lacre?.lacrado && itemTemPecaPedida(i))) return MOTIVO_LACRADO_NAO_EXCLUI_OC;
  return null;
}

/** Coluna "Produtos" da lista: "Vestido Midi +2" (1º produto na ordem da OC + quantos mais). Sem produto = "—". */
export function textoProdutosDaOc(
  itens: ReadonlyArray<{ nome_produto: string | null; ordem?: number | null }>,
): string {
  if (itens.length === 0) return "—";
  const ord = [...itens].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  const nome = (ord[0].nome_produto ?? "").trim() || "Sem nome";
  return itens.length > 1 ? `${nome} +${itens.length - 1}` : nome;
}

type CelulaGrade = { pedida?: number | string | null; recebida?: number | string | null };
type ItemComGrade = {
  nome_produto: string | null;
  ordem?: number | null;
  grade_detalhe?: Record<string, Record<string, CelulaGrade | null | undefined> | null | undefined> | null;
};

/**
 * [urg R13 T9] Janela read-only da OC no Financeiro: achata a grade de CADA item (`grade_detalhe` = {ordem: {tamanho: {pedida,recebida}}})
 * em linhas `{ _nome, quantidade_pedida, quantidade_recebida }` — mesmo shape das OCs de tecido/aviamento/insumo.
 * Nome da linha = `nome do item · variante N · tamanho` (tamanho "UN" some). Itens na ordem da OC; sem grade = nenhuma linha.
 */
export function achatarGradeItensOc(
  itens: ReadonlyArray<ItemComGrade> | null | undefined,
): { _nome: string; quantidade_pedida: number; quantidade_recebida: number }[] {
  const ord = [...(itens ?? [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  return ord.flatMap((it) =>
    Object.entries(it.grade_detalhe ?? {}).flatMap(([variante, porTamanho]) =>
      Object.entries(porTamanho ?? {}).map(([tamanho, g]) => ({
        _nome: `${(it.nome_produto ?? "").trim() || "—"} · variante ${variante}${tamanho && tamanho !== "UN" ? ` · ${tamanho}` : ""}`,
        quantidade_pedida: Number(g?.pedida ?? 0) || 0,
        quantidade_recebida: Number(g?.recebida ?? 0) || 0,
      })),
    ),
  );
}
