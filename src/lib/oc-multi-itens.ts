// [urg R13 T7] Regras PURAS da OC com VÁRIOS produtos, comuns às duas famílias (Produto Acabado e Importado — a T8 reusa).
// Sem React e sem supabase: a tela só desenha o que estas funções devolvem. O servidor confere tudo de novo
// (`item_recebido_nao_sai:`, `oc_sem_produtos:`, `excluir_oc_*`); aqui só se evita oferecer o que ele recusaria.

import { MOTIVO_LACRADO_NAO_EXCLUI_OC, MOTIVO_LACRADO_NAO_SAI_DA_OC, type Lacre } from "@/lib/lacrado";
import { itemTemPecaPedida, pedidaDaVariante, type GradeOc } from "@/lib/lacrado-oc";
import { TEXTO_OC_DIFERE_CUSTO_FECHADO, linhaNaProporcao, refazerLinhaPeloTotal } from "@/lib/grade-comprado";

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

// ── E2 (grade do Produto Acabado/Importado ↔ card em mão dupla, Deploy E parte d): a OC confere a proporção ──────────────────────────────────────────────────
// O servidor (`_grade_comprado_oc_para_produto`, migration 20261231999740) recusa o Salvar do item TOCADO, com produto e ainda não recebido, cuja pedida de uma cor
// não segue a proporção do item (`grade_fora_proporcao: v<n> esperado <json>`; nada grava). A tela confere ANTES com a MESMA regra (`linhaNaProporcao`, paridade
// testada contra o banco), marca a cor, sugere a linha certa e trava o Salvar. Funções puras e comuns às duas famílias: o chamador entrega o item como `ItemParaConferir`.

/** O texto da cor sem peso próprio do produto: o peso de uma cor que o produto já tem NUNCA muda pela OC (T4-c4b). */
export const TEXTO_PESO_NAO_MUDA_PELA_OC = "O peso desta cor no produto não muda pela OC.";
export { TEXTO_OC_DIFERE_CUSTO_FECHADO };

type CelulaNum = { pedida: number; recebida: number; defeito: number };
type VarianteConf = { ordem: number; cor_id?: string | null; cor_apelido_id?: string | null; peso?: number | string | null; qtd?: number | string | null };
const num = (v: unknown): number => Number(v) || 0;

/** O que a conferência lê do item (o PA e o PI entregam o mesmo formato; `produtoId` = `produto_acabado_id` ou `produto_importado_id`). */
export type ItemParaConferir = {
  id: string | null;
  status: StatusItemOc;
  doProduto?: boolean;
  produtoId: string | null;
  grade_proporcao: Record<string, number | string | null>;
  variantes: ReadonlyArray<VarianteConf>;
  qtd_total: number;
  grade: GradeOc;
};

/** O produto como a tela o lê (para avisar "a OC difere do produto" e "o peso não muda pela OC"). `null` = não veio (nunca vira "igual"). */
export type ProdutoDaOc = { qtd_total: number; grade_proporcao: Record<string, number>; variantes: ReadonlyArray<Required<Pick<VarianteConf, "ordem" | "peso" | "qtd">> & { cor_id: string | null; cor_apelido_id: string | null }> };

const propCanon = (p: Record<string, number | string | null> | null | undefined): string =>
  JSON.stringify(Object.entries(p ?? {}).map(([t, v]) => [t, num(v)] as const).filter(([, v]) => v > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Pedida por tamanho de UMA cor (`grade[ordem]`), só as células > 0, no formato que `linhaNaProporcao` lê. */
function linhaPedida(grade: GradeOc | null | undefined, ordem: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [tam, c] of Object.entries(grade?.[String(ordem)] ?? {})) {
    const p = num(c?.pedida);
    if (p > 0) out[tam] = p;
  }
  return out;
}

/** O retrato do que o servidor compara para saber se o item foi tocado (`_grade_comprado_item_foto`): proporção, total, pedida (célula zerada não conta) e cores (ordem, cor, apelido, peso). */
function retratoDaGrade(i: Pick<ItemParaConferir, "grade_proporcao" | "qtd_total" | "grade" | "variantes">): string {
  const pedida = Object.keys(i.grade ?? {}).sort().map((o) => [o, Object.entries(linhaPedida(i.grade, Number(o))).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))] as const).filter(([, l]) => l.length > 0);
  const cores = [...(i.variantes ?? [])].map((v) => [String(v.ordem), v.cor_id ?? null, v.cor_apelido_id ?? null, num(v.peso)]).sort((a, b) => (String(a) < String(b) ? -1 : 1));
  return JSON.stringify([propCanon(i.grade_proporcao), num(i.qtd_total), pedida, cores]);
}

