// Mural — as FOTOS DE REFERÊNCIA no topo de cada painel de subcoleção (desenho § 5.4). Nesta parte só as AUTOMÁTICAS: `fotos_referencia` dos cards do painel, sem
// repetir o mesmo arquivo, cada uma com o selo "do card REF X" (só saem tirando do próprio card). As subidas no Mural entram na Parte 2.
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

export function MuralReferencias({ referencias }: { referencias: readonly ReferenciaDoPainel[] }) {
  if (referencias.length === 0) {
    return <p className="rounded bg-muted/50 px-2 py-3 text-center text-xs text-muted-foreground">Sem fotos de referência nos cards desta subcoleção.</p>;
  }
  return (
    <div data-mural-referencias className="grid gap-1" style={{ gridTemplateColumns: `repeat(${colunasDaGrade(referencias.length)}, minmax(0, 1fr))` }}>
      {referencias.map((r) => {
        const selo = r.ref ? `do card REF ${r.ref}` : "do card sem REF";
        return (
          <figure key={r.path} data-mural-referencia={r.path} className="relative m-0 h-24 overflow-hidden rounded bg-muted">
            <MuralFoto fonte={r.path} alt={`Foto de referência ${selo}`} />
            <figcaption className="absolute inset-x-0 bottom-0 truncate bg-background/85 px-1 text-[11px] leading-tight text-foreground">{selo}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
