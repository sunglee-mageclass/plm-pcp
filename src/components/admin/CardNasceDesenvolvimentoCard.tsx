import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InfoHover } from "@/components/shared/InfoHover";
import type { ColunaNasceDev } from "@/lib/card-nasce-dev";

export type CardNasceDesenvolvimentoCardProps = {
  pp: boolean;
  pa: boolean;
  pi: boolean;
  mostrarPa: boolean;
  mostrarPi: boolean;
  colunaPp: string | null;
  colunaComprado: string | null;
  disabled?: boolean;
  onChange: (chave: ColunaNasceDev, valor: boolean) => void;
};

type ItemTipo = {
  chave: ColunaNasceDev;
  sigla: "PP" | "PA" | "PI";
  titulo: string;
  detalhe: string;
  checked: boolean;
  colunaDestino: string | null;
};

export function CardNasceDesenvolvimentoCard({
  pp,
  pa,
  pi,
  mostrarPa,
  mostrarPi,
  colunaPp,
  colunaComprado,
  disabled = false,
  onChange,
}: CardNasceDesenvolvimentoCardProps) {
  const itens: ItemTipo[] = [
    {
      chave: "nasce_dev_pp",
      sigla: "PP",
      titulo: "PP — Produção Própria (card interno)",
      detalhe: "Cards criados no Planejamento, Plan. Tecido, Duplicar, OTB e Importar.",
      checked: pp,
      colunaDestino: colunaPp,
    },
    ...(mostrarPa
      ? [
          {
            chave: "nasce_dev_pa" as const,
            sigla: "PA" as const,
            titulo: "PA — Produto Acabado (revenda)",
            detalhe: "Cards criados a partir de Produto Acabado, Planejamento, Replicar e Importar.",
            checked: pa,
            colunaDestino: colunaComprado,
          },
        ]
      : []),
    ...(mostrarPi
      ? [
          {
            chave: "nasce_dev_pi" as const,
            sigla: "PI" as const,
            titulo: "PI — Produto Importado",
            detalhe: "Cards criados a partir de Produto Importado, Planejamento, Replicar e Importar.",
            checked: pi,
            colunaDestino: colunaComprado,
          },
        ]
      : []),
  ];

  return (
    <Card id="nascer-desenvolvimento-card">
      <CardHeader>
        <div className="flex items-center gap-1.5">
          <CardTitle>Nascer direto no Desenvolvimento</CardTitle>
          <InfoHover ariaLabel="Sobre nascer direto no Desenvolvimento">
            Quando ligado para um tipo, todo card novo daquele tipo já nasce com a Ordem de Criação enviada na 1ª coluna do kanban (exceto se nascer Reprovado). Desligado, o card nasce apenas no Planejamento e aguarda o envio da Ordem de Criação.
          </InfoHover>
        </div>
        <CardDescription>
          Escolha por tipo de produto (PP, PA, PI) se o card recém-criado já deve entrar direto na 1ª coluna do kanban, sem precisar enviar a Ordem de Criação manualmente.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {itens.map((item) => {
          const switchId = `switch-${item.chave}`;
          const textoDestino = item.colunaDestino
            ? `1ª coluna: ${item.colunaDestino}`
            : "1ª coluna do quadro";
          return (
            <div
              key={item.chave}
              data-testid={`linha-${item.chave}`}
              className="flex items-center justify-between gap-3 rounded-md border bg-card p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <Label htmlFor={switchId} className="cursor-pointer text-sm font-medium leading-snug">
                  {item.titulo}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {item.checked ? `Ligado — nasce em "${item.colunaDestino ?? "1ª coluna"}"` : `Desligado — nasce no Planejamento (${textoDestino})`}
                </p>
                <p className="text-xs text-muted-foreground">{item.detalhe}</p>
              </div>
              <Switch
                id={switchId}
                checked={item.checked}
                disabled={disabled}
                aria-label={`${item.titulo} nascer na primeira coluna do kanban`}
                onCheckedChange={(v) => onChange(item.chave, v)}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
