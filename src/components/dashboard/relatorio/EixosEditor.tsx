// Eixos do relatório: ordem importa (1º = eixo X do gráfico, 2º = "empilhado por"; os demais viram níveis da árvore).
// Chips ordenáveis (subir/descer) e removíveis; adicionar por dropdown agrupado por tipo, só com o que ainda não foi escolhido.
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DIMENSOES, DIM_BY_KEY, type DimKey, type Dimensao } from "@/lib/relatorio/catalogo";
import { MAX_EIXOS } from "@/lib/relatorio/config";

const TIPOS: { tipo: Dimensao["tipo"]; rotulo: string }[] = [
  { tipo: "produto", rotulo: "Produto" },
  { tipo: "material", rotulo: "Material" },
  { tipo: "cor", rotulo: "Cor" },
  { tipo: "tempo", rotulo: "Tempo" },
  { tipo: "processo", rotulo: "Processo" },
];

const DICA_1N = "Um produto pode aparecer em mais de uma linha (ex.: várias cores). As contagens são de produtos distintos.";

export function EixosEditor({ value, onChange }: { value: DimKey[]; onChange: (v: DimKey[]) => void }) {
  const cheio = value.length >= MAX_EIXOS;
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const n = [...value];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  const remover = (k: DimKey) => onChange(value.filter((x) => x !== k));
  const temCard2 = value.some((k) => DIM_BY_KEY[k]?.card === 2);

  return (
    <div className="space-y-3">
      {value.length === 0 ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          Escolha ao menos 1 eixo (o que será agrupado: categoria, coleção, mês…).
        </p>
      ) : (
        <ol className="space-y-1.5">
          {value.map((k, i) => {
            const d = DIM_BY_KEY[k];
            return (
              <li key={k} className="flex items-center gap-1.5 rounded-md border bg-muted/30 py-1 pl-3 pr-1 text-sm">
                <span className="w-5 shrink-0 text-xs font-semibold text-muted-foreground">{i + 1}º</span>
                <span className="min-w-0 flex-1 truncate font-medium">{d?.rotulo ?? k}</span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                  {TIPOS.find((t) => t.tipo === d?.tipo)?.rotulo}
                  {d?.card === 2 ? " · 1:N" : ""}
                </span>
                <Button type="button" variant="ghost" size="iconSm" className="max-md:h-11 max-md:w-11"
                  aria-label={`Subir ${d?.rotulo}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="iconSm" className="max-md:h-11 max-md:w-11"
                  aria-label={`Descer ${d?.rotulo}`} disabled={i === value.length - 1} onClick={() => mover(i, 1)}>
                  <ArrowDown />
                </Button>
                <Button type="button" variant="ghost" size="iconSm" className="max-md:h-11 max-md:w-11"
                  aria-label={`Remover ${d?.rotulo}`} onClick={() => remover(k)}>
                  <X />
                </Button>
              </li>
            );
          })}
        </ol>
      )}

      <Select value="" onValueChange={(v) => !value.includes(v as DimKey) && onChange([...value, v as DimKey])} disabled={cheio}>
        <SelectTrigger className="h-8 max-md:h-11 w-full sm:w-72" aria-label="Adicionar eixo">
          <SelectValue placeholder={cheio ? `Máximo de ${MAX_EIXOS} eixos` : "Adicionar eixo…"} />
        </SelectTrigger>
        <SelectContent>
          {TIPOS.map((t) => {
            const dims = DIMENSOES.filter((d) => d.tipo === t.tipo && !value.includes(d.key));
            if (dims.length === 0) return null;
            return (
              <SelectGroup key={t.tipo}>
                <SelectLabel>{t.rotulo}</SelectLabel>
                {dims.map((d) => (
                  <SelectItem key={d.key} value={d.key}>{d.rotulo}{d.card === 2 ? " (1:N)" : ""}</SelectItem>
                ))}
              </SelectGroup>
            );
          })}
        </SelectContent>
      </Select>

      <p className="text-xs text-muted-foreground">
        Até {MAX_EIXOS} eixos. O 1º é o eixo do gráfico; o 2º vira a divisão do empilhado; os demais abrem a árvore em níveis.
        {temCard2 && <> {DICA_1N}</>}
      </p>
    </div>
  );
}
