// Tabela em ÁRVORE do resultado: 1 coluna por eixo (o rótulo do nó aparece na coluna do SEU nível) + 1 por medida, com % do pai.
// Lê SEMPRE `resultado.config` (a config usada na geração). Desktop = tabela; mobile = lista indentada por nível.
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DIM_BY_KEY, MEDIDA_BY_KEY, type MedidaKey } from "@/lib/relatorio/catalogo";
import { formatarMedida, formatarPctDoPai } from "@/lib/relatorio/formatar";
import type { NoArvore } from "@/lib/relatorio/arvore";
import { MEDIDAS_ADITIVAS } from "@/lib/relatorio/grafico";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

type Ordem = { col: "rotulo" | MedidaKey; desc: boolean } | null;
/** Acima disto a árvore abre recolhida (só 1º nível) — evita montar milhares de linhas de uma vez. */
const LIMITE_ABERTA = 300;

/** % do pai só em medida ADITIVA: "filho ÷ média do pai" (médias, razões, %) não é participação. */
const pctPai = (k: string, no: NoArvore) => (MEDIDAS_ADITIVAS.has(k) ? formatarPctDoPai(no.pctDoPai[k]) : "");

const idDo = (pai: string, n: NoArvore) => `${pai}/${n.chave}`;

function ordenar(nos: NoArvore[], ordem: Ordem): NoArvore[] {
  if (!ordem) return nos;
  const { col, desc } = ordem;
  const dir = desc ? -1 : 1;
  const copia = [...nos].sort((a, b) => {
    if (col === "rotulo") return a.rotulo.localeCompare(b.rotulo, "pt-BR", { numeric: true }) * dir;
    const va = a.m[col], vb = b.m[col];
    if (va == null && vb == null) return 0;
    if (va == null) return 1; // nulos sempre por último
    if (vb == null) return -1;
    return (va - vb) * dir;
  });
  return copia;
}

type Linha = { no: NoArvore; id: string; depth: number };

