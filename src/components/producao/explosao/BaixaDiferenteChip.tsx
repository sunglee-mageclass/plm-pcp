// Chip "Baixa diferente da metragem" (Deploy B, plano D7) — à parte do `SituacaoChip` (um produto pode estar "Faltou estoque" E com a baixa diferente ao mesmo tempo).
// Usado na lista da Explosão e no cabeçalho do card; quem só LÊ também o vê.
import { AlertTriangle } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ROTULO_BAIXA_DIFERENTE } from "@/lib/explosao";

export function BaixaDiferenteChip({ className }: { className?: string }) {
  return (
    <StatusBadge tone="warning" className={className} data-testid="baixa-diferente-chip" title="A baixa de estoque não bate com a metragem enviada. Reenvie para o PCP para refazer a baixa.">
      <AlertTriangle className="h-3 w-3 mr-1" />
      {ROTULO_BAIXA_DIFERENTE}
    </StatusBadge>
  );
}
