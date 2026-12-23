// Mural — as FOTOS DE REFERÊNCIA no topo de cada painel de subcoleção (desenho § 5.4). Vêm de DUAS fontes, já juntadas e ordenadas por `ordenarReferencias` (`@/lib/mural/referencias`): as `fotos_referencia` dos cards do painel
// (sem repetir o mesmo arquivo) e as SUBIDAS no Mural; só as VISÍVEIS chegam aqui (as escondidas só aparecem na janela). Esta área só DESENHA; quem decide o que mostrar é `MuralPainel`.
// A área tem ALTURA FIXA (12rem, igual em todo painel). Cada foto é uma célula EM PÉ (largura = 0,75 × altura, proporção 3:4) de tamanho fixo, alinhada à esquerda: ela
// NUNCA estica com a largura do painel (a sobra fica vazia à direita) e a foto a preenche recortando o centro (`object-cover`). Quantas linhas cabem é de
// `gradeDasReferencias`: poucas fotos = grandes, muitas = pequenas; a área nunca cresce nem rola. Sem legenda: "do card REF X" / "subida por <nome>" fica no `title` (passar o mouse) e no `alt`.
// ABRIR A JANELA (Task 12B): a área INTEIRA (com ou sem foto) é um `BotaoNavegacao` (`div role="button"`: o leitor também abre e olha; um `<button>` morreria sob a trava de leitura). Arrastar começando aqui move a VISTA (a área NÃO leva
// `data-mural-pega`) e o clique do fim do arrasto é engolido pelo `useVistaQuadro`, então só o clique de verdade abre. Sem `onAbrir` (o quadro solto) a área é só um desenho.
import { MuralFoto } from "@/components/mural/MuralFoto";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";
import type { FotoReferencia } from "@/lib/mural/referencias";
import type { MuralCard } from "@/lib/mural/tipos";

export type ReferenciaDoPainel = { path: string; ref: string | null };

/** As referências dos cards, na ordem dos cards e das fotos; o mesmo arquivo (caminho aparado) só aparece uma vez, com a REF do 1º card que o tem. */
export function referenciasDoPainel(cards: readonly MuralCard[]): ReferenciaDoPainel[] {
  const vistos = new Set<string>();
  const saida: ReferenciaDoPainel[] = [];
  for (const c of cards) {
    for (const bruto of c.fotosReferencia) {
      const path = typeof bruto === "string" ? bruto.trim() : "";
      if (!path || vistos.has(path)) continue;
      vistos.add(path);
      saida.push({ path, ref: c.ref?.trim() || null });
    }
  }
  return saida;
}

/** Colunas da grade de fotos para `n` fotos: a grade "se arruma sozinha" (raiz quadrada, no máximo 6, no mínimo 1). */
export function colunasDaGrade(n: number): number {
  const total = Number.isFinite(n) && n > 0 ? n : 0;
  return Math.min(6, Math.max(1, Math.ceil(Math.sqrt(total))));
}

/** Linhas da grade de fotos para `n` fotos: ceil(n / colunas). Pelo menos 1 (a área sem foto também é uma linha). */
export function linhasDaGrade(n: number): number {
  const total = Number.isFinite(n) && n > 0 ? n : 0;
  return Math.max(1, Math.ceil(total / colunasDaGrade(total)));
}

/** A altura fixa da área de referências (12rem), a mesma com ou sem foto, em todo painel. */
const ALTURA_DA_AREA = "h-48";
const ALTURA_DA_AREA_REM = 12;
/** A largura que a grade pode ocupar (24rem = a largura mínima do painel); passou disso, a grade ganha mais uma linha e as fotos ficam menores. */
const LARGURA_MAXIMA_REM = 24;
/** Foto em pé: largura = 0,75 × altura. */
const PROPORCAO_EM_PE = 0.75;

