/**
 * CORVO (Fase 1, T4) — o mascote do Sheet: botão redondo + contador âmbar + balão (desenho §5.3/§5.7; D2/D3).
 *
 * Tudo chega por PROPS (a T5 liga ao Sheet): este componente não sabe de kanban, permissão nem banco. Quem decide O QUE o balão diz e QUANDO
 * ele pode aparecer é o `useCorvo` (T5, via `falaDoCorvo`); aqui só se desenha e se cronometra:
 *   • o balão some sozinho em `BALAO_MS` (6 s) chamando `onBalaoFechado`; o relógio só roda enquanto o balão está À VISTA (`segurarBalao`
 *     = [RF-5] foco num campo de texto: nunca fala enquanto a pessoa digita; o relógio começa quando liberar);
 *   • o Sheet re-renderiza a cada tecla, então `onBalaoFechado` fica num ref: um callback novo no meio do relógio NÃO o reinicia.
 *
 * Quem só VÊ o card também clica o corvo (C-056): o botão é `BotaoNavegacao como="span"` (`role="button"`, nunca `<button>` — um `<button>`
 * dentro de `<fieldset disabled>` morre) e, no lugar "fora", o invólucro mora FORA dos fieldsets (montagem da T5).
 *
 * ONDE ELE FICA (pedido do dono: "na área escura, para não poluir a ficha e cobrir dados") — a prop `lugar`, decidida pelo Sheet no corte `sm` (640 px):
 *   • `"fora"` (tela ≥ 640 px; o Sheet de 70vw deixa uma ÁREA ESCURA, a cortina, à esquerda da ficha): o corvo fica FORA da borda esquerda da ficha
 *     (`absolute right-full mr-4 bottom-3` dentro de um invólucro `relative` que NÃO inclui a barra de ações — acima do rodapé, e não rola com o conteúdo).
 *     Continua dentro do DOM do Sheet de propósito: o Sheet do Radix é modal, e um corvo fora dele faria o clique FECHAR a ficha. O balão sobe, alinhado à
 *     DIREITA do corvo (cresce para a esquerda, para dentro da área escura, nunca para cima da ficha), com largura que cabe nos 30vw dessa área (a 640 px, 192 px).
 *     Sobre a cortina escura o contorno do botão e do balão e o anel de foco usam `sidebar-foreground` (tinta clara nos DOIS temas, ≥ 3:1 contra a cortina — conta em
 *     `corvo-mascote-render.test.ts`); `--foreground` seria escuro no tema claro e sumiria.
 *   • `"cabecalho"` (tela < 640 px; a ficha ocupa a tela toda, sem área escura): o corvo entra NO FLUXO do cabeçalho, na coluna da foto, logo abaixo dela
 *     (botão de 48 px, sem `absolute`: não cobre dado nenhum). O balão abre para BAIXO, alinhado à esquerda, na largura da tela menos as margens (24 px de cada lado,
 *     o `px-6` do cabeçalho), com a seta para cima. Sobre a própria ficha o contorno e o foco são os de sempre (`border`, `--ring`).
 * É UM mascote só: o Sheet monta o mesmo elemento num lugar ou no outro (nunca dois — o `foco.ts` conta com 1).
 *
 * O invólucro deixa o mouse passar (`pointer-events-none`) e o botão sempre recebe clique. No lugar `"cabecalho"` (celular) o balão também deixa passar
 * (`pointer-events-none`, porque cobre campos/cabeçalhos por 6 s); no lugar `"fora"` (computador, na área escura) o balão recebe clique (`pointer-events-auto`)
 * e clicar nele apenas o dispensa (sem deixar o clique cair na cortina do Sheet e fechar a ficha). `z-10` fica abaixo do Dialog (z-50).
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
  /** Onde ele mora: `"fora"` = fora da borda esquerda da ficha, na área escura (tela ≥ 640 px; botão de 64 px); `"cabecalho"` = no fluxo do cabeçalho, abaixo da foto (tela < 640 px; botão de 48 px). */
  lugar: "fora" | "cabecalho";
  /** Clique, Enter ou Espaço: abre a janela "Precisa de ajuda?". */
  onAbrir: () => void;
  /** O balão acabou (relógio) ou foi dispensado (clique no corvo): o dono do estado limpa o texto. */
  onBalaoFechado: () => void;
  /** [RF-5] Foco num campo de texto: o balão não aparece (e o relógio não corre) enquanto `true`. */
  segurarBalao?: boolean;
  /** O corvo sabe o que diz? (`fala.conferencia`) Omitido = sabe. Só muda o texto do botão para quem usa leitor de tela: o número já vem 0 do hook. */
  conferencia?: Conferencia;
  /** Mescla DEPOIS dos padrões de posição (a T5 pode ajustar `bottom`/`mr` se o invólucro pedir). */
  className?: string;
};

