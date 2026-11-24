// KPIs do TOTAL GERAL do relatório (linha de nível máximo, `chaves: []`), um card por medida escolhida na geração.
// Sem a linha de total (1 eixo com subtotais desligados) não há total confiável — somar as linhas erraria nas medidas não
// aditivas e nas dimensões 1:N — então não mostra KPIs.
import { MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import { formatarMedida } from "@/lib/relatorio/formatar";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

export function ResultadoKpis({ resultado }: { resultado: ResultadoGerado }) {
  const { dados, config } = resultado;
  const total = dados.linhas.find((l) => l.chaves.length === 0);
  if (!total) return null;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="list" aria-label="Totais do relatório">
      {config.medidas.map((k) => {
        const v = total.m[k];
        return (
          <div key={k} role="listitem" className="min-w-0 rounded-lg border bg-card px-3 py-2.5">
            <div className="truncate text-xs font-medium text-muted-foreground" title={MEDIDA_BY_KEY[k]?.rotulo ?? k}>
              {MEDIDA_BY_KEY[k]?.rotulo ?? k}
            </div>
            <div className="mt-0.5 truncate text-xl font-bold leading-tight tabular-nums" title={formatarMedida(k, v)}>
              {formatarMedida(k, v)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
