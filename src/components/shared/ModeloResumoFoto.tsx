import { ImageIcon } from "lucide-react";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { fonteDeFontesLegado, type FonteFoto } from "@/lib/foto-principal";

/**
 * Thumbnail da foto do modelo. A hierarquia de capa (modelo → croqui → desenho técnico → referência) mora na FONTE ÚNICA (`src/lib/foto-principal.ts`): o chamador passa as
 * 4 colunas (`fonte={modelo}`) — ou, para PA/PI, o caminho já escolhido por `fontesDeProduto` — e o componente resolve; tela nova NÃO monta a ordem à mão.
 * Lê do bucket `modelos` via `useFotoUrl`; PDF = a imagem-irmã `<pdf>.jpg` (irmã ausente = placeholder, nunca cai para a próxima fonte).
 * Reutilizado nos resumos das telas de produção (Serviços, CQ, Direcionamento, Etapas PL, cabeçalho do Sheet).
 * `zoom` (opt-in): clicar na imagem abre o lightbox (padrão do sistema, mesmo do ModeloThumb —
 * ImagePreview faz stopPropagation, não dispara clique ancestral). Vale também para a irmã de PDF (é um JPG).
 *
 * `fontes` (lista; "a 1ª não vazia") é a prop LEGADA, temporária: some quando a última tela migrar (T5). `fonte` tem precedência.
 */
export function ModeloResumoFoto({
  fonte,
  fontes,
  nome,
  className = "h-16 w-16",
  zoom = false,
}: {
  fonte?: FonteFoto;
  /** @deprecated use `fonte` (as 4 colunas do modelo ou o caminho já escolhido). */
  fontes?: (string | null | undefined)[];
  nome?: string | null;
  className?: string;
  zoom?: boolean;
}) {
  const { url } = useFotoUrl(fonte !== undefined ? fonte : fonteDeFontesLegado(fontes));
  const box = `shrink-0 overflow-hidden rounded-md border bg-muted ${className}`;
  if (!url) {
    return (
      <div className={box}>
        <div className="flex h-full w-full items-center justify-center text-muted-foreground">
          <ImageIcon className="h-5 w-5" />
        </div>
      </div>
    );
  }
  const img = <img src={url} alt={nome ?? "Foto do modelo"} className="h-full w-full object-cover" />;
  if (!zoom) return <div className={box}>{img}</div>;
  return <ImagePreview src={url} alt={nome ?? "Foto do modelo"} className={box}>{img}</ImagePreview>;
}
