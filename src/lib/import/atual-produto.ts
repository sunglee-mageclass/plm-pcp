// Importar — Fase B: o VALOR ATUAL/EFETIVO de um produto (revenda/importado) já cadastrado, p/ a comparação antes→depois. PURO.
//
// DE ONDE VEM O EFETIVO (sem N+1; tudo em lote no `produtoDescriptor.analisarBanco`, só p/ os itens CITADOS pela identificação):
//   • produto (`produtos_acabados`/`produtos_importados`): taxonomia/fornecedor/composição/"Tamanho em" — já lidos na leitura em lote;
//     rótulos legíveis das taxonomias em 8 leituras pequenas (`id, nome`).
//   • card espelho (`modelos`, 1 leitura `.in("id", …)` em blocos): NCM, preços, dimensões, descrição, e o valor PRÓPRIO de título/
//     preço anterior/keywords (NULL = automático/herdado).
//   • Preço anterior e Título AUTOMÁTICOS: RPC `modelos_versao_anterior(uuid[])` (≤500 ids por chamada, 1 chamada p/ todos os cards) +
//     a composição pura de `versao-anterior.ts` (`tituloAutomatico`/`precoAnteriorAutomatico`) — a MESMA regra do Export/da Integração
//     (`_modelo_automaticos`). O título v1/órfã precisa do nome da loja (`tenants.nome`, 1 leitura).
//   • Keywords: próprio do card ?? padrão da loja (`tenant_config.keywords`, que a Importação já carrega como lookup `keywords_padrao`
//     e leva no cabeçalho como `_keywords_padrao`).
// Quando o automático NÃO pôde ser calculado (RPC/loja falharam), título e preço anterior viram `indisponivel`: a comparação os lista
// como não-alteráveis e o envio NUNCA os manda (a herança do card fica intacta — Ruling R3).
import { precoAnteriorAutomatico, tituloAutomatico, type VersaoAnteriorInfo } from "@/lib/versao-anterior";
import type { AtualDoItem, ValorAtual } from "./types";

export type ProdutoAtualRow = {
  id: string;
  nome: string;
  modelo_id: string | null;
  tenant_id?: string | null;
  empresa_id: string | null;
  empresas?: { nome_fantasia?: string | null } | null;
  ref_fornecedor: string | null;
  grupo_id: string | null;
  categoria_id: string | null;
  subcategoria1_id: string | null;
  subcategoria2_id: string | null;
  colecao_id: string | null;
  subcolecao: string | null;
  composicao: string | null;
  linha_id: string | null;
  categoria_tecido_id: string | null;
  material_aviamento_id: string | null;
  tamanho_tipo: string | null;
};

/** Colunas lidas do card espelho (`modelos`). */
export const COLUNAS_CARD_ATUAL =
  "id, tenant_id, nome, ncm, keywords, preco_venda, preco_atacado, preco_anterior, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, descricao_produto";

export type CardAtualRow = {
  id: string;
  tenant_id?: string | null;
  nome?: string | null;
  ncm?: string | null;
  keywords?: string | null;
  preco_venda?: number | string | null;
  preco_atacado?: number | string | null;
  preco_anterior?: number | string | null;
  peso_kg?: number | string | null;
  comprimento_cm?: number | string | null;
  largura_cm?: number | string | null;
  altura_cm?: number | string | null;
  titulo_pagina?: string | null;
  descricao_produto?: string | null;
};

/** O que o servidor diz do AUTOMÁTICO do card: `info` = a versão anterior (null = v1/órfã, sem anterior); `loja` = `tenants.nome`
 *  (`undefined` = não foi possível ler). `undefined` no lugar do objeto = o automático não pôde ser calculado. */
export type AutomaticoDoCard = { info: VersaoAnteriorInfo; loja: string | null | undefined };

const aparado = (v: unknown): string => (v == null ? "" : String(v).trim());
const num = (v: number | string | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Rótulo legível de um id de cadastro (`campo` = chave do cabeçalho, ex.: "grupo_id"); null = não achou. */
export type RotuloDeId = (campo: string, id: string) => string | null;

export function atualDoProduto(
  p: ProdutoAtualRow,
  card: CardAtualRow | undefined,
  auto: AutomaticoDoCard | undefined,
  kwPadrao: string | null | undefined,
  rotulo: RotuloDeId,
): AtualDoItem {
  const id = (campo: string, v: string | null): ValorAtual => ({ valor: v ?? null, texto: v ? rotulo(campo, v) : null });
  const txt = (v: string | null | undefined): ValorAtual => ({ valor: v ?? null });
  const n = (v: number | string | null | undefined): ValorAtual => ({ valor: num(v) });

  // Título EFETIVO = próprio (não vazio) ?? automático (v2+: herdado da versão anterior; v1/órfã: Nome em "Iniciais Maiúsculas | Loja").
  let titulo: ValorAtual;
  const tituloProprio = aparado(card?.titulo_pagina);
  if (tituloProprio) titulo = { valor: tituloProprio };
  else if (auto && (auto.info !== null || auto.loja !== undefined)) {
    titulo = { valor: aparado(tituloAutomatico(auto.info, card?.nome ?? p.nome, auto.loja).valor) || null };
  } else titulo = { valor: null, indisponivel: true };

  // Preço anterior EFETIVO = próprio ?? automático (v2+: preço da versão anterior; v1/órfã: o próprio preço de venda; "aguardando" = vazio).
  let precoAnterior: ValorAtual;
  if (card?.preco_anterior != null && card.preco_anterior !== "") precoAnterior = { valor: num(card.preco_anterior) };
  else if (auto) precoAnterior = { valor: precoAnteriorAutomatico(auto.info, num(card?.preco_venda)).valor };
  else precoAnterior = { valor: null, indisponivel: true };

  // Keywords EFETIVAS = próprio ?? padrão da loja.
  const keywords: ValorAtual = { valor: aparado(card?.keywords) || aparado(kwPadrao) || null };

  return {
    grupo_id: id("grupo_id", p.grupo_id),
    categoria_id: id("categoria_id", p.categoria_id),
    subcategoria1_id: id("subcategoria1_id", p.subcategoria1_id),
    subcategoria2_id: id("subcategoria2_id", p.subcategoria2_id),
    linha_id: id("linha_id", p.linha_id),
    categoria_tecido_id: id("categoria_tecido_id", p.categoria_tecido_id),
    material_aviamento_id: id("material_aviamento_id", p.material_aviamento_id),
    colecao_id: id("colecao_id", p.colecao_id),
    subcolecao: txt(p.subcolecao),
    empresa_id: { valor: p.empresa_id ?? null, texto: p.empresas?.nome_fantasia ?? null },
    ref_fornecedor: txt(p.ref_fornecedor),
    composicao: txt(p.composicao),
    tamanho_tipo: txt(p.tamanho_tipo),
    ncm: txt(card?.ncm),
    keywords,
    preco_varejo: n(card?.preco_venda),
    preco_atacado: n(card?.preco_atacado),
    preco_anterior: precoAnterior,
    modelo_peso_kg: n(card?.peso_kg),
    comprimento_cm: n(card?.comprimento_cm),
    largura_cm: n(card?.largura_cm),
    altura_cm: n(card?.altura_cm),
    titulo_pagina: titulo,
    descricao_produto: txt(card?.descricao_produto),
  };
}
