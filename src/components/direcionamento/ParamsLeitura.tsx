// Reforma do Direcionamento — T5: parâmetros da LEITURA da proporção (parte A do motor: algoritmo fixo, só estes 3 números ajustáveis).
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { LEITURA_PADRAO, type ParamsLeitura as Leitura } from "@/lib/direcionamento/tipos";
import { NumField } from "./RegrasCampos";

export function ParamsLeitura({
  value,
  onChange,
  podeEditar,
}: {
  value: Leitura;
  onChange: (l: Leitura) => void;
  podeEditar: boolean;
}) {
  const dis = !podeEditar;
  return (
    <div className="space-y-3" data-testid="params-leitura">
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label className="text-sm">Margem por tamanho (± peças)</Label>
          <NumField
            value={value.margem}
            max={50}
            disabled={dis}
            aria-label="Margem por tamanho"
            data-testid="leitura-margem"
            onChange={(n) => onChange({ ...value, margem: n })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-sm">Limiar do aviso "fora do padrão" (0 a 1)</Label>
          <NumField
            value={value.limiar}
            max={1}
            integer={false}
            disabled={dis}
            aria-label="Limiar de erro"
            data-testid="leitura-limiar"
            onChange={(n) => onChange({ ...value, limiar: n })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={value.opcao4x}
            disabled={dis}
            aria-label="Oferecer a opção 1-1-4-4-1-1"
            data-testid="leitura-opcao4x"
            onCheckedChange={(v) => onChange({ ...value, opcao4x: v })}
          />
          Oferecer a opção 1-1-4-4-1-1
        </label>
        {podeEditar && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange({ ...LEITURA_PADRAO })}
          >
            <RotateCcw /> Voltar ao padrão
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        A leitura acha a proporção da grade recebida (ex.: 1-1-2-2-1-1) aceitando a margem por
        tamanho. Se o erro relativo passar do limiar, a tela avisa e a pessoa escolhe a proporção.
      </p>
    </div>
  );
}
