// Lista do relatório final de UM tipo (Tecido/Aviamento/…): uma linha por entidade — criado / complementado (com qual
// item) / não importado (motivo) / recusado (motivo traduzido) — e, dentro dela, as variantes que o servidor recusou.
import { AlertTriangle, CheckCircle2, Image as ImageIcon, MinusCircle, XCircle } from "lucide-react";
import { linhaDoRelatorio, type NaturezaItem } from "@/lib/import/relatorio-ui";
import type { ImportReportItem } from "@/lib/import/types";

const ICONE: Record<NaturezaItem, React.ReactNode> = {
  gravado: <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />,
  foto: <ImageIcon className="h-4 w-4 text-sky-600 shrink-0" />,
  sem_mudanca: <MinusCircle className="h-4 w-4 text-muted-foreground shrink-0" />,
  nao_importado: <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />,
  recusado: <XCircle className="h-4 w-4 text-destructive shrink-0" />,
};

type Props = {
  itens: ImportReportItem[];
  /** "Rótulo (detalhe)" do item do cadastro usado ao complementar. */
  rotuloAlvo?: (item: ImportReportItem, alvoId: string) => string | undefined;
  /** nome da cor/variante `i` da entidade (p/ "variante recusada"). */
  nomeVariante?: (item: ImportReportItem, indice: number) => string | undefined;
};

export function RelatorioImportacao({ itens, rotuloAlvo, nomeVariante }: Props) {
  return (
    <div className="rounded-md border max-h-72 overflow-auto text-sm divide-y">
      {itens.map((it) => {
        const l = linhaDoRelatorio(it, {
          rotuloAlvo: (id) => rotuloAlvo?.(it, id),
          nomeVariante: (i) => nomeVariante?.(it, i),
        });
        return (
          <div key={it.chave} className="p-2" data-relatorio={l.natureza}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {ICONE[l.natureza]}
              <span className="font-medium">{it.nome}</span>
              <span className="text-xs text-muted-foreground">{l.situacao}</span>
              {l.motivo && <span className="text-muted-foreground">— {l.motivo}</span>}
            </div>
            {l.avisoShooting && (
              <p className="mt-1 ml-6 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-500" data-aviso-shooting>
                <AlertTriangle className="h-3 w-3 shrink-0" />{l.avisoShooting}
              </p>
            )}
            {l.shootingCores != null && (
              <p className="mt-1 ml-6 text-xs text-muted-foreground" data-shooting-cores>
                shooting: {l.shootingCores} {l.shootingCores === 1 ? "cor" : "cores"}
              </p>
            )}
            {l.variantesRecusadas.length > 0 && (
              <ul className="mt-1 ml-6 list-disc text-xs text-destructive">
                {l.variantesRecusadas.map((v, i) => <li key={i}>{v}</li>)}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
