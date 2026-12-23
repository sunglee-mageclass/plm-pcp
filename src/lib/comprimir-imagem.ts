// Compressão/redimensionamento de imagem no NAVEGADOR, sem dependência nova (canvas nativo).
// Uso: foto por variante (cor) do Armário — qualidade BAIXA aceita (vitrine), então reduz o maior
// lado para `maxLado` px e recomprime em JPEG. TOLERANTE: qualquer falha (não é imagem, sem canvas,
// toBlob null, arquivo maior depois de comprimir) devolve o arquivo ORIGINAL — nunca lança.
//
// Puro o suficiente para teste: em ambiente sem `createImageBitmap`/`document.createElement('canvas')`
// (Node/Vitest) ou com File que não é imagem, retorna o próprio arquivo na hora.

export interface ComprimirOpcoes {
  /** Maior lado da imagem resultante, em px (default 800). */
  maxLado?: number;
  /** Qualidade JPEG 0..1 (default 0.7). */
  qualidade?: number;
  /** Tipo de saída (default "image/jpeg"). */
  tipo?: string;
  /**
   * Se o navegador não codifica `tipo` (o `blob.type` volta diferente; ex.: canvas sem WebP devolve PNG), codifica de novo NESTE tipo (uma 2ª codificação só).
   * `blob.type` vazio conta como `tipo` (não refaz). Sem ele, fica o que voltou (como sempre foi).
   */
  tipoReserva?: string;
}

const PADRAO = { maxLado: 800, qualidade: 0.7, tipo: "image/jpeg" } as const;

/** true se o File aparenta ser uma imagem rasterizável (exclui SVG/vazios). */
export function ehImagemComprimivel(file: File): boolean {
  return (
    !!file &&
    typeof file.type === "string" &&
    file.type.startsWith("image/") &&
    file.type !== "image/svg+xml" &&
    file.size > 0
  );
}

const EXTENSAO_DO_TIPO: Readonly<Record<string, string>> = { "image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png" };

/** Troca a extensão do nome pela do tipo da saída (jpeg → .jpg, webp → .webp, png → .png; mantém o resto do nome). Tipo que não é um destes: o nome fica como está. */
export function nomeParaTipo(nome: string, tipo: string): string {
  const extensao = EXTENSAO_DO_TIPO[tipo];
  if (!extensao) return nome;
  const base = nome.replace(/\.[^./\\]+$/, "");
  return `${base || "foto"}${extensao}`;
}

/**
 * Recebe um File de imagem e devolve uma versão redimensionada + recomprimida (ou o próprio
 * arquivo, se não der para comprimir). NUNCA rejeita — erros viram o original.
 */
export async function comprimirImagem(file: File, opcoes: ComprimirOpcoes = {}): Promise<File> {
  const { maxLado, qualidade, tipo } = { ...PADRAO, ...opcoes };
  const tipoReserva = opcoes.tipoReserva;

  // Guardas de ambiente/entrada: sem canvas nativo ou não é imagem → devolve o original.
  if (!ehImagemComprimivel(file)) return file;
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return file;

  try {
    const bitmap = await createImageBitmap(file);
    const { width: w0, height: h0 } = bitmap;
    if (!w0 || !h0) {
      bitmap.close?.();
      return file;
    }

    const escala = Math.min(1, maxLado / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * escala));
    const h = Math.max(1, Math.round(h0 * escala));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();

    const codificar = (tipoSaida: string): Promise<Blob | null> => new Promise((resolve) => {
      if (typeof canvas.toBlob !== "function") {
        resolve(null);
        return;
      }
      canvas.toBlob((b) => resolve(b), tipoSaida, qualidade);
    });
    let blob = await codificar(tipo);
    if (!blob || blob.size === 0) return file;
    let tipoFinal = blob.type || tipo;

    // O navegador não codificou `tipo` (o canvas sem WebP devolve PNG): UMA 2ª codificação, no tipo de reserva. Falhou também = o original.
    if (tipoReserva && tipoReserva !== tipo && tipoFinal !== tipo) {
      blob = await codificar(tipoReserva);
      if (!blob || blob.size === 0) return file;
      tipoFinal = blob.type || tipoReserva;
    }

    // Se comprimir NÃO reduziu (ex.: imagem já menor que maxLado e muito otimizada), fica com o menor.
    if (blob.size >= file.size) return file;

    return new File([blob], nomeParaTipo(file.name, tipoFinal), { type: tipoFinal, lastModified: Date.now() });
  } catch {
    return file; // qualquer falha: usa o original
  }
}
