import { ImageIcon } from "lucide-react";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { ImagePreview } from "@/components/shared/ImagePreview";
import type { FonteFoto } from "@/lib/foto-principal";

/** Miniatura da foto do modelo (bucket "modelos"); ícone se não houver.
 *  `path` = `FonteFoto`: string = caminho JÁ escolhido (como sempre); objeto = as 4 colunas, e a hierarquia da fonte única (`foto-principal.ts`) escolhe. PDF = a imagem-irmã
 *  `<pdf>.jpg` (irmã ausente = ícone; antes o <img> quebrava com o PDF).
 *  `zoom` (item 12): clicar na foto abre o lightbox (ImagePreview faz stopPropagation, então NÃO
 *  dispara o clique do card ancestral). Mesmo padrão do CardCover do Desenvolvimento. */
export function ModeloThumb({ path, className = "h-7 w-7", zoom = false, alt = "" }: { path?: FonteFoto; className?: string; zoom?: boolean; alt?: string }) {
  const { url } = useFotoUrl(path);
  const box = `flex shrink-0 items-center justify-center overflow-hidden rounded bg-muted ${className}`;
  if (!url) return <div className={box}><ImageIcon className="h-1/2 w-1/2 text-muted-foreground" /></div>;
  const img = <img src={url} alt={alt} draggable={false} className="h-full w-full object-cover" />;
  if (!zoom) return <div className={box}>{img}</div>;
  return (
    <ImagePreview src={url} alt={alt} className={box}>
      {img}
    </ImagePreview>
  );
}
