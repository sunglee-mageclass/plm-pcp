// Mural — as FOTOS DE REFERÊNCIA no topo de cada painel de subcoleção (desenho § 5.4). Nesta parte só as AUTOMÁTICAS: `fotos_referencia` dos cards do painel, sem
// repetir o mesmo arquivo (só saem tirando do próprio card). As subidas no Mural entram na Parte 2.
// A área tem ALTURA FIXA (12rem, igual em todo painel): a grade se ajusta à quantidade (colunas = `colunasDaGrade`, linhas = ceil(n / colunas)) e cada foto ocupa a célula
// (recorte central). Muitas fotos = fotos menores; a área nunca cresce nem rola. Sem legenda: "do card REF X" fica no `title` (passar o mouse) e no `alt`.
import { MuralFoto } from "@/components/mural/MuralFoto";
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

export function MuralReferencias({ referencias }: { referencias: readonly ReferenciaDoPainel[] }) {
  if (referencias.length === 0) {
    return (
      <p className={`flex ${ALTURA_DA_AREA} shrink-0 items-center justify-center rounded bg-muted/50 px-2 text-center text-xs text-muted-foreground`}>
        Sem fotos de referência nos cards desta subcoleção.
      </p>
    );
  }
  const colunas = colunasDaGrade(referencias.length);
  const linhas = linhasDaGrade(referencias.length);
  return (
    <div
      data-mural-referencias
      className={`grid ${ALTURA_DA_AREA} shrink-0 gap-1`}
      style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${linhas}, minmax(0, 1fr))` }}
    >
      {referencias.map((r) => {
        const selo = r.ref ? `do card REF ${r.ref}` : "do card sem REF";
        return (
          <figure key={r.path} data-mural-referencia={r.path} title={selo} className="relative m-0 h-full min-h-0 overflow-hidden rounded bg-muted">
            <MuralFoto fonte={r.path} alt={`Foto de referência ${selo}`} />
          </figure>
        );
      })}
    </div>
  );
}
