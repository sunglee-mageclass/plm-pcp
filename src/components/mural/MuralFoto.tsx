// Mural — a foto de uma peça (ou de uma foto de referência), com carga PREGUIÇOSA (D5 do plano; desenho § 7) e só quando SERVE (correção 7d).
// 1) Zoom: abaixo de 35% (`MuralFotosLigadasContext`, posto pelo quadro) a foto NÃO é pedida: no lugar fica um bloco do mesmo tamanho com a REF (ou o nome curto, sem REF).
// 2) Proximidade: com as fotos ligadas, só chega ao `useFotoUrl` (que assina a URL no bucket `modelos`) quando um `IntersectionObserver` (margem de 600 px) marca o
//    quadradinho como PERTO da tela; antes disso, um quadro cinza do mesmo tamanho. Uma vez perto, fica (a URL assinada já está em cache no `useSignedUrl`). Sem miniatura.
// 3) Fila: no máximo 12 assinaturas andando ao mesmo tempo no quadro todo (`fila-fotos.ts`); a peça espera a vez antes de chamar o `useFotoUrl` e devolve a vaga
//    quando a URL chega ou quando desmonta (inclusive ao cruzar 35% para baixo).
// A foto é SEMPRE a da hierarquia (`useFotoUrl` ← `fotoPrincipal`): este arquivo nunca escolhe foto; só mostra de onde ela veio (rótulo no canto inferior direito).
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { fonteParaCaminho, type FonteFoto } from "@/lib/foto-principal";
import { filaDeFotos, type FichaDaFila } from "@/lib/mural/fila-fotos";
import { rotuloDaFonteFoto } from "@/lib/mural/formatar";

/** Distância da borda da área visível a partir da qual a foto já é carregada. */
export const MARGEM_FOTO = "600px";

/**
 * A caixa que ROLA/enquadra o quadro, para o `IntersectionObserver` usar como `root`. Com `root` = viewport, um ancestral com `overflow` recorta ANTES e a margem de
 * 600 px não vale nada. `undefined` (sem provedor) = a janela; `null` (provedor ainda sem a caixa montada) = ESPERA, para não observar com a raiz errada.
 */
export const MuralRaizContext = createContext<Element | null | undefined>(undefined);

/**
 * As fotos do quadro estão ligadas neste zoom (`>= 35%`)? O `MuralQuadro` provê um BOOLEANO derivado do zoom: ele só muda ao cruzar o limiar, então só as fotos
 * (consumidoras) redesenham, uma vez, e não a cada passo de zoom nem a cada arrasto. Sem provedor (peça solta, fora do quadro) = ligadas.
 */
export const MuralFotosLigadasContext = createContext<boolean>(true);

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

/** A foto com vaga na fila: só chama o `useFotoUrl` (e portanto só assina) quando chega a vez; a vaga volta quando a URL chega, ao desmontar ou no prazo. */
function FotoNaVez({ fonte, alt, mostrarFonte }: { fonte: FonteFoto; alt: string; mostrarFonte: boolean }) {
  const [vez, setVez] = useState(false);
  const ficha = useRef<FichaDaFila | null>(null);
  useEffect(() => {
    const f = filaDeFotos.entrar(() => setVez(true));
    ficha.current = f;
    // `setVez(false)`: o StrictMode (dev) monta, limpa e monta de novo; sem isto a 2ª montagem herdaria uma "vez" que já foi devolvida
    return () => { f.sair(); ficha.current = null; setVez(false); };
  }, []);
  const { url, path } = useFotoUrl(vez ? fonte : null); // sem a vez, fonte nula = nada é assinado
  useEffect(() => { if (url) ficha.current?.sair(); }, [url]);
  const rotulo = mostrarFonte && fonte && typeof fonte === "object" ? rotuloDaFonteFoto(path, fonte) : null;
  if (!url) return null; // esperando a vez, assinando (ou PDF sem imagem-irmã): fica o quadro cinza do pai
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
export function MuralFoto({ fonte, alt, mostrarFonte = false, rotulo = null }: { fonte: FonteFoto; alt: string; mostrarFonte?: boolean; rotulo?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const raiz = useContext(MuralRaizContext);
  const ligadas = useContext(MuralFotosLigadasContext);
  const semFoto = fonteParaCaminho(fonte) === null;

  // Fotos desligadas (zoom baixo): nem observa a proximidade (o bloco não precisa); ao religar, observa de novo (o `perto` que já valia continua valendo).
  useEffect(() => {
    if (perto || semFoto || !ligadas || raiz === null || !ref.current) return;
    return observarProximidade(raiz ?? null, ref.current, () => setPerto(true));
  }, [perto, semFoto, ligadas, raiz]);

  if (semFoto) {
    return (
      <div data-mural-foto="sem-foto" className="absolute inset-0 grid place-items-center bg-muted text-muted-foreground" title="Sem foto">
        <ImageOff className="h-4 w-4" aria-hidden />
      </div>
    );
  }
  if (!ligadas) {
    return (
      <div data-mural-foto="desligada" className="absolute inset-0 grid place-items-center overflow-hidden bg-muted p-0.5 text-center text-[11px] font-semibold leading-tight text-muted-foreground">
        <span className="line-clamp-3 max-w-full break-words">{rotulo}</span>
      </div>
    );
  }
  return (
    <div ref={ref} data-mural-foto={perto ? "carregada" : "aguardando"} className="absolute inset-0 bg-muted">
      {perto && <FotoNaVez fonte={fonte} alt={alt} mostrarFonte={mostrarFonte} />}
    </div>
  );
}
