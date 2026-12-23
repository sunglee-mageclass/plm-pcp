// É celular? Pelo APARELHO, não pela largura da janela (Task 12R3; decisão do dono: "não deve existir a tela do mural em celular"). Só é celular quando as TRÊS coisas valem ao mesmo tempo:
//   1. o ponteiro principal é o dedo: `matchMedia("(pointer: coarse)")`;
//   2. o aparelho não tem hover (não há mouse/trackpad): `matchMedia("(hover: none)")`;
//   3. o MENOR lado da tela (`screen.width` e `screen.height`, px CSS) é menor que `CELULAR_LADO_MENOR_PX` (600).
// Por quê as três: no Chrome/Edge `screen.width/height` são px CSS e CAEM com o zoom do navegador e com a escala do sistema (um notebook 1366×768 a 150 % vira 911×512, menor lado 512 < 600). Só a tela, portanto, bloquearia um computador.
// O computador (mouse ou trackpad: ponteiro fino ou com hover) NUNCA é bloqueado, em qualquer zoom ou escala. O celular, em pé ou deitado, continua bloqueado (o menor lado não muda ao girar); o tablet (menor lado ≥ 600, ex.: 744 px do iPad mini) abre.
// `matchMedia` ausente ou que falha (teste sem navegador, navegador antigo) vale "não é celular": a tela abre normal. NÃO usa a largura da janela (esse é o `useIsMobile`, que as outras telas usam para o layout e que não muda).
// O valor sai SÍNCRONO a cada desenho, sem estado e sem ouvinte: ponteiro, hover e o menor lado do aparelho não mudam ao girar nem ao redimensionar a janela. `screen` ausente ou sem sentido (zero, NaN) vale "não é celular".

/** O menor lado da tela (px CSS) abaixo do qual um aparelho de toque, sem hover, é celular. */
export const CELULAR_LADO_MENOR_PX = 600;

/** A tela com este tamanho é de celular? Só a medida: `null`/`undefined` ou medida sem sentido = não (a tela abre normal). */
export function ehCelularPelaTela(tela: { width?: unknown; height?: unknown } | null | undefined): boolean {
  const w = tela?.width, h = tela?.height;
  if (typeof w !== "number" || typeof h !== "number" || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
  return Math.min(w, h) < CELULAR_LADO_MENOR_PX;
}

/** A consulta de mídia vale? `matchMedia` ausente, que lança ou que devolve outra coisa = não (nunca bloqueia por engano). */
function consultaVale(perguntar: ((q: string) => { matches?: unknown } | null | undefined) | null | undefined, consulta: string): boolean {
  if (typeof perguntar !== "function") return false;
  try { return perguntar(consulta)?.matches === true; } catch { return false; }
}

/** O aparelho é celular? Ponteiro de toque E sem hover E menor lado da tela < 600 px. Qualquer uma das três falhando (ou `matchMedia` ausente) = não é celular. */
export function ehCelularPeloAparelho(
  tela: { width?: unknown; height?: unknown } | null | undefined,
  perguntar: ((q: string) => { matches?: unknown } | null | undefined) | null | undefined,
): boolean {
  return consultaVale(perguntar, "(pointer: coarse)") && consultaVale(perguntar, "(hover: none)") && ehCelularPelaTela(tela);
}

/** `true` quando o aparelho é um celular (toque, sem hover e menor lado da tela < 600 px), qualquer que seja a largura da janela, o zoom ou a escala do sistema. */
export function useEhCelular(): boolean {
  if (typeof window === "undefined") return false;
  const mm = typeof window.matchMedia === "function" ? (q: string) => window.matchMedia(q) : null;
  return ehCelularPeloAparelho(window.screen, mm);
}