/** Sem número e sem "nada falta" quando o corvo ainda não sabe (conferindo), não conseguiu (falhou) ou só vê parte do card (parcial). */
function rotuloDoBotao(contador: number, conferencia: Conferencia): string {
  if (conferencia === "conferindo") return "Corvo: conferindo o card";
  if (conferencia === "falhou") return "Corvo: não consegui conferir";
  if (contador <= 0) return conferencia === "parcial" ? "Corvo: nada falta no que consigo conferir" : "Corvo: nada falta";
  return contador === 1 ? "Corvo: falta 1 item" : `Corvo: faltam ${contador} itens`;
}

export function CorvoMascote({ contador, balao, silenciado, lugar, onAbrir, onBalaoFechado, segurarBalao = false, conferencia = "ok", className }: CorvoMascoteProps) {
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

  const dispensarBalao = () => {
    if (visivel && balao !== null) {
      setDispensado(balao);
      aoFechar.current();
    }
  };

  const abrir = () => {
    dispensarBalao(); // a janela vai falar: o balão sai de cena
    onAbrir();
  };

  const fora = lugar === "fora";

  return (
    <div
      data-testid="corvo"
      data-lugar={lugar}
      className={cn("pointer-events-none z-10", fora ? "absolute right-full mr-4 bottom-3" : "relative", className)}
    >
      {visivel && (
        <div
          role="status"
          data-testid="corvo-balao"
          onClick={fora ? dispensarBalao : undefined}
          className={cn(
            "absolute w-max rounded-xl border bg-card px-3 py-2.5 text-sm leading-snug text-card-foreground [box-shadow:var(--elevation-3)]",
            // fora: sobe, alinhado à DIREITA do corvo, cabe nos 30vw da área escura; recebe clique só para dispensar (sem fechar o Sheet pela cortina).
            // cabeçalho: desce, alinhado à esquerda, na largura da tela menos 24 px de cada lado; pointer-events-none para não cobrir campos embaixo.
            fora
              ? "pointer-events-auto cursor-default right-0 left-auto bottom-full mb-3 max-w-[min(236px,calc(30vw_-_2rem))] border-sidebar-foreground"
              : "pointer-events-none left-0 top-full mt-3 max-w-[calc(100vw-3rem)]",
          )}
        >
          {balao}
          {/* seta do balão, apontando para o corvo (acompanha o lado do corvo: direita embaixo / esquerda em cima) */}
          <span
            aria-hidden="true"
            className={cn(
              "absolute size-3 rotate-45 bg-card",
              fora ? "right-6 -bottom-1.5 border-r border-b border-sidebar-foreground" : "left-6 -top-1.5 border-l border-t",
            )}
          />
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
          // sobre a cortina escura: contorno de 2 px e anel de foco na tinta clara dos dois temas (o `--ring` azul some no escuro)
          fora ? "size-16 border-2 border-sidebar-foreground focus-visible:outline-sidebar-foreground" : "size-12",
        )}
      >
        <CorvoSvg className={cn("corvo-bob", fora ? "size-13" : "size-10")} apagado={silenciado} />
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
