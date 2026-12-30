import { useEffect, useState } from "react";
import { ImageIcon } from "lucide-react";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { caminhoImagemIrma, ehPdfPath } from "@/lib/pdf-para-imagem";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import type { FonteFoto } from "@/lib/foto-principal";

/**
 * `compacto` (opt-in; só a linha de 4 campos do CAD por tecido): rótulo SEMPRE em 1 linha (`block truncate` + `title` com o texto inteiro). Em Sheet estreito
 * (~768 px) "Consumo CAD (m)" e "Tamanho da folha (m)" quebravam em 3 linhas e as caixas dessas colunas desciam 24 px em relação às vizinhas. Sem a prop, nada muda.
 */
export function Field({ label, children, compacto }: { label: string; children: React.ReactNode; compacto?: boolean }) {
  return (
    <div className="space-y-1">
      <Label className={compacto ? "block truncate text-xs" : "text-xs"} title={compacto ? label : undefined}>{label}</Label>
      {children}
    </div>
  );
}

/**
 * Foto do modelo NA TELA (cabeçalho da Explosão). `path` = o caminho JÁ escolhido pela hierarquia (`fotoPrincipal`, `src/lib/foto-principal.ts`) ou as 4 colunas do modelo (`FontesFoto`).
 * PDF = a imagem-irmã `<pdf>.jpg` (antes o <img> recebia o PDF cru e quebrava); irmã ausente = o ícone, nunca a próxima fonte. A assinatura/cache é a do `useFotoUrl` (bucket `modelos`).
 */
export function ModeloPhoto({ path, alt, fit = "cover", expandable = false }: { path: FonteFoto; alt?: string; fit?: "cover" | "contain"; expandable?: boolean }) {
  const { url } = useFotoUrl(path);
  if (!url) return <ImageIcon className="h-8 w-8 text-muted-foreground" aria-hidden="true" />;
  const img = (
    <img
      src={url}
      alt={alt ?? "Foto do modelo"}
      className={`h-full w-full ${fit === "contain" ? "object-contain" : "object-cover"}`}
    />
  );
  return expandable ? (
    <ImagePreview src={url} alt={alt ?? "Foto do modelo"} className="h-full w-full">
      {img}
    </ImagePreview>
  ) : (
    img
  );
}

/**
 * Foto do modelo para IMPRESSÃO: <img> que RESPEITA a proporção da imagem
 * enviada (object-contain, sem deformar/quadrar), limitada por maxH/maxW.
 * Usada nas fichas (uma por foto, lado a lado).
 */
export function ModeloPhotoPrint({ path, maxH = 240, maxW = 190 }: { path: string; maxH?: number; maxW?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [pronto, setPronto] = useState(false);
  const pdf = ehPdfPath(path);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setPronto(false);
    // PDF não renderiza no papel: assina a IMAGEM-IRMÃ (`<pdf>.jpg`) em vez do PDF.
    const fonte = pdf ? caminhoImagemIrma(path) : path;
    supabase.storage.from("modelos").createSignedUrl(fonte, 3600).then(({ data }) => {
      if (!alive) return;
      if (data?.signedUrl) setUrl(data.signedUrl);
      setPronto(true);
    });
    return () => { alive = false; };
  }, [path, pdf]);
  if (!url) {
    if (!pdf || !pronto) return null;
    return (
      <div
        style={{
          maxHeight: maxH,
          maxWidth: maxW,
          padding: "8px 10px",
          border: "1px solid #999",
          fontSize: 10,
          lineHeight: 1.3,
        }}
      >
        Foto em PDF — ver no sistema
      </div>
    );
  }
  return (
    <img
      src={url}
      alt="Foto do modelo"
      style={{ maxHeight: maxH, maxWidth: maxW, height: "auto", width: "auto", objectFit: "contain", border: "1px solid #999" }}
    />
  );
}