export function ResultadoArvore({ resultado, nos, isMobile }: { resultado: ResultadoGerado; nos: NoArvore[]; isMobile: boolean }) {
  const { config, dados } = resultado;
  const eixos = config.eixos;
  const medidas = config.medidas;
  const total = dados.linhas.find((l) => l.chaves.length === 0);

  const ids = useMemo(() => {
    const todos: string[] = [];
    const walk = (ns: NoArvore[], pai: string) => ns.forEach((n) => { const id = idDo(pai, n); if (n.filhos.length) { todos.push(id); walk(n.filhos, id); } });
    walk(nos, "");
    return todos;
  }, [nos]);
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set(ids.length <= LIMITE_ABERTA ? ids : []));
  const [ordem, setOrdem] = useState<Ordem>(null);

  const linhas = useMemo(() => {
    const out: Linha[] = [];
    const walk = (ns: NoArvore[], pai: string, depth: number) => {
      for (const n of ordenar(ns, ordem)) {
        const id = idDo(pai, n);
        out.push({ no: n, id, depth });
        if (n.filhos.length && abertos.has(id)) walk(n.filhos, id, depth + 1);
      }
    };
    walk(nos, "", 0);
    return out;
  }, [nos, ordem, abertos]);

  const alternar = (id: string) => setAbertos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const temFilhos = ids.length > 0;
  const clicar = (col: "rotulo" | MedidaKey) =>
    setOrdem((o) => (!o || o.col !== col ? { col, desc: col !== "rotulo" } : o.desc === (col !== "rotulo") ? { col, desc: col === "rotulo" } : null));
  // Toda coluna ordenável mostra uma seta: NEUTRA esmaecida ("clicável") e, na ativa, a seta sólida do sentido.
  const seta = (col: "rotulo" | MedidaKey) =>
    ordem?.col === col
      ? (ordem.desc ? <ArrowDown className="size-3 text-foreground opacity-100" aria-hidden /> : <ArrowUp className="size-3 text-foreground opacity-100" aria-hidden />)
      : <ArrowUpDown className="size-3 text-muted-foreground opacity-40" aria-hidden />;
  const ariaSort = (col: "rotulo" | MedidaKey) => (ordem?.col === col ? (ordem.desc ? "descending" : "ascending") : "none") as "ascending" | "descending" | "none";

  const rotuloEixo = (i: number) => DIM_BY_KEY[eixos[i]]?.rotulo ?? eixos[i];
  const rotuloMed = (k: MedidaKey) => MEDIDA_BY_KEY[k]?.rotulo ?? k;

  const barra = temFilhos && (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button type="button" variant="outline" size="sm" className="max-md:min-h-11" onClick={() => setAbertos(new Set(ids))}>
        <ChevronsUpDown /> Expandir tudo
      </Button>
      <Button type="button" variant="outline" size="sm" className="max-md:min-h-11" onClick={() => setAbertos(new Set())}>
        <ChevronsDownUp /> Recolher tudo
      </Button>
    </div>
  );

  if (nos.length === 0) {
    return <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">Nenhum resultado para os filtros escolhidos.</p>;
  }

  if (isMobile) {
    return (
      <div className="space-y-2">
        {barra}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ordenar por">
          {([["rotulo", rotuloEixo(0)], ...medidas.map((k) => [k, rotuloMed(k)] as const)] as const).map(([col, nome]) => (
            <button key={col} type="button" onClick={() => clicar(col as "rotulo" | MedidaKey)} aria-pressed={ordem?.col === col}
              className={cn("inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs", ordem?.col === col ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>
              {nome} {seta(col as "rotulo" | MedidaKey)}
            </button>
          ))}
        </div>
        <ul className="divide-y rounded-md border">
          {linhas.map(({ no, id, depth }) => {
            const pai = no.filhos.length > 0;
            const aberto = abertos.has(id);
            const Corpo = (
              <>
                <div className="flex items-center gap-1.5">
                  {pai ? (aberto ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />) : <span className="size-4 shrink-0" />}
                  <span className={cn("min-w-0 break-words text-sm", pai && "font-semibold")}>{no.rotulo}</span>
                </div>
                <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 pl-[22px]">
                  {medidas.map((k) => (
                    <div key={k} className="min-w-0">
                      <dt className="truncate text-[11px] text-muted-foreground">{rotuloMed(k)}</dt>
                      <dd className={cn("text-sm tabular-nums", pai && "font-semibold")}>
                        {formatarMedida(k, no.m[k])}
                        {pctPai(k, no) && <span className="ml-1 text-[11px] font-normal text-muted-foreground">({pctPai(k, no)})</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            );
            return (
              <li key={id} style={{ paddingLeft: 8 + depth * 14 }} className="py-2 pr-2">
                {pai ? (
                  <button type="button" className="w-full min-h-11 text-left" aria-expanded={aberto} onClick={() => alternar(id)}>{Corpo}</button>
                ) : Corpo}
              </li>
            );
          })}
          {total && (
            <li className="bg-muted/40 px-2 py-2">
              <div className="text-sm font-bold">Total geral</div>
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
                {medidas.map((k) => (
                  <div key={k} className="min-w-0">
                    <dt className="truncate text-[11px] text-muted-foreground">{rotuloMed(k)}</dt>
                    <dd className="text-sm font-bold tabular-nums">{formatarMedida(k, total.m[k])}</dd>
                  </div>
                ))}
              </dl>
            </li>
          )}
        </ul>
      </div>
    );
  }

  const thBase = "whitespace-nowrap border-b px-3 py-2 text-left text-xs font-semibold text-muted-foreground";
  return (
    <div className="space-y-2">
      {barra}
      <div className="scroll-x-visivel max-h-[70vh] overflow-y-auto rounded-md border">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              {eixos.map((_, i) => (
                <th key={i} scope="col" className={cn(thBase, "min-w-[10rem]")} aria-sort={ariaSort("rotulo")}>
                  <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => clicar("rotulo")}>
                    {rotuloEixo(i)} {seta("rotulo")}
                  </button>
                </th>
              ))}
              {medidas.map((k) => (
                <th key={k} scope="col" className={cn(thBase, "text-right")} aria-sort={ariaSort(k)}>
                  <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => clicar(k)}>
                    {rotuloMed(k)} {seta(k)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ no, id, depth }) => {
              const pai = no.filhos.length > 0;
              const aberto = abertos.has(id);
              return (
                <tr key={id} className={cn("border-b last:border-b-0 hover:bg-muted/30", pai && "bg-muted/20")}>
                  {eixos.map((_, i) => (
                    <td key={i} className="px-3 py-1.5 align-middle">
                      {i === depth && (
                        <span className="inline-flex items-center gap-1">
                          {pai ? (
                            <button type="button" aria-expanded={aberto} aria-label={`${aberto ? "Recolher" : "Expandir"} ${no.rotulo}`}
                              className="rounded p-0.5 hover:bg-muted" onClick={() => alternar(id)}>
                              {aberto ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                            </button>
                          ) : <span className="inline-block size-5" />}
                          <span className={cn(pai && "font-semibold")}>{no.rotulo}</span>
                        </span>
                      )}
                    </td>
                  ))}
                  {medidas.map((k) => {
                    const p = pctPai(k, no);
                    return (
                      <td key={k} className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", pai && "font-semibold")}>
                        {formatarMedida(k, no.m[k])}
                        {p && <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">{p}</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {total && (
            <tfoot className="sticky bottom-0 bg-muted">
              <tr className="border-t font-bold">
                <td className="px-3 py-2" colSpan={Math.max(eixos.length, 1)}>Total geral</td>
                {medidas.map((k) => (
                  <td key={k} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatarMedida(k, total.m[k])}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
