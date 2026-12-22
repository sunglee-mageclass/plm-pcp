// É celular? Pelo APARELHO, não pela largura da janela (Task 12R3, rodada 1; decisão do dono: "não deve existir a tela do mural em celular"). O critério é o MENOR lado da tela física (`screen.width` e `screen.height`, px CSS): abaixo de
// `CELULAR_LADO_MENOR_PX` (600) é celular. Assim o celular DEITADO continua celular (o menor lado não muda ao girar), o tablet pequeno em retrato (744 px no iPad mini) abre, e a janela estreita de um computador também abre. Por isso
// NÃO usa `matchMedia` nem a largura da janela (esse é o `useIsMobile`, que as outras telas usam para o layout e que não muda).
// O valor sai SÍNCRONO a cada desenho, sem estado e sem ouvinte: o menor lado da tela do aparelho não muda ao girar nem ao redimensionar a janela. `screen` ausente ou sem sentido (zero, NaN, teste sem navegador) vale "não é celular".

/** O menor lado da tela (px CSS) abaixo do qual o aparelho é celular. */
export const CELULAR_LADO_MENOR_PX = 600;

/** O aparelho com esta tela é celular? `null`/`undefined` ou medida sem sentido = não (a tela abre normal). */
export function ehCelularPelaTela(tela: { width?: unknown; height?: unknown } | null | undefined): boolean {
  const w = tela?.width, h = tela?.height;
  if (typeof w !== "number" || typeof h !== "number" || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
  return Math.min(w, h) < CELULAR_LADO_MENOR_PX;
}

/** `true` quando o aparelho é um celular (o menor lado da tela física é menor que 600 px), qualquer que seja a largura da janela. */
export function useEhCelular(): boolean {
  return ehCelularPelaTela(typeof window === "undefined" ? null : window.screen);
}
