// Faixas de retenção dos relatórios salvos: neutra fixa + âmbar (§E de docs/design/ui-padroes.md) quando o expurgo apagou algo.
import { AlertTriangle, Info } from "lucide-react";

export function AvisoRetencao({ apagados }: { apagados: number }) {
  return (
    <div className="space-y-2">
      <p className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>Relatórios sem uso há 6 meses são apagados automaticamente.</span>
      </p>
      {apagados > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{apagados} relatório(s) apagado(s) por 6 meses sem abrir.</span>
        </div>
      )}
    </div>
  );
}
