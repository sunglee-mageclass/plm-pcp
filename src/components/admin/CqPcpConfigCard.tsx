import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InfoHover } from "@/components/shared/InfoHover";
import type { CqPcpConfig } from "@/lib/cq-pcp";

// Card "CQ do PCP" da Config da Loja (Deploy F, Tarefa 11): 4 interruptores que dizem quais produtos entram na lista PCP › CQ (Medidas da Peça).
// Quem decide é `entraNoCqPcp` (`src/lib/cq-pcp.ts`): o interruptor do tipo (PP/PA/PI) e, para acessório, TAMBÉM o de Acessórios.
// Desligar só tira da LISTA: a medida já gravada fica no banco (o servidor não recusa nem apaga por causa do interruptor).
// O módulo Produção é decidido na página (`configuracoes.tsx`); aqui só PA e PI dependem dos módulos Produto Acabado / Produto Importado.
export type CqPcpConfigCardProps = {
  valor: CqPcpConfig;
  onChange: (k: keyof CqPcpConfig, v: boolean) => void;
  modulos: { produto_acabado: boolean; produto_importado: boolean };
  disabled?: boolean;
};

type Linha = {
  chave: keyof CqPcpConfig;
  titulo: string;
  ligado: string;
  desligado: string;
  /** "i" ao lado do título (informação complementar do campo — `InfoHover`, `ui-edicao.md`). */
  info?: { ariaLabel: string; texto: string };
};

const TEXTO_ACESSORIOS =
  "Um acessório só aparece na lista quando o interruptor de Acessórios E o do tipo do produto (PP, PA ou PI) estão ligados. Com um dos dois desligado, ele fica de fora.";

export function CqPcpConfigCard({ valor, onChange, modulos, disabled = false }: CqPcpConfigCardProps) {
  const linhas: Linha[] = [
    {
      chave: "cq_pcp_pp",
      titulo: "PP — Produção Própria",
      ligado: "Ligado — os produtos que a loja fabrica aparecem na lista",
      desligado: "Desligado — os produtos que a loja fabrica ficam fora da lista",
    },
    ...(modulos.produto_acabado
      ? [
          {
            chave: "cq_pcp_pa" as const,
            titulo: "PA — Produto Acabado",
            ligado: "Ligado — os Produtos Acabados aparecem na lista",
            desligado: "Desligado — os Produtos Acabados ficam fora da lista",
          },
        ]
      : []),
    ...(modulos.produto_importado
      ? [
          {
            chave: "cq_pcp_pi" as const,
            titulo: "PI — Produto Importado",
            ligado: "Ligado — os Produtos Importados aparecem na lista",
            desligado: "Desligado — os Produtos Importados ficam fora da lista",
          },
        ]
      : []),
    {
      chave: "cq_pcp_acessorios",
      titulo: "Acessórios",
      ligado: "Ligado — os acessórios aparecem na lista (junto com o tipo deles)",
      desligado: "Desligado — os acessórios ficam fora da lista",
      info: { ariaLabel: "Sobre Acessórios no CQ do PCP", texto: TEXTO_ACESSORIOS },
    },
  ];

  return (
    <Card id="cq-pcp-card" data-colab-path="cfg:cq_pcp">
      <CardHeader>
        <div className="flex items-center gap-1.5">
          <CardTitle>CQ do PCP</CardTitle>
          <InfoHover ariaLabel="Sobre o CQ do PCP">
            A lista PCP › CQ (Medidas da Peça) mostra o produto depois que a Expedição recebe e libera o CQ dele. Aqui você escolhe quais tipos de produto entram nessa lista. Desligar não apaga nada: as medidas já gravadas continuam guardadas e voltam a aparecer se o interruptor for ligado de novo.
          </InfoHover>
        </div>
        <CardDescription>
          Escolha quais produtos entram na lista do CQ do PCP. Desligar só tira os produtos da lista; não apaga as medidas já gravadas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {linhas.map((l) => {
          const checked = valor[l.chave];
          const switchId = `switch-${l.chave}`;
          return (
            <div
              key={l.chave}
              data-testid={`linha-${l.chave}`}
              className="flex items-center justify-between gap-3 rounded-md border bg-card p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor={switchId} className="cursor-pointer text-sm font-medium leading-snug">
                    {l.titulo}
                  </Label>
                  {l.info && <InfoHover ariaLabel={l.info.ariaLabel}>{l.info.texto}</InfoHover>}
                </div>
                <p className="text-xs text-muted-foreground">{checked ? l.ligado : l.desligado}</p>
              </div>
              <Switch
                id={switchId}
                className="shrink-0"
                checked={checked}
                disabled={disabled}
                aria-label={`${l.titulo} na lista do CQ do PCP`}
                onCheckedChange={(v) => onChange(l.chave, v)}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
