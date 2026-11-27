// Coluna "Identificação" da tabela de análise da Importação (spec §4.5): selo do estado (Novo / Já existe / Conflito /
// Parecido + "Duplicado na planilha"), tooltip "casou por … com …", "N linhas juntadas", o motivo da pendência e os
// BOTÕES DE DECISÃO. Cada clique chama `aplicarDecisao` e devolve o patch completo à entidade — o padrão já vem da análise.
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { InfoHover } from "@/components/shared/InfoHover";
import { cn } from "@/lib/utils";
import { aplicarDecisao } from "@/lib/import/decisao";
import {
  decisaoDoClique,
  linhasTooltip,
  opcoesDecisao,
  ROTULO_DUPLICADO,
  seloDe,
  TEXTO_RENOMEIE,
  type OpcaoDecisao,
} from "@/lib/import/identificacao-ui";
import type { EntidadeAgregada, EntityImportDescriptor } from "@/lib/import/types";

type Props = {
  ent: EntidadeAgregada;
  descriptor: Pick<EntityImportDescriptor, "criarNovo">;
  onPatch: (chave: string, patch: Partial<EntidadeAgregada>) => void;
};

export function IdentificacaoCelula({ ent, descriptor, onPatch }: Props) {
  const selo = seloDe(ent);
  const tooltip = linhasTooltip(ent);
  const { opcoes, avisoRenomeie } = opcoesDecisao(ent, descriptor);
  const pendencia = ent.decisao?.tipo === "pendente" ? ent.decisao.motivo : null;

  const decidir = (o: OpcaoDecisao) => onPatch(ent.chave, aplicarDecisao(ent, decisaoDoClique(ent, o)));

  return (
    <div className="flex w-[236px] flex-col gap-1.5 whitespace-normal" data-identificacao={selo.estado} data-ent={ent.chave}>
      <div className="flex flex-wrap items-center gap-1">
        <StatusBadge tone={selo.tom}>{selo.rotulo}</StatusBadge>
        {ent.duplicadoNaPlanilha && <StatusBadge tone="danger">{ROTULO_DUPLICADO}</StatusBadge>}
        {tooltip.length > 0 && (
          <InfoHover ariaLabel="Por que foi identificado assim">
            {tooltip.map((l, i) => <p key={i}>{l}</p>)}
          </InfoHover>
        )}
      </div>
      {(ent.linhasJuntadas ?? 0) > 1 && (
        <span className="text-[11px] text-muted-foreground">{ent.linhasJuntadas} linhas juntadas</span>
      )}
      {pendencia && <span className="text-[11px] font-medium text-destructive" data-pendencia>{pendencia}</span>}
      <div className="flex flex-col gap-1" role="group" aria-label="Decisão">
        {opcoes.map((o) => (
          <Button
            key={o.id}
            type="button"
            size="sm"
            variant={o.ativa ? (o.tipo === "pular" ? "secondary" : "default") : "outline"}
            aria-pressed={o.ativa}
            data-decisao={o.id}
            className={cn("h-auto min-h-[30px] justify-start whitespace-normal py-1 text-left text-[11px] leading-tight", o.ativa && o.tipo === "pular" && "ring-1 ring-border")}
            onClick={() => decidir(o)}
          >
            {o.rotulo}
          </Button>
        ))}
      </div>
      {avisoRenomeie && <span className="text-[11px] text-muted-foreground">{TEXTO_RENOMEIE}</span>}
    </div>
  );
}
