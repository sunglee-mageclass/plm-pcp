// Somente leitura que NAVEGA (C-056 / C-057, Deploy A, dez/2026).
//
// O problema: um `<fieldset disabled>` desabilita TODO `<button>`/`<input>` descendente — também o que só NAVEGA (abrir/fechar seção, Voltar, "Tentar de novo",
// o menu ⋯ com Histórico, o "i" que explica um campo, a Ajuda "?"). E um `<fieldset disabled={false}>` aninhado NÃO reabilita nada: o controle fica desabilitado se
// QUALQUER fieldset ancestral estiver desabilitado (só escapa quem está no 1º `<legend>` ou fora dele). Quem só VÊ o card ficava com o Sheet inteiro "morto": sem abrir a
// seção "9. Grade" (e o "Confirmado por …"), sem Voltar (no celular o × some: era preso no card), sem o ⋯. As duas únicas saídas, que este arquivo oferece:
//   1. `SheetContentNavegavel` — o `fieldset` do `SheetContent` (`ui/sheet.tsx`) NÃO cobre mais o Sheet inteiro; a trava de leitura vive nos fieldsets de DENTRO
//      (por seção/grupo), que o Sheet escolhe. O valor de `somenteLeitura` segue valendo (via `ReadOnlyScope`) para o que abre por cima (AlertDialog/Dialog/Select…).
//   2. `BotaoNavegacao` — o controle que precisa continuar vivo DENTRO de um grupo travado (cabeçalho do acordeão, "i", Ajuda, "Tentar de novo") NÃO é um `<button>`: é
//      `div`/`span role="button"` (nenhum fieldset o desabilita) com Enter/Espaço e `pointer-events-auto` (volta a receber o mouse sob um ancestral `pointer-events-none`,
//      o do perfil "só Peça Teste"). `BotaoLeitura` é o mesmo com a cara do `Button` (variant/size) para os "Tentar de novo".
// Regra: esses só para NAVEGAÇÃO/LEITURA (ver, abrir, reler, explicar). Campo, Salvar e qualquer ação de escrita continuam `<button>`/`<input>` dentro do fieldset
// travado — nunca viram `BotaoNavegacao`/`BotaoLeitura`.
import * as React from "react";
import type { VariantProps } from "class-variance-authority";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { buttonVariants } from "@/components/ui/button";
import { SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type BotaoNavegacaoProps = Omit<React.HTMLAttributes<HTMLElement>, "role"> & {
  /** O que o clique (mouse/toque) E o Enter/Espaço fazem — sem argumentos. Alternativa: passar só `onClick` (o teclado então dispara o clique, como o `<button>` nativo). */
  onAtivar?: () => void;
  /** Desabilitado por OUTRO motivo (não pela trava de leitura): ignora clique/teclas e sai da ordem de tabulação. */
  desabilitado?: boolean;
  /** Elemento: `div` (padrão, bloco) ou `span` (dentro de linha/rótulo/parágrafo, onde `div` seria HTML inválido). */
  como?: "div" | "span";
};

/**
 * Compõe com o Radix: `<TooltipTrigger asChild><BotaoNavegacao …/></TooltipTrigger>` funciona (o Slot injeta `onClick`/`onPointerDown`/`ref`/`data-state` e este
 * componente os mantém — `onClick` é chamado ANTES de `onAtivar`; `onKeyDown`/`onKeyUp`/`onBlur` do Slot rodam antes do teclado daqui).
 *
 * Teclado como o `<button>` nativo (C-056, rodada 3): Enter ativa no KEYDOWN e Espaço no KEYUP (o keydown do Espaço só segura e impede a rolagem da página); a repetição do
 * teclado (`e.repeat`, tecla segurada) não ativa de novo — antes segurar Enter/Espaço alternava a seção/o tooltip em rajada. Espaço só ativa se o aperto começou NESTE
 * elemento e o foco não saiu dele entre o aperto e o soltar.
 */
export const BotaoNavegacao = React.forwardRef<HTMLElement, BotaoNavegacaoProps>(
  ({ onAtivar, desabilitado = false, como = "div", className, onClick, onKeyDown, onKeyUp, onBlur, children, ...resto }, ref) => {
    const Tag = como as React.ElementType;
    const espacoApertado = React.useRef(false);
    const ativar = (e: React.SyntheticEvent<HTMLElement>) => {
      if (onAtivar) onAtivar();
      else e.currentTarget.click();
    };
    return (
      <Tag
        ref={ref}
        role="button"
        tabIndex={desabilitado ? -1 : 0}
        aria-disabled={desabilitado || undefined}
        {...resto}
        onClick={(e: React.MouseEvent<HTMLElement>) => {
          if (desabilitado) { e.preventDefault(); return; }
          onClick?.(e);
          onAtivar?.();
        }}
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
          onKeyDown?.(e);
          if (desabilitado || e.defaultPrevented) return;
          if (e.key !== "Enter" && e.key !== " ") return;
          // só a tecla do PRÓPRIO elemento (Enter/Espaço num controle filho segue com o filho)
          if (e.target !== e.currentTarget) return;
          e.preventDefault(); // o Espaço não rola a página; a repetição do Enter também não faz nada
          if (e.repeat) return; // tecla segurada: não ativa em rajada
          if (e.key === " ") { espacoApertado.current = true; return; } // Espaço ativa ao SOLTAR (keyup), como o <button>
          ativar(e);
        }}
        onKeyUp={(e: React.KeyboardEvent<HTMLElement>) => {
          onKeyUp?.(e);
          if (e.key !== " ") return;
          const comecouAqui = espacoApertado.current;
          espacoApertado.current = false;
          if (!comecouAqui || desabilitado || e.defaultPrevented || e.target !== e.currentTarget) return;
          e.preventDefault();
          ativar(e);
        }}
        onBlur={(e: React.FocusEvent<HTMLElement>) => {
          onBlur?.(e);
          espacoApertado.current = false; // perdeu o foco entre o aperto e o soltar: cancela, como o <button>
        }}
        // Habilitado: o `className` do chamador manda (cursor próprio, ex. zoom). Desabilitado: o `cursor-not-allowed` vem DEPOIS — senão o `cursor-pointer` que um
        // `buttonVariants` (BotaoLeitura) traz no className ganhava na mescla e o "Tentando…" ainda parecia clicável (M-4).
        className={desabilitado ? cn(className, "cursor-not-allowed") : cn("pointer-events-auto cursor-pointer", className)}
      >
        {children}
      </Tag>
    );
  },
);
BotaoNavegacao.displayName = "BotaoNavegacao";