/**
 * O servidor processa o item (e só então confere a proporção)? Item com produto cuja proporção, total, pedida, cores ou produto mudaram em relação ao gravado (`base` = o item como
 * o servidor o tem); item NOVO digitado com produto conta como tocado; item sem base conhecida também (falha para o lado de conferir). Formato e célula zerada não contam.
 */
export function itemFoiTocado(item: ItemParaConferir, base: ItemParaConferir | null | undefined): boolean {
  if (!item.produtoId) return false;
  if (!item.id || !base || base.id !== item.id) return true;
  if (item.produtoId !== base.produtoId) return true;
  return retratoDaGrade(item) !== retratoDaGrade(base);
}

export type ConferenciaCor = { ordem: number; ok: boolean; esperado: Record<string, number> };
export type ConferenciaItem = { aplica: boolean; cores: ConferenciaCor[]; foraDaProporcao: ConferenciaCor[] };
const SEM_CONFERENCIA: ConferenciaItem = { aplica: false, cores: [], foraDaProporcao: [] };

/**
 * A pedida de cada cor segue a proporção do item? Só vale para item com produto, ainda não recebido (recebido e o item "pendente" do picker não conferem: o servidor não os processa),
 * e tocado (`itemFoiTocado`; divergência antiga de item que ninguém mexeu não trava). `acessorio` = o grupo do item é Acessórios (a linha é só {UN: total}).
 */
export function conferirProporcaoDoItem(item: ItemParaConferir, base: ItemParaConferir | null | undefined, acessorio: boolean): ConferenciaItem {
  if (item.status === "recebido" || (item.doProduto && !item.id) || !item.produtoId) return SEM_CONFERENCIA;
  if (!itemFoiTocado(item, base)) return SEM_CONFERENCIA;
  const prop: Record<string, number> = {};
  for (const [t, v] of Object.entries(item.grade_proporcao ?? {})) prop[t] = num(v);
  const cores = [...(item.variantes ?? [])].sort((a, b) => a.ordem - b.ordem).map((v): ConferenciaCor => {
    const r = linhaNaProporcao(acessorio, prop, linhaPedida(item.grade, v.ordem));
    return { ordem: v.ordem, ok: r.ok, esperado: r.esperado };
  });
  return { aplica: true, cores, foraDaProporcao: cores.filter((c) => !c.ok) };
}

type ItemEditavel = { grade: Record<string, Record<string, CelulaNum>>; variantes: VarianteConf[]; grade_proporcao: Record<string, number>; qtd_total: number };

/**
 * "Total por cor": a pessoa digitou o total de UMA cor e a pedida dela é REFEITA pela proporção do item (a mesma conta do banco). Só a `pedida` muda (recebida e defeito ficam);
 * a quantidade da cor acompanha o total e a quantidade total do item vira a soma das cores (o servidor exige: `grade_total_invalido`). Sem proporção definida e total > 0 não há como
 * repartir: o item volta igual (a tela avisa para definir a proporção).
 */
export function aplicarTotalDaCor<T extends ItemEditavel>(item: T, ordem: number, total: number, acessorio: boolean): T {
  const t = Math.max(0, Math.round(Number(total) || 0));
  const linha = refazerLinhaPeloTotal(acessorio, item.grade_proporcao, t);
  if (t > 0 && Object.keys(linha).length === 0) return item;
  const chave = String(ordem);
  const antes = item.grade[chave] ?? {};
  const nova: Record<string, CelulaNum> = {};
  for (const [tam, c] of Object.entries(antes)) nova[tam] = { ...c, pedida: linha[tam] ?? 0 };
  for (const [tam, q] of Object.entries(linha)) if (!nova[tam]) nova[tam] = { pedida: q, recebida: 0, defeito: 0 };
  const grade = { ...item.grade, [chave]: nova };
  const variantes = item.variantes.map((v) => (v.ordem === ordem ? { ...v, qtd: t } : v));
  const qtd_total = variantes.reduce((s, v) => s + pedidaDaVariante(grade, v.ordem), 0);
  return { ...item, grade, variantes, qtd_total };
}

