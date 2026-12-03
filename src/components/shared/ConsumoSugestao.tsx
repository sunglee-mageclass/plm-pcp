import { InfoHover } from "@/components/shared/InfoHover";
import { Button } from "@/components/ui/button";
import { fmtNumEdit } from "@/lib/format";

/**
 * Consumo zerado (03/dez, Etapa 2b) — o consumo nasce vazio em cada nível e o planejado do nível de cima vira só uma
 * sugestão: "i" (`InfoHover`, nunca texto fixo embaixo do campo) com "Foi planejado o uso de X <onde>" + o botão
 * "Reutilizar", que preenche o campo (editável). Quem chama decide QUANDO mostrar (`sugestaoConsumo`, lib pura) — aqui só
 * se desenha. `valor` já é o número a sugerir (> 0).
 */
export function ConsumoSugestao({ valor, onde, onReutilizar }: { valor: number; onde: string; onReutilizar: () => void }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1" data-testid="consumo-sugestao">
      <InfoHover ariaLabel="Consumo planejado no nível de cima">
        Foi planejado o uso de {fmtNumEdit(valor)} {onde}
      </InfoHover>
      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onReutilizar}>
        Reutilizar
      </Button>
    </span>
  );
}
