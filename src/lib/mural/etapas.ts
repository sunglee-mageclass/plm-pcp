// Mural — a ETAPA do card no kanban de Desenvolvimento e nas Etapas PL, escrita na peça logo abaixo da REF (Task 16E; pedido do dono 22/dez: "em todos os cards do mural, deve ter abaixo do sku, em
// qual estágio ele está do kanban de desenvolvimento e/ou das etapas de PL"). Zero React, zero Supabase: o hook `useMuralEtapas` lê a config da loja UMA vez e entrega `etapasDoQuadro(linha, plLigado)`;
// a peça só pede `linhaDev(card, etapas)` e `linhaPl(card, etapas)`.
//  · "Dev: <coluna>" — o NOME que a loja dá à coluna (`tenant_config.status_kanban`, `normalizeKanbanStatuses`, o mesmo do quadro do Desenvolvimento). A peça COMPRADA (revenda ou importado) usa os MESMOS rótulos:
//    o quadro de revenda é o da loja filtrado por `revenda_kanban_colunas` (`fluxoDoModelo`), com os mesmos nomes, e a tela do card (`statusEfetivoFicha`) escreve o nome do quadro da loja para qualquer origem
//    (o filtro só restringe as transições). Status sem coluna conhecida: a chave CRUA (nunca esconde nem inventa); sem status: "Dev: —". A chave casa sem diferenciar maiúsculas/espaços
//    (status antigo gravado com outra caixa; o banco compara assim: `normKey`).
//  · "PL: <etapa>" — SÓ com o módulo `etapas_pl` ligado e a peça COM etapa (`status_etapa_pl`; vazio = fora do PL). A coluna é a EFETIVA do quadro PL (`colunaEfetivaPl`: etapa órfã cai na 1ª coluna,
//    onde o card de fato aparece lá) e o nome é o da loja (`boardEtapasPl`). Produto lançado aparece em "Finalizado", a coluna terminal do quadro PL. Board PL vazio = inércia: a chave crua.
import { colunaEfetivaPl, boardEtapasPl, fluxoEtapasPl, lerEtapasPlConfig } from "@/lib/etapas-pl-config";
import { boardDaLoja, lerKanbanAutoConfig, normKey } from "@/lib/kanban-auto";
import type { MuralCard } from "./tipos";

/** O que o quadro todo precisa para escrever as 2 linhas: lido UMA vez da config da loja (nada por peça). Os mapas têm a chave NORMALIZADA (`normKey`). */
export type EtapasDoQuadro = {
  /** Quadro do Desenvolvimento da loja: chave → nome (a peça interna). */
  dev: ReadonlyMap<string, string>;
  pl: {
    /** O módulo `etapas_pl` está ligado na loja? Desligado = a linha "PL" nunca aparece. */
    ligado: boolean;
    /** As chaves do quadro PL, na ordem (a 1ª é onde cai a etapa órfã). */
    fluxo: readonly string[];
    /** Chave → nome da etapa (o da loja). */
    rotulos: ReadonlyMap<string, string>;
  };
};

const mapa = (colunas: readonly { key: string; label: string }[]): ReadonlyMap<string, string> => new Map(colunas.map((c) => [normKey(c.key), c.label]));

/** Monta o que o quadro precisa a partir da linha crua de `tenant_config` (`null`/vazia = loja sem configuração: o quadro padrão do Desenvolvimento, PL sem board) e do interruptor do módulo `etapas_pl`. */
export function etapasDoQuadro(linha: unknown, plLigado: boolean): EtapasDoQuadro {
  const kanban = lerKanbanAutoConfig(linha ?? null);
  const pl = lerEtapasPlConfig(linha ?? null);
  const board = boardEtapasPl(pl);
  return {
    dev: mapa(boardDaLoja(kanban)),
    pl: { ligado: plLigado, fluxo: fluxoEtapasPl(pl), rotulos: new Map(board.map((c) => [c.key, c.label])) },
  };
}

/** O NOME da coluna do Desenvolvimento onde a peça está: o da loja, a chave crua se nenhum quadro a conhece, "—" sem status. O painel lateral da peça o escreve inteiro. */
export function etapaDev(card: Pick<MuralCard, "statusDesenvolvimento">, etapas: EtapasDoQuadro): string {
  const bruto = (card.statusDesenvolvimento ?? "").trim();
  if (!bruto) return "—";
  return etapas.dev.get(normKey(bruto)) ?? bruto;   // o nome da coluna da loja; a chave que nenhum quadro conhece, crua
}

/** "Dev: <coluna>" — sempre existe (sem status = "Dev: —"). */
export function linhaDev(card: Pick<MuralCard, "statusDesenvolvimento">, etapas: EtapasDoQuadro): string {
  return `Dev: ${etapaDev(card, etapas)}`;
}

/** O NOME da etapa PL da peça; `null` com o módulo desligado ou a peça sem etapa. */
export function etapaPl(card: Pick<MuralCard, "lancado" | "statusEtapaPl">, etapas: EtapasDoQuadro): string | null {
  if (!etapas.pl.ligado) return null;
  const bruto = (card.statusEtapaPl ?? "").trim();
  if (!bruto) return null;
  if (card.lancado) return "Finalizado";   // o quadro PL põe o produto lançado na coluna terminal
  const efetiva = colunaEfetivaPl(bruto, etapas.pl.fluxo) ?? bruto;
  return etapas.pl.rotulos.get(efetiva) ?? efetiva;
}

/** "PL: <etapa>" — `null` (nenhuma linha) com o módulo desligado ou a peça sem etapa. */
export function linhaPl(card: Pick<MuralCard, "lancado" | "statusEtapaPl">, etapas: EtapasDoQuadro): string | null {
  const nome = etapaPl(card, etapas);
  return nome === null ? null : `PL: ${nome}`;
}