/**
 * A grade das fotos de referência para `n` fotos: o MENOR número de linhas `r ≥ 1` em que `ceil(n / r)` fotos em pé, cada uma com `alturaRem / r` de altura e
 * `0,75 ×` isso de largura, cabem em `larguraMaxRem`. `ladoRem` é a ALTURA de cada foto (a largura é `ladoRem × 0,75`); as `linhas` somam sempre `alturaRem`.
 * `n` vazio ou sem sentido = uma foto só do tamanho da área.
 */
export function gradeDasReferencias(n: number, alturaRem: number = ALTURA_DA_AREA_REM, larguraMaxRem: number = LARGURA_MAXIMA_REM): { linhas: number; colunas: number; ladoRem: number } {
  const total = Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  if (total === 0) return { linhas: 1, colunas: 1, ladoRem: alturaRem };
  for (let linhas = 1; linhas <= total; linhas++) {
    const colunas = Math.ceil(total / linhas);
    if (colunas * (alturaRem / linhas) * PROPORCAO_EM_PE <= larguraMaxRem + 1e-9) return { linhas, colunas, ladoRem: alturaRem / linhas };
  }
  return { linhas: total, colunas: 1, ladoRem: alturaRem / total }; // (só com parâmetros absurdos: uma foto por linha)
}

/** Medida em rem para o estilo, sem ruído de ponto flutuante (`2.4 × 0.75` dá `1.7999999999999998`). */
const rem = (n: number) => `${Math.round(n * 10_000) / 10_000}rem`;

/** De onde a foto veio, em palavras (o `title` e o `alt` da foto, e a legenda da janela): "do card REF 1234", "do card sem REF", "subida por Maria" (ou "subida no Mural", sem nome). */
export function seloDaFoto(f: Pick<FotoReferencia, "origem" | "ref" | "enviadoPorNome">): string {
  if (f.origem === "card") return f.ref ? `do card REF ${f.ref}` : "do card sem REF";
  return f.enviadoPorNome ? `subida por ${f.enviadoPorNome}` : "subida no Mural";
}

const FOCO_DA_AREA = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function MuralReferencias({ fotos, onAbrir, nomePainel }: { fotos: readonly FotoReferencia[]; onAbrir?: () => void; nomePainel?: string }) {
  const rotulo = `Fotos de referência${nomePainel ? ` de ${nomePainel}` : ""}: abrir`;
  if (fotos.length === 0) {
    const vazio = (
      <p className={`flex ${ALTURA_DA_AREA} shrink-0 items-center justify-center rounded bg-muted/50 px-2 text-center text-xs text-muted-foreground`}>
        Sem fotos de referência neste painel.
      </p>
    );
    return onAbrir
      ? <BotaoNavegacao data-mural-referencias aria-label={rotulo} onAtivar={onAbrir} className={`block ${FOCO_DA_AREA}`}>{vazio}</BotaoNavegacao>
      : <div data-mural-referencias>{vazio}</div>;
  }
  const { colunas, ladoRem } = gradeDasReferencias(fotos.length);
  const estilo = { gridTemplateColumns: `repeat(${colunas}, ${rem(ladoRem * PROPORCAO_EM_PE)})`, gridAutoRows: rem(ladoRem) };
  const classe = `grid ${ALTURA_DA_AREA} shrink-0 content-start justify-start`;
  const figuras = fotos.map((f) => {
    const selo = seloDaFoto(f);
    return (
      <figure key={f.path} data-mural-referencia={f.path} title={selo} className="relative m-0 h-full min-h-0 w-full min-w-0 overflow-hidden rounded bg-muted border-2 border-card">
        <MuralFoto fonte={f.path} alt={`Foto de referência ${selo}`} rotulo={f.ref} />
      </figure>
    );
  });
  return onAbrir
    ? <BotaoNavegacao data-mural-referencias aria-label={rotulo} onAtivar={onAbrir} className={`${classe} ${FOCO_DA_AREA}`} style={estilo}>{figuras}</BotaoNavegacao>
    : <div data-mural-referencias className={classe} style={estilo}>{figuras}</div>;
}
