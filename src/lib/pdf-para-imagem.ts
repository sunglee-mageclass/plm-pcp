import { comprimirImagem } from "@/lib/comprimir-imagem";

// Convenção de nome da "imagem-irmã" de um PDF (Frente A — PDF→imagem nos imprimíveis).
// Fonte única para upload, impressão e backfill: a irmã de `<pdfPath>` é `<pdfPath sem query>.jpg`.

/** PDF é detectado SEMPRE pela extensão no path; tolera query string (ex.: `?token=1`). */
export const ehPdfPath = (path: string): boolean => /\.pdf(\?|$)/i.test(path);

/** Path da imagem-irmã: remove a query string ANTES de anexar `.jpg` (a irmã `….pdf.jpg` não é PDF). */
export const caminhoImagemIrma = (pdfPath: string): string => `${pdfPath.split("?")[0]}.jpg`;

/** Maior lado alvo (px) da 1ª página renderizada, antes da recompressão. */
const LADO_ALVO_PX = 1100;
/** Limites de segurança da escala (PDF minúsculo não explode; PDF enorme não estoura o canvas). */
const ESCALA_MIN = 0.5;
const ESCALA_MAX = 4;

/**
 * Converte a 1ª página de um PDF em JPG, NO NAVEGADOR (pdf.js via dynamic import → chunk separado).
 * TOLERANTE por contrato: devolve `null` em QUALQUER falha e em ambiente sem DOM/canvas — o upload do
 * PDF nunca pode ser bloqueado por falha de conversão (quem chama decide o que fazer com `null`).
 */
export async function converterPdfEmJpg(pdf: Blob | File): Promise<File | null> {
  // Mesmo guard de comprimir-imagem.ts: sem DOM/canvas nativo não há o que renderizar.
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return null;

  try {
    const pdfjs = await import("pdfjs-dist");
    const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

    const dados = new Uint8Array(await pdf.arrayBuffer());
    const tarefa = pdfjs.getDocument({ data: dados });
    try {
      const doc = await tarefa.promise;
      const pagina = await doc.getPage(1);
      const base = pagina.getViewport({ scale: 1 });
      const maior = Math.max(base.width, base.height);
      if (!maior) return null;
      const escala = Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, LADO_ALVO_PX / maior));
      const viewport = pagina.getViewport({ scale: escala });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      if (!canvas.getContext("2d")) return null;

      // JPEG não tem alpha: fundo branco evita página "preta" em PDF transparente.
      await pagina.render({ canvas, viewport, background: "#ffffff" }).promise;

      const blob: Blob | null = await new Promise((resolve) => {
        if (typeof canvas.toBlob !== "function") {
          resolve(null);
          return;
        }
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9);
      });
      if (!blob || blob.size === 0) return null;

      const jpg = new File([blob], "pagina.jpg", { type: "image/jpeg" });
      return await comprimirImagem(jpg, { maxLado: 1200, qualidade: 0.8 });
    } finally {
      await tarefa.destroy().catch(() => undefined);
    }
  } catch {
    return null;
  }
}