/** `BotaoNavegacao` com a cara do `Button` (mesmas variantes/tamanhos): o "Tentar de novo" e afins que moram dentro de um fieldset de leitura. `como="span"` para
 *  quando mora dentro de `<p>`/`<span>`/rótulo (um `div` ali é HTML inválido: "In HTML, <div> cannot be a descendant of <p>" — I-1 da revisão da rodada 2). */
type BotaoLeituraProps = BotaoNavegacaoProps & VariantProps<typeof buttonVariants>;

export const BotaoLeitura = React.forwardRef<HTMLElement, BotaoLeituraProps>(
  ({ variant, size, className, desabilitado, ...resto }, ref) => (
    <BotaoNavegacao
      ref={ref}
      desabilitado={desabilitado}
      className={cn(
        buttonVariants({ variant, size }),
        // o `disabled:` do Button não pega num div/span: o estado "desabilitado" (ex.: "Tentando…") sai do aria-disabled — mesmas classes do `disabled:` do Button, inclusive
        // `pointer-events-none` (nenhum `hover:` de variant acende sobre o botão que não pode ser clicado; o cursor de clique já sai por causa da ordem do `cn` acima — M-4).
        "aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none",
        className,
      )}
      {...resto}
    />
  ),
);
BotaoLeitura.displayName = "BotaoLeitura";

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
