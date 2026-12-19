/**
 * Botões "Usar planejada" dos blocos de Aviamentos e de Insumos da Explosão (loss-geral T15, decisões E2/E3). Mesmo desenho do bloco do TECIDO
 * (`ExplosaoMetragemSection`): "Usar planejada em tudo" no cabeçalho do bloco (outline, ícone Check) e "Usar planejada" na linha (texto pequeno, cor primária).
 * Só aparecem com `editing` (quem monta decide). Preenchem o campo com a quantidade da coluna "Qtd necessária" (COM perda, 2 casas): o campo nunca nasce com ela.
 */
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Cabeçalho do bloco. `disabled` = nenhuma linha tem como receber a planejada (necessária ainda carregando, ou nada conferível). */
export function BotaoUsarPlanejadaTudo({ onClick, disabled, className }: { onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <Button type="button" variant="outline" size="sm" className={cn("shrink-0", className)} onClick={onClick} disabled={disabled}>
      <Check className="h-3.5 w-3.5 mr-1.5" />
      Usar planejada em tudo
    </Button>
  );
}

/** Na linha. `disabled` quando a necessária é desconhecida (BOM carregando) ou a linha não tem onde gravar (grupo sem linha no CAD); `motivo` vira o `title`. */
export function BotaoUsarPlanejadaLinha({ onClick, disabled, motivo }: { onClick: () => void; disabled?: boolean; motivo?: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="text-primary h-7 px-2 text-[11px] shrink-0"
      onClick={onClick}
      disabled={disabled}
      title={disabled ? motivo : undefined}
    >
      Usar planejada
    </Button>
  );
}

/** Classes do campo vazio destacado depois da 1ª tentativa de envio (mesmo âmbar do `PrecoVendaCell`; token `--warning`, igual no tema claro e no escuro). */
export const CAMPO_VAZIO_DESTACADO = "border-warning ring-1 ring-warning bg-warning/10";
