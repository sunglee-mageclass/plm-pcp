import { comprimirImagem } from "@/lib/comprimir-imagem";
import { supabase } from "@/integrations/supabase/client";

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
/** Teto de tempo da conversão: estourou → `null` (o upload do PDF não espera mais). */
const TIMEOUT_CONVERSAO_MS = 15_000;

/**
 * Converte a 1ª página de um PDF em JPG, NO NAVEGADOR (pdf.js via dynamic import → chunk separado).
 * TOLERANTE por contrato: devolve `null` em QUALQUER falha e em ambiente sem DOM/canvas — o upload do
 * PDF nunca pode ser bloqueado por falha de conversão (quem chama decide o que fazer com `null`).
 */
export async function converterPdfEmJpg(pdf: Blob | File): Promise<File | null> {
  // Mesmo guard de comprimir-imagem.ts: sem DOM/canvas nativo não há o que renderizar (antes do timer).
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return null;

  // TIMEOUT: PDF corrompido / worker que não carrega NUNCA pode pendurar o upload do PDF original.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), TIMEOUT_CONVERSAO_MS);
  });
  try {
    return await Promise.race([converterPdfEmJpgSemLimite(pdf), limite]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function converterPdfEmJpgSemLimite(pdf: Blob | File): Promise<File | null> {
  // (o guard de ambiente em runtime já rodou em `converterPdfEmJpg`, que é o único chamador)
  // Guard de BUILD: no bundle do SERVIDOR (SSR/Worker) este código nunca roda (sem DOM), mas sem esta linha o empacotador
  // inclui o pdf.js (~560 KiB gzip) como módulo do Worker e estoura o limite de 3 MiB do plano Free. `import.meta.env.SSR`
  // é trocado por `true` no build do servidor, o que torna os `import()` abaixo inalcançáveis e os tira do pacote.
  if (import.meta.env.SSR) return null;
  try {
    const pdfjs = await import("pdfjs-dist");
    const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

    const dados = new Uint8Array(await pdf.arrayBuffer());
    // Endurecimento (PDF de entrada não é confiável): sem eval, sem fontes via @font-face,
    // sem fetch no worker e com teto de pixels por imagem embutida. `isEvalSupported` não existe
    // mais nos tipos do pdfjs 6 (a opção foi removida junto com o uso de eval) — passado por
    // defesa em profundidade; opção desconhecida é ignorada em runtime.
    const opcoes = {
      data: dados,
      isEvalSupported: false,
      disableFontFace: true,
      useWorkerFetch: false,
      maxImageSize: 16_000_000,
    };
    const tarefa = pdfjs.getDocument(opcoes);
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
      await pagina.render({ canvas, viewport, background: "white" }).promise;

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

type StorageLike = Pick<typeof supabase, "storage">;

/**
 * Chamar LOGO APÓS o upload do PDF original ter dado certo: se `path` é PDF, converte a 1ª página em
 * JPG e sobe a imagem-irmã (`caminhoImagemIrma(path)`, upsert). TOLERANTE: qualquer falha da irmã é
 * engolida — o original já está salvo e a impressão cai no fallback sem a imagem. Não-PDF: no-op.
 */
export async function subirComIrmaSePdf(
  bucket: string,
  path: string,
  file: Blob | File,
  sb: StorageLike = supabase,
): Promise<void> {
  if (!ehPdfPath(path)) return;
  try {
    const jpg = await converterPdfEmJpg(file);
    if (!jpg) return;
    await sb.storage.from(bucket).upload(caminhoImagemIrma(path), jpg, { upsert: true });
  } catch {
    /* irmã é best-effort */
  }
}
