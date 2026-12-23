// Uma linha da lista da Auditoria = UMA gravação (um grupo): o verbo, o produto/registro, quem, quando (no fuso da loja), quantas alterações e a área.
// Clicar (ou Enter/Espaço no botão) abre o detalhe. O resto da regra de texto mora em `@/lib/auditoria/agrupar`.
import { useId, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { fmtDataHoraFuso, nomeDaEntidade } from "@/lib/audit-legivel";
import { resumoDoGrupo, rotuloPessoa, tituloDoGrupo } from "@/lib/auditoria/agrupar";
import { rotuloArea } from "@/lib/auditoria/areas";
import type { FiltrosTela } from "@/lib/auditoria/filtros";
import type { GrupoAuditoria } from "@/lib/auditoria/leitor";
import { tomDoVerbo } from "@/lib/auditoria/verbos";
import { AuditoriaDetalhe } from "@/components/auditoria/AuditoriaDetalhe";

/** O nome do produto/registro da gravação; sem nome, a entidade da 1ª linha ("Modelo"; as ações do Mural saem com o nome da ação, pela tabela); sem nada, um texto neutro. */
function nomeDoRegistro(g: GrupoAuditoria): string {
  const l = g.linhas[0];
  return g.rotulo?.trim() || nomeDaEntidade(l?.entidade?.trim(), l?.tabela) || "Registro sem nome";
}

export function AuditoriaGrupo({ grupo, fuso, mostrarLoja, nomesExtras, onFiltrar }: {
  grupo: GrupoAuditoria;
  fuso: string;
  /** o super admin vê de qual loja é cada gravação */
  mostrarLoja: boolean;
  nomesExtras?: Record<string, string>;
  onFiltrar: (parcial: Partial<FiltrosTela>) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const detalheId = useId();
  const Seta = aberto ? ChevronDown : ChevronRight;
  const quando = fmtDataHoraFuso(grupo.quando ?? "", fuso);
  const area = rotuloArea(grupo.area);
  return (
    <Card data-testid="auditoria-grupo" className="overflow-hidden">
      <button
        type="button"
        aria-expanded={aberto}
        aria-controls={detalheId}
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-start gap-3 p-3 text-left hover:bg-accent/50 max-md:min-h-11"
      >
        <StatusBadge tone={tomDoVerbo(grupo.verbo)} className="mt-0.5 shrink-0">{tituloDoGrupo(grupo)}</StatusBadge>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="line-clamp-2 block text-sm font-medium break-words">{nomeDoRegistro(grupo)}</span>
          <span className="block text-xs text-muted-foreground">
            {rotuloPessoa(grupo)}{quando ? ` · ${quando}` : ""} · {resumoDoGrupo(grupo)}
          </span>
          <span className="block text-xs text-muted-foreground">
            {area}{mostrarLoja && grupo.lojaNome ? ` · ${grupo.lojaNome}` : ""}
          </span>
        </span>
        <Seta className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <div id={detalheId}>{aberto && <AuditoriaDetalhe grupo={grupo} fuso={fuso} nomesExtras={nomesExtras} onFiltrar={onFiltrar} />}</div>
    </Card>
  );
}
