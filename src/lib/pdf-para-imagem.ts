// Convenção de nome da "imagem-irmã" de um PDF (Frente A — PDF→imagem nos imprimíveis).
// Fonte única para upload, impressão e backfill: a irmã de `<pdfPath>` é `<pdfPath sem query>.jpg`.

/** PDF é detectado SEMPRE pela extensão no path; tolera query string (ex.: `?token=1`). */
export const ehPdfPath = (path: string): boolean => /\.pdf(\?|$)/i.test(path);

/** Path da imagem-irmã: remove a query string ANTES de anexar `.jpg` (a irmã `….pdf.jpg` não é PDF). */
export const caminhoImagemIrma = (pdfPath: string): string => `${pdfPath.split("?")[0]}.jpg`;