/**
 * O item NÃO tem proporção utilizável (fora Acessórios, que é só {UN: total}): sem nenhum peso positivo não há como repartir um total (`aplicarTotalDaCor` devolve o item igual).
 * A tela desabilita o "Total por cor" e mostra `TEXTO_SEM_PROPORCAO` em vez de deixar um campo que não faz nada.
 */
export const itemSemProporcao = (item: { grade_proporcao: Record<string, number> }, acessorio: boolean): boolean =>
  !acessorio && Object.keys(refazerLinhaPeloTotal(false, item.grade_proporcao, 1)).length === 0;

/** "Usar sugestão": a cor passa a ter a linha da proporção para o MESMO total que já tem. */
export const usarSugestaoDaCor = <T extends ItemEditavel>(item: T, ordem: number, acessorio: boolean): T =>
  aplicarTotalDaCor(item, ordem, pedidaDaVariante(item.grade, ordem), acessorio);

/**
 * O custo do card está fechado e a pedida da OC difere do produto? Então a mudança NÃO chegou ao produto nem ao card (o servidor a deixa para quando o custo for reaberto) e a tela avisa
 * (`TEXTO_OC_DIFERE_CUSTO_FECHADO`; o Salvar da OC não devolve isso, a tela deduz pelo estado que já tem — M-5). Sem o produto lido (`null`) ou item recebido/pendente: não avisa.
 */
export function ocDifereDoProdutoComCustoFechado(
  item: ItemParaConferir & { custoFechado?: boolean; produtoGrade?: ProdutoDaOc | null },
): boolean {
  const p = item.produtoGrade;
  if (item.custoFechado !== true || !p || !item.id || !item.produtoId || item.status === "recebido" || item.doProduto) return false;
  if (num(item.qtd_total) !== num(p.qtd_total) || propCanon(item.grade_proporcao) !== propCanon(p.grade_proporcao)) return true;
  const ordens = new Set([...item.variantes.map((v) => v.ordem), ...p.variantes.map((v) => v.ordem)]);
  for (const o of ordens) {
    const v = item.variantes.find((x) => x.ordem === o);
    const pv = p.variantes.find((x) => x.ordem === o);
    const nossa = v ? pedidaDaVariante(item.grade, o) : 0;
    if (nossa !== (pv ? num(pv.qtd) : 0)) return true;
    if (v && pv && ((v.cor_id ?? null) !== pv.cor_id || (v.cor_apelido_id ?? null) !== pv.cor_apelido_id)) return true;
  }
  return false;
}

/** O peso desta cor da OC difere do que o produto já tem (a OC não o muda)? Cor nova no produto nasce com o peso digitado: não avisa. */
export function pesoNaoMudaPelaOc(item: { id: string | null; produtoGrade?: ProdutoDaOc | null }, v: VarianteConf): boolean {
  const pv = item.produtoGrade?.variantes.find((x) => x.ordem === v.ordem);
  return !!item.id && !!pv && num(v.peso) !== num(pv.peso);
}

/**
 * O produto do embed `produto:produto_*_id(qtd_total, grade_proporcao, variantes:produto_*_variantes(ordem, cor_id, cor_apelido_id, peso, qtd))` → `ProdutoDaOc`.
 * Embed que não veio (item avulso, leitura sem as colunas, formato estranho) = `null`: a tela NUNCA trata "não li" como "igual".
 */
export function produtoDaOcDeRow(produto: any): ProdutoDaOc | null {
  if (!produto || typeof produto !== "object" || !Array.isArray(produto.variantes)) return null;
  const prop: Record<string, number> = {};
  if (produto.grade_proporcao && typeof produto.grade_proporcao === "object") for (const [k, v] of Object.entries(produto.grade_proporcao)) prop[k] = num(v);
  return {
    qtd_total: num(produto.qtd_total),
    grade_proporcao: prop,
    variantes: produto.variantes.map((v: any) => ({ ordem: num(v?.ordem), peso: num(v?.peso), qtd: num(v?.qtd), cor_id: v?.cor_id ?? null, cor_apelido_id: v?.cor_apelido_id ?? null })),
  };
}
