import { useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InfoHover } from "@/components/shared/InfoHover";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { descricaoLossPadrao, lossPadraoDeTexto, textoDoLossPadrao } from "@/lib/loss-padrao";

// Card "% Loss padrão" (Config da Loja › Planejamento, loss-geral T8): o % de perda com que a linha NOVA de tecido, aviamento e insumo nasce. Grava no Salvar
// da página (coluna `loss_padrao` de `salvar_config_loja`, compare-and-set por coluna — conflito P0409 e anel de presença como os outros blocos).
// VAZIO ≠ 0: campo vazio = `null` ("sem padrão", a linha nasce com 0); "0" = `0` (padrão zero explícito). Por isso NÃO usa o `NumberInput` (que devolve
// vazio como 0): a regra texto → valor mora em `src/lib/loss-padrao.ts` (puro; trava em 100 e corta em 2 casas, então o usuário nunca chega ao P0001).

export function LossPadraoCard({
  value,
  onChange,
  anelClassName = "",
  disabled = false,
}: {
  /** `null` = loja sem padrão. */
  value: number | null;
  onChange: (next: number | null) => void;
  /** Classe do anel âmbar de conflito P0409 (`anelConflito("cfg:loss_padrao")`). */
  anelClassName?: string;
  disabled?: boolean;
}) {
  const [texto, setTexto] = useState(() => textoDoLossPadrao(value));
  // Valor de fora (conflito resolvido, eco do Realtime, hidratação) entra SEMPRE, mesmo com o campo em foco: senão a pessoa continuaria digitando em cima
  // do número antigo e gravaria por cima do novo sem conflito (a página já adotou o novo como base). O que ela mesma digitou ("5,", "5,0") já vale `value`
  // e fica como está.
  useEffect(() => {
    setTexto((t) => (lossPadraoDeTexto(t).valor === value ? t : textoDoLossPadrao(value)));
  }, [value]);

  return (
    <Card data-colab-path="cfg:loss_padrao" className={anelClassName}>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>% Loss padrão</CardTitle>
          <InfoHover ariaLabel="Sobre o % Loss padrão">
            Toda linha nova de tecido, aviamento e insumo nasce com este valor. O que já existe não muda, e cópias mantêm o % da origem. Vazio = nasce com 0.
          </InfoHover>
          <StatusBadge tone="neutral" className="ml-auto">
            {value === null ? "sem padrão" : `padrão: ${descricaoLossPadrao(value)}`}
          </StatusBadge>
        </div>
        <CardDescription>
          Perda de material que entra na quantidade necessária das linhas criadas daqui para frente. Cada linha continua podendo ter o seu próprio %.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2">
          <Label htmlFor="loss-padrao" className="sr-only">% Loss padrão</Label>
          <Input
            id="loss-padrao"
            aria-label="% Loss padrão"
            className="w-28"
            inputMode="decimal"
            placeholder="sem padrão"
            autoComplete="off"
            disabled={disabled}
            value={texto}
            onBlur={() => setTexto(textoDoLossPadrao(value))}
            onChange={(e) => {
              const r = lossPadraoDeTexto(e.target.value);
              setTexto(r.texto);
              onChange(r.valor);
            }}
          />
          <span className="text-sm text-muted-foreground" aria-hidden="true">%</span>
        </div>
      </CardContent>
    </Card>
  );
}
