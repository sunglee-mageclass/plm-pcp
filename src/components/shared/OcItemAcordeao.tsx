import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReadOnly } from "@/components/RequirePermission";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";

/**
 * Item de uma OC com VÁRIOS produtos, em acordeão (R13, mockup superfície 3 · "Produtos da OC"). Genérico de propósito: a OC de
 * Produto Acabado (T7) e a de Importado (T8) usam o MESMO — só mudam o `titulo`/`subtitulo`/`selos` e o corpo (`children`).
 *
 * O cabeçalho inteiro é o botão (abre/fecha); o estado `aberto` mora em quem usa (a lista de itens sobrevive ao fechar). O corpo só é
 * montado ABERTO (a OC pode ter muitos produtos × grade; fechado não pesa).
 *
 * Quem só VÊ a página (Debugger 64º, NAV-C2 S1): a janela da OC mora num `<fieldset disabled>` (`ui/sheet.tsx`), que mata todo `<button>` — o leitor não abria o produto e
 * não lia o aviso "Pedido travado…" do corpo. Para ele o cabeçalho é `BotaoNavegacao` (`div role="button"`, nenhum fieldset o desabilita; C-056, `shared/leitura-navegavel.tsx`).
 * Só abre/fecha (leitura). Quem edita segue com o `<button>` de sempre.
 */
export function OcItemAcordeao({
  id, aberto, onToggle, thumb, titulo, subtitulo, selos, children, className, emConflito = false,
}: {
  /** id do DOM do item (âncora/teste). */
  id?: string;
  aberto: boolean;
  onToggle: () => void;
  thumb?: ReactNode;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** Selos de situação à direita do cabeçalho (StatusBadge). */
  selos?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Tem conflito de colaboração neste item: borda de destaque. */
  emConflito?: boolean;
}) {
  const Chevron = aberto ? ChevronDown : ChevronRight;
  const somenteLeitura = useReadOnly();
  const classeCabecalho = "flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted/40 max-md:flex-wrap";
  const cabecalho = (
    <>
      <Chevron className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {thumb}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{titulo}</div>
        {subtitulo && <div className="truncate text-xs text-muted-foreground">{subtitulo}</div>}
      </div>
      {selos && <div className="flex flex-wrap items-center justify-end gap-1 max-md:w-full max-md:justify-start">{selos}</div>}
    </>
  );
  return (
    <div
      id={id}
      className={cn(
        "rounded-lg border bg-card",
        emConflito && "border-[var(--tone-warning-fg)]",
        className,
      )}
    >
      {somenteLeitura ? (
        <BotaoNavegacao aria-expanded={aberto} onAtivar={onToggle} className={classeCabecalho}>{cabecalho}</BotaoNavegacao>
      ) : (
        <button type="button" aria-expanded={aberto} onClick={onToggle} className={classeCabecalho}>{cabecalho}</button>
      )}
      {aberto && <div className="space-y-4 border-t p-3">{children}</div>}
    </div>
  );
}
