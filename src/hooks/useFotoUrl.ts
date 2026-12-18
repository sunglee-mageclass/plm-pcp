import { useSignedUrl } from "@/hooks/useSignedUrl";
import { ehPdfPath, caminhoImagemIrma } from "@/lib/pdf-para-imagem";
import { fonteParaCaminho, type FonteFoto } from "@/lib/foto-principal";

/**
 * A URL assinada da foto que representa o produto/modelo (bucket `modelos`) — o ÚNICO jeito de uma tela mostrar a foto escolhida pela hierarquia (`foto-principal.ts`).
 *  • `fonte` objeto = aplica a hierarquia (modelo > croqui > desenho técnico > referência); string = caminho já escolhido; nulo = sem foto;
 *  • PDF = a IMAGEM-IRMÃ `<pdf>.jpg` (gerada no upload; ver `pdf-para-imagem.ts`). Irmã ausente = `url: null` (o componente mostra o placeholder) — NUNCA cai para a próxima fonte
 *    (o cliente não sabe se a irmã existe sem pedir; cair mudaria a foto por um motivo invisível).
 * `path` = o caminho ESCOLHIDO (o do PDF, não o da irmã); `pdf` = o escolhido é PDF.
 * Uma chamada só de `useSignedUrl`, SEMPRE (regra dos hooks): o ternário fica no ARGUMENTO.
 */
export function useFotoUrl(fonte: FonteFoto): { url: string | null; path: string | null; pdf: boolean } {
  const path = fonteParaCaminho(fonte);
  const pdf = !!path && ehPdfPath(path);
  const url = useSignedUrl(pdf && path ? caminhoImagemIrma(path) : path, "modelos");
  return { url, path, pdf };
}
