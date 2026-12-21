// Mural — a foto de uma peça (ou de uma foto de referência), com carga PREGUIÇOSA (D5 do plano; desenho § 7).
// Só monta o `useFotoUrl` (que assina a URL no bucket `modelos`) quando um `IntersectionObserver` (margem de 600 px) marca o quadradinho como PERTO da tela; antes disso,
// um quadro cinza do mesmo tamanho. Uma vez perto, fica montado (a URL assinada já está em cache no `useSignedUrl`). Sem miniatura reduzida.
// A foto é SEMPRE a da hierarquia (`useFotoUrl` ← `fotoPrincipal`): este arquivo nunca escolhe foto; só mostra de onde ela veio (rótulo no canto inferior direito).
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { fonteParaCaminho, type FonteFoto } from "@/lib/foto-principal";
import { rotuloDaFonteFoto } from "@/lib/mural/formatar";

/** Distância da borda da área visível a partir da qual a foto já é carregada. */
export const MARGEM_FOTO = "600px";

/**
 * A caixa que ROLA/enquadra o quadro, para o `IntersectionObserver` usar como `root`. Com `root` = viewport, um ancestral com `overflow` recorta ANTES e a margem de
 * 600 px não vale nada. `undefined` (sem provedor) = a janela; `null` (provedor ainda sem a caixa montada) = ESPERA, para não observar com a raiz errada.
 */
export const MuralRaizContext = createContext<Element | null | undefined>(undefined);

type Observador = { io: IntersectionObserver; alvos: Map<Element, () => void> };
/** Um observador por raiz (não um por peça: uma coleção tem ~300). */
const observadores = new Map<Element | null, Observador>();

/** Avisa `aoChegar` UMA vez, quando `alvo` chega perto da área visível de `raiz`. Devolve o cancelamento. Sem `IntersectionObserver` (navegador antigo), avisa na hora. */
export function observarProximidade(raiz: Element | null, alvo: Element, aoChegar: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    aoChegar();
    return () => {};
  }
  let obs = observadores.get(raiz);
  if (!obs) {
    const alvos = new Map<Element, () => void>();
    const io = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (!e.isIntersecting) continue;
          const cb = alvos.get(e.target);
          if (!cb) continue;
          alvos.delete(e.target);
          io.unobserve(e.target);
          cb();
        }
      },
      { root: raiz, rootMargin: MARGEM_FOTO },
    );
    obs = { io, alvos };
    observadores.set(raiz, obs);
  }
  obs.alvos.set(alvo, aoChegar);
  obs.io.observe(alvo);
  return () => {
    const o = observadores.get(raiz);
    if (!o) return;
    o.alvos.delete(alvo);
    o.io.unobserve(alvo);
    if (o.alvos.size === 0) {
      o.io.disconnect();
      observadores.delete(raiz);
    }
  };
}

function FotoCarregada({ fonte, alt, mostrarFonte }: { fonte: FonteFoto; alt: string; mostrarFonte: boolean }) {
  const { url, path } = useFotoUrl(fonte);
  const rotulo = mostrarFonte && fonte && typeof fonte === "object" ? rotuloDaFonteFoto(path, fonte) : null;
  if (!url) return null; // assinando (ou PDF sem imagem-irmã): fica o quadro cinza do pai
  return (
    <>
      <img src={url} alt={alt} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
      {rotulo && (
        <span title={`Foto: ${rotulo}`} className="absolute bottom-0.5 right-0.5 max-w-[calc(100%-4px)] truncate rounded bg-background/85 px-1 text-[11px] leading-tight text-muted-foreground">
          {rotulo}
        </span>
      )}
    </>
  );
}

/**
 * Preenche o pai (que dá o tamanho: `relative` + largura/altura ou proporção; o preenchimento é `absolute inset-0` de propósito: `h-full` dentro de caixa só com
 * `aspect-ratio` não resolve em todo navegador). `fonte` objeto = hierarquia das 4 colunas; string = caminho já escolhido (foto de referência);
 * `mostrarFonte` escreve de onde veio a foto (só faz sentido com `fonte` objeto).
 */
export function MuralFoto({ fonte, alt, mostrarFonte = false }: { fonte: FonteFoto; alt: string; mostrarFonte?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const raiz = useContext(MuralRaizContext);
  const semFoto = fonteParaCaminho(fonte) === null;

  useEffect(() => {
    if (perto || semFoto || raiz === null || !ref.current) return;
    return observarProximidade(raiz ?? null, ref.current, () => setPerto(true));
  }, [perto, semFoto, raiz]);

  if (semFoto) {
    return (
      <div data-mural-foto="sem-foto" className="absolute inset-0 grid place-items-center bg-muted text-muted-foreground" title="Sem foto">
        <ImageOff className="h-4 w-4" aria-hidden />
      </div>
    );
  }
  return (
    <div ref={ref} data-mural-foto={perto ? "carregada" : "aguardando"} className="absolute inset-0 bg-muted">
      {perto && <FotoCarregada fonte={fonte} alt={alt} mostrarFonte={mostrarFonte} />}
    </div>
  );
}
