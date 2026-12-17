// Somente leitura que NAVEGA (C-056 / C-057, Deploy A, dez/2026).
//
// O problema: um `<fieldset disabled>` desabilita TODO `<button>`/`<input>` descendente — também o que só NAVEGA (abrir/fechar seção, Voltar, "Tentar de novo",
// o menu ⋯ com Histórico). E um `<fieldset disabled={false}>` aninhado NÃO reabilita nada: o controle fica desabilitado se QUALQUER fieldset ancestral estiver
// desabilitado (só escapa quem está no 1º `<legend>` ou fora dele). Quem só VÊ o card ficava com o Sheet inteiro "morto": sem abrir a seção "9. Grade" (e o "Confirmado por …"),
// sem Voltar (no celular o × some: era preso no card), sem o ⋯. As duas únicas saídas, que este arquivo oferece:
//   1. `SheetContentNavegavel` — o `fieldset` do `SheetContent` (`ui/sheet.tsx`) NÃO cobre mais o Sheet inteiro; a trava de leitura vive nos fieldsets de DENTRO
//      (por seção/grupo), que o Sheet escolhe. O valor de `somenteLeitura` segue valendo (via `ReadOnlyScope`) para o que abre por cima (AlertDialog/Dialog/Select…).
//   2. `BotaoNavegacao` — o controle que precisa continuar vivo DENTRO de um grupo travado (o cabeçalho do acordeão) NÃO é um `<button>`: é `div role="button"`
//      (nenhum fieldset o desabilita) com Enter/Espaço e `pointer-events-auto` (volta a receber o mouse sob um ancestral `pointer-events-none`, o do perfil "só Peça Teste").
// Regra: esses dois só para NAVEGAÇÃO/LEITURA. Campo, Salvar e qualquer ação de escrita continuam `<button>`/`<input>` dentro do fieldset travado — nunca viram `BotaoNavegacao`.
import * as React from "react";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { SheetContent } from "@/components/ui/sheet";
import { onKeyToggle } from "@/lib/selecao-texto";
import { cn } from "@/lib/utils";

type BotaoNavegacaoProps = Omit<React.HTMLAttributes<HTMLDivElement>, "role" | "onClick" | "onKeyDown"> & {
  /** O que o clique (mouse/toque) e o Enter/Espaço fazem — sem argumentos. */
  onAtivar: () => void;
  /** Desabilitado por OUTRO motivo (não pela trava de leitura): ignora clique/teclas e sai da ordem de tabulação. */
  desabilitado?: boolean;
};

export const BotaoNavegacao = React.forwardRef<HTMLDivElement, BotaoNavegacaoProps>(
  ({ onAtivar, desabilitado = false, className, children, ...resto }, ref) => (
    <div
      ref={ref}
      role="button"
      tabIndex={desabilitado ? -1 : 0}
      aria-disabled={desabilitado || undefined}
      onClick={desabilitado ? undefined : () => onAtivar()}
      onKeyDown={desabilitado ? undefined : onKeyToggle(onAtivar)}
      className={cn("pointer-events-auto", desabilitado ? "cursor-not-allowed" : "cursor-pointer", className)}
      {...resto}
    >
      {children}
    </div>
  ),
);
BotaoNavegacao.displayName = "BotaoNavegacao";

type SheetContentNavegavelProps = React.ComponentPropsWithoutRef<typeof SheetContent> & {
  /** A trava de leitura do CONTEÚDO (o que `useReadOnly()` devolve lá dentro: AlertDialog/Dialog/Select…). Os fieldsets de dentro decidem o resto. */
  somenteLeitura: boolean;
};

export const SheetContentNavegavel = React.forwardRef<React.ElementRef<typeof SheetContent>, SheetContentNavegavelProps>(
  ({ somenteLeitura, children, ...props }, ref) => (
    // `value={false}` por FORA: o `SheetContent` lê o contexto onde é renderizado, e o fieldset dele não pode cobrir o Sheet inteiro (ver o topo do arquivo).
    <ReadOnlyScope value={false}>
      <SheetContent ref={ref} {...props}>
        {/* por DENTRO, o valor de verdade: o que renderiza dentro (e o que abre por cima) segue lendo "somente leitura" como antes */}
        <ReadOnlyScope value={somenteLeitura}>{children}</ReadOnlyScope>
      </SheetContent>
    </ReadOnlyScope>
  ),
);
SheetContentNavegavel.displayName = "SheetContentNavegavel";
