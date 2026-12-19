/**
 * CORVO (Fase 1, T4) — o mascote no canto inferior ESQUERDO do Sheet: botão redondo + contador âmbar + balão (desenho §5.3/§5.7; D2/D3).
 *
 * Tudo chega por PROPS (a T5 liga ao Sheet): este componente não sabe de kanban, permissão nem banco. Quem decide O QUE o balão diz e QUANDO
 * ele pode aparecer é o `useCorvo` (T5, via `falaDoCorvo`); aqui só se desenha e se cronometra:
 *   • o balão some sozinho em `BALAO_MS` (6 s) chamando `onBalaoFechado`; o relógio só roda enquanto o balão está À VISTA (`segurarBalao`
 *     = [RF-5] foco num campo de texto: nunca fala enquanto a pessoa digita; o relógio começa quando liberar);
 *   • o Sheet re-renderiza a cada tecla, então `onBalaoFechado` fica num ref: um callback novo no meio do relógio NÃO o reinicia.
 *
 * Quem só VÊ o card também clica o corvo (C-056): o botão é `BotaoNavegacao como="span"` (`role="button"`, nunca `<button>` — um `<button>`
 * dentro de `<fieldset disabled>` morre) e o invólucro mora FORA dos fieldsets (montagem da T5).
 *
 * Posição: `absolute left-3 bottom-3` DENTRO de um invólucro `relative` que NÃO inclui a barra de ações (T5) — assim o corvo fica acima do
 * rodapé e não rola com o conteúdo. O invólucro deixa o mouse passar (`pointer-events-none`) e SÓ o botão recebe clique: o balão também deixa
 * passar (ele cobre campos e cabeçalhos por 6 s, sobretudo no celular — antes engolia o toque no que estava embaixo). O balão se dispensa sozinho ou
 * ao clicar no corvo. `z-10` fica abaixo do Dialog (z-50).
 */
import { useEffect, useRef, useState } from "react";
import { BotaoNavegacao } from "@/components/shared/leitura-navegavel";
import { cn } from "@/lib/utils";
import type { Conferencia } from "@/lib/corvo/fala";
import { CorvoSvg } from "./CorvoSvg";

/** O balão some sozinho depois de ~6 s (desenho §5.3). */
export const BALAO_MS = 6000;

export type CorvoMascoteProps = {
  /** Quantos itens faltam no passo em jogo (`FalaCorvo.contador`); 0 = sem badge. */
  contador: number;
  /** O texto do balão, ou `null` (sem balão). */
  balao: string | null;
  /** Silenciado (D13): o corvo fica apagado, com o contador, e nunca fala sozinho (quem não manda `balao` é o hook). */
  silenciado: boolean;
  /** Celular: botão de 48 px e balão na largura útil. */
  mobile: boolean;
  /** Clique, Enter ou Espaço: abre a janela "Precisa de ajuda?". */
  onAbrir: () => void;
  /** O balão acabou (relógio) ou foi dispensado (clique no corvo): o dono do estado limpa o texto. */
  onBalaoFechado: () => void;
  /** [RF-5] Foco num campo de texto: o balão não aparece (e o relógio não corre) enquanto `true`. */
  segurarBalao?: boolean;
  /** O corvo sabe o que diz? (`fala.conferencia`) Omitido = sabe. Só muda o texto do botão para quem usa leitor de tela: o número já vem 0 do hook. */
  conferencia?: Conferencia;
  /** Mescla DEPOIS dos padrões de posição (a T5 pode ajustar `bottom`/`left` se o invólucro pedir). */
  className?: string;
};

/** Sem número e sem "nada falta" quando o corvo ainda não sabe (conferindo), não conseguiu (falhou) ou só vê parte do card (parcial). */
function rotuloDoBotao(contador: number, conferencia: Conferencia): string {
  if (conferencia === "conferindo") return "Corvo: conferindo o card";
  if (conferencia === "falhou") return "Corvo: não consegui conferir";
  if (contador <= 0) return conferencia === "parcial" ? "Corvo: nada falta no que consigo conferir" : "Corvo: nada falta";
  return contador === 1 ? "Corvo: falta 1 item" : `Corvo: faltam ${contador} itens`;
}

export function CorvoMascote({ contador, balao, silenciado, mobile, onAbrir, onBalaoFechado, segurarBalao = false, conferencia = "ok", className }: CorvoMascoteProps) {
  // O último `onBalaoFechado` sempre; o relógio NÃO depende dele (o Sheet cria um novo a cada render).
  const aoFechar = useRef(onBalaoFechado);
  useEffect(() => { aoFechar.current = onBalaoFechado; });

  // O texto já dispensado (relógio ou clique): ele não volta enquanto o pai ainda o mantém; texto NOVO aparece de novo; `null` limpa.
  const [dispensado, setDispensado] = useState<string | null>(null);
  useEffect(() => { if (balao === null) setDispensado(null); }, [balao]);

  const visivel = balao !== null && !segurarBalao && dispensado !== balao;

  useEffect(() => {
    if (!visivel || balao === null) return;
    const texto = balao;
    const t = setTimeout(() => {
      setDispensado(texto);
      aoFechar.current();
    }, BALAO_MS);
    return () => clearTimeout(t);
  }, [visivel, balao]);

  const abrir = () => {
    if (visivel && balao !== null) { // a janela vai falar: o balão sai de cena
      setDispensado(balao);
      aoFechar.current();
    }
    onAbrir();
  };

  return (
    <div data-testid="corvo" className={cn("pointer-events-none absolute left-3 bottom-3 z-10", className)}>
      {visivel && (
        <div
          role="status"
          data-testid="corvo-balao"
          className={cn(
            "pointer-events-none absolute left-0 bottom-full mb-3 w-max rounded-xl border bg-card px-3 py-2.5 text-sm leading-snug text-card-foreground [box-shadow:var(--elevation-3)]",
            mobile ? "max-w-[calc(100vw-2rem)]" : "max-w-[236px]",
          )}
        >
          {balao}
          {/* seta do balão, apontando para o corvo */}
          <span aria-hidden="true" className="absolute left-6 -bottom-1.5 size-3 rotate-45 border-r border-b bg-card" />
        </div>
      )}
      <BotaoNavegacao
        como="span"
        data-testid="corvo-botao"
        data-corvo-botao="" // atributo PRÓPRIO que `foco.ts` usa para devolver o foco (o `data-testid` é só de teste)
        aria-label={rotuloDoBotao(contador, conferencia)}
        onAtivar={abrir}
        className={cn(
          "relative grid place-items-center rounded-full border bg-muted",
          mobile ? "size-12" : "size-16",
        )}
      >
        <CorvoSvg className={cn("corvo-bob", mobile ? "size-10" : "size-13")} apagado={silenciado} />
        {contador > 0 && (
          <span
            data-testid="corvo-contador"
            aria-hidden="true"
            className="absolute -top-1 -right-1 grid h-[22px] min-w-[22px] place-items-center rounded-full border-2 border-card bg-warning px-1.5 text-xs font-bold tabular-nums text-warning-foreground"
          >
            {contador}
          </span>
        )}
      </BotaoNavegacao>
    </div>
  );
}
