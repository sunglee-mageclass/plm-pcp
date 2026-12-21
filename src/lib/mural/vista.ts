// Mural — a VISTA do quadro (zoom + posição) e a conta que a move. Tudo PURO (sem DOM, sem React): o gesto, o `transform` e a gravação ficam em `useVistaQuadro`.
// Convenção: o conteúdo é desenhado com `transform: translate(x px, y px) scale(zoom)` e `transform-origin: 0 0`; um ponto (cx, cy) do CONTEÚDO aparece na tela
// em (x + cx·zoom, y + cy·zoom), em pixels da caixa que recorta (a "tela").

export type Vista = { zoom: number; x: number; y: number };
export type Tamanho = { w: number; h: number };

/** 5%: o "Tudo" com TODAS as coleções (~13 650 px de largura) precisa de ~8% numa janela comum. */
export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 2;
/** Abaixo deste zoom (35%) a peça não pede foto: mostra só a REF no lugar (as fotos ficam ilegíveis e pesadas de baixar). */
export const ZOOM_MIN_FOTOS = 0.35;
/** Respiro (px) que "Tudo" deixa em volta do quadro. */
export const MARGEM_PADRAO = 24;
/** Quanto do quadro precisa continuar na tela para uma vista guardada valer (px). */
const PEDACO_VISIVEL = 48;

/** `-0` vira `0` (`toEqual`/`Object.is` e o texto do transform não distinguem ruído de sinal). */
const limpo = (n: number) => (n === 0 ? 0 : n);
const medida = (n: number) => Number.isFinite(n) && n > 0;

/** Trava o zoom em [ZOOM_MIN, ZOOM_MAX]. Valor que não é número vira 1. */
export function limitarZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** As fotos do quadro ficam ligadas neste zoom? (`>=` o limiar; um zoom sem sentido vale como 1.) */
export function fotosLigadasNoZoom(zoom: number): boolean {
  return limitarZoom(zoom) >= ZOOM_MIN_FOTOS;
}

/**
 * Multiplica o zoom por `fator` mantendo PARADO o ponto (px, py) da tela (o ponteiro, o centro da pinça, o meio da tela).
 * Usa a razão REAL (`novo / atual`) e não o fator pedido: nos limites o zoom trava e a posição não anda (senão a vista "escorrega" a cada giro da roda).
 * Fator que não é número positivo devolve a mesma vista.
 */
export function zoomNoPonto(v: Vista, fator: number, px: number, py: number): Vista {
  if (!Number.isFinite(fator) || fator <= 0) return v;
  const zoom = limitarZoom(v.zoom * fator);
  if (zoom === v.zoom) return v; // zoom parado (limite, ou fator 1): devolve a MESMA vista (a conta `px - (px - x) · 1` pode errar o último bit e a vista "mudaria")
  const razao = zoom / v.zoom;
  return { zoom, x: limpo(px - (px - v.x) * razao), y: limpo(py - (py - v.y) * razao) };
}

/**
 * A vista que põe o conteúdo INTEIRO na tela (botão "Tudo"): encolhe o que for preciso (nunca aumenta além de 1) e centraliza.
 * Sem medida (conteúdo ou tela com tamanho 0, que é o que se mede antes de existir layout) devolve a vista neutra.
 */
export function caberNaTela(conteudo: Tamanho, tela: Tamanho, margem: number = MARGEM_PADRAO): Vista {
  if (!medida(conteudo.w) || !medida(conteudo.h) || !medida(tela.w) || !medida(tela.h)) return { zoom: 1, x: 0, y: 0 };
  const m = Number.isFinite(margem) && margem > 0 ? margem : 0;
  const zoom = limitarZoom(Math.min(1, (tela.w - 2 * m) / conteudo.w, (tela.h - 2 * m) / conteudo.h));
  return { zoom, x: limpo((tela.w - conteudo.w * zoom) / 2), y: limpo((tela.h - conteudo.h * zoom) / 2) };
}

/**
 * Esta vista ainda deixa um pedaço do conteúdo na tela? Uma vista guardada num monitor grande pode "perder" o quadro num celular: nesse caso quem abre ignora a guardada.
 * Sem medida do conteúdo não rejeita (não dá para saber).
 */
export function vistaVisivel(v: Vista, conteudo: Tamanho, tela: Tamanho): boolean {
  if (![v.zoom, v.x, v.y].every(Number.isFinite)) return false;
  if (!medida(conteudo.w) || !medida(conteudo.h) || !medida(tela.w) || !medida(tela.h)) return true;
  const w = conteudo.w * v.zoom, h = conteudo.h * v.zoom;
  const larg = Math.min(v.x + w, tela.w) - Math.max(v.x, 0);
  const alt = Math.min(v.y + h, tela.h) - Math.max(v.y, 0);
  return larg >= Math.min(PEDACO_VISIVEL, w) && alt >= Math.min(PEDACO_VISIVEL, h);
}

/** O valor de `style.transform` desta vista (com `transform-origin: 0 0`). */
export function transformDaVista(v: Vista): string {
  return `translate(${limpo(v.x)}px, ${limpo(v.y)}px) scale(${v.zoom})`;
}

// ── preferência ──
// `useUserPref` só guarda `string[]` (D6 do plano): a vista vai como `[zoom, x, y]` em texto, com 3 casas.
const casas = (n: number) => String(limpo(Math.round(n * 1000) / 1000));

export function vistaParaPref(v: Vista): string[] {
  return [casas(v.zoom), casas(v.x), casas(v.y)];
}

/** `[zoom, x, y]` → vista. Qualquer coisa fora disso (tamanho errado, texto, vazio, zero, infinito) é lixo e vira `null`; zoom fora de 0,05–2 é travado. */
export function prefParaVista(p: readonly string[]): Vista | null {
  if (!Array.isArray(p) || p.length !== 3) return null;
  const n = p.map((s) => (typeof s === "string" && s.trim() !== "" ? Number(s) : Number.NaN));
  if (!n.every(Number.isFinite) || n[0] <= 0) return null;
  return { zoom: limitarZoom(n[0]), x: n[1], y: n[2] };
}

/**
 * A chave da preferência: "vista:" + as chaves das coleções do filtro, em ordem (a mesma seleção marcada em outra ordem é a mesma vista).
 * Nada marcado = o quadro mostra TODAS as coleções: a chave é fixa, "vista:todas" (não muda quando uma coleção nova aparece).
 */
export function chaveDaVista(chavesColecoes: readonly string[]): string {
  if (chavesColecoes.length === 0) return "vista:todas";
  return `vista:${[...chavesColecoes].sort().join(",")}`;
}
