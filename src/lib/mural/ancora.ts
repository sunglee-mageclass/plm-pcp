// Mural — a ÂNCORA do adesivo (Task 12; desenho § 5.6). Tudo PURO: sem DOM, sem React, sem Supabase. O adesivo é gravado com a coleção, a subcoleção (nula = a faixa da coleção) e a posição RELATIVA ao canto
// do painel (ou da faixa); quem desenha o quadro mede onde cada painel e faixa estão agora e põe o adesivo em "canto + deslocamento". Assim, quando o quadro se reorganiza (peça nova, vaga, foto que carrega),
// o adesivo continua perto do que anotava.
// Todas as medidas são em coordenadas do QUADRO (as do conteúdo, SEM zoom): o zoom e o arrasto da vista só mexem no `transform` de fora.
//  · A chave da âncora é a de `chavePainel` (`organizar.ts`): `sub:<uuid>` (painel de subcoleção cadastrada) ou `faixa:<chave da coleção>` (a faixa). ⚠️ O painel "Sem subcoleção" e o painel de subcoleção só em texto
//    NÃO são âncoras: o "Sem subcoleção" tem a MESMA chave da faixa e o servidor não tem subcoleção para gravar nos dois; quem mede só entrega como painéis os `sub:`, e ponto neles cai na faixa.
//  · Ponto em painel → o painel (a zona mais interna decide); senão a faixa; fora de tudo = `null` (soltar fora do quadro não grava nada).
import { chavePainel } from "./organizar";
import type { FaixaMural } from "./tipos";
import type { Vista } from "./vista";

export type Ancora = { chave: string; dx: number; dy: number };
/** Um painel ou uma faixa no quadro: canto de cima e à esquerda (`x`, `y`) e tamanho (`w`, `h`), em coordenadas do quadro (sem zoom). */
export type Retangulo = { chave: string; x: number; y: number; w: number; h: number };
export type Ponto = { x: number; y: number };

const finito = (n: number): boolean => Number.isFinite(n);
/** Meio-aberto: a borda de cima/esquerda está dentro, a de baixo/direita não (dois painéis encostados nunca disputam o mesmo ponto). */
const contem = (r: Retangulo, p: Ponto): boolean => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

function ancorar(p: Ponto, lista: readonly Retangulo[]): Ancora | null {
  const r = lista.find((c) => contem(c, p));
  return r ? { chave: r.chave, dx: p.x - r.x, dy: p.y - r.y } : null;
}

/** O ponto (coordenadas do quadro) vira âncora: o painel que o contém; senão a faixa; fora de tudo (ou ponto sem sentido) = `null`. */
export function pontoParaAncora(p: Ponto, paineis: readonly Retangulo[], faixas: readonly Retangulo[]): Ancora | null {
  if (!finito(p.x) || !finito(p.y)) return null;
  return ancorar(p, paineis) ?? ancorar(p, faixas);
}

/** A âncora volta a ser ponto do quadro, com o painel/faixa onde está AGORA. `null` = a âncora não está na tela. */
export function ancoraParaPonto(a: Ancora, todos: readonly Retangulo[]): Ponto | null {
  const r = todos.find((c) => c.chave === a.chave);
  return r ? { x: r.x + a.dx, y: r.y + a.dy } : null;
}

/**
 * Um ponto da TELA (px da janela do quadro, o mesmo `local(e)` do `useVistaQuadro`) vira ponto do QUADRO: a vista é `translate(x, y) scale(zoom)`, então o conteúdo está em (tela − posição) / zoom.
 * Zoom sem sentido (zero, NaN) devolve o ponto como está: nunca divide por zero.
 */
export function telaParaQuadro(p: Ponto, v: Vista): Ponto {
  if (!Number.isFinite(v.zoom) || v.zoom <= 0) return { x: p.x, y: p.y };
  return { x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom };
}

/** A chave da âncora de um adesivo gravado: o painel `sub:<id>` da subcoleção, ou a faixa da coleção (sem subcoleção, ou com a subcoleção apagada no OTB = `SET NULL`). */
export function chaveDaAncoraDoAdesivo(a: { colecaoId: string; subcolecaoId: string | null }): string {
  return chavePainel(`id:${a.colecaoId}`, a.subcolecaoId);
}

/**
 * De uma âncora para o que o servidor grava: a coleção e a subcoleção (nula = faixa). `null` = não dá para colar aí: a âncora não existe no quadro, o painel é de subcoleção só em texto e a
 * coleção só em texto (sem id) não têm onde gravar (a FK pede coleção cadastrada, como as vagas).
 */
export function destinoDaAncora(faixas: readonly FaixaMural[], chave: string): { colecaoId: string; subcolecaoId: string | null } | null {
  for (const f of faixas) {
    if (!f.colecaoId) continue;
    if (chave === chavePainel(f.chave, null)) return { colecaoId: f.colecaoId, subcolecaoId: null };
    const p = f.paineis.find((x) => x.tipo === "cadastrada" && x.subcolecaoId !== null && x.chave === chave);
    if (p) return { colecaoId: f.colecaoId, subcolecaoId: p.subcolecaoId };
  }
  return null;
}

/** O que um adesivo novo (ou um adesivo que mudou de lugar) grava: a coleção, a subcoleção (nula = faixa) e o canto dele RELATIVO ao canto do painel (ou da faixa), em px do quadro. */
export type LugarDoAdesivo = { colecaoId: string; subcolecaoId: string | null; x: number; y: number };

/**
 * Onde o ponto (coordenadas do quadro) deixa o adesivo: o painel de subcoleção que o contém, senão a faixa. `{ motivo: "fora" }` = fora de qualquer faixa (não grava nada); `{ motivo: "sem_cadastro" }` = a faixa é de
 * uma coleção só em texto (sem id para a FK): não dá para colar aí.
 */
export function lugarDoAdesivo(
  p: Ponto, paineis: readonly Retangulo[], faixas: readonly Retangulo[], faixasDoQuadro: readonly FaixaMural[],
): { lugar: LugarDoAdesivo } | { motivo: "fora" | "sem_cadastro" } {
  const a = pontoParaAncora(p, paineis, faixas);
  if (!a) return { motivo: "fora" };
  const d = destinoDaAncora(faixasDoQuadro, a.chave);
  if (!d) return { motivo: "sem_cadastro" };
  return { lugar: { ...d, x: a.dx, y: a.dy } };
}
