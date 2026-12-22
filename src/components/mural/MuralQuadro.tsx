// Mural — a ÁREA do quadro: decide o que a pessoa vê (convite · carregando · erro · quadro) e, com o quadro pronto, desenha as faixas lado a lado, em fluxo normal (flex),
// dentro de uma JANELA com zoom e arrastar (Task 5). A janela (`alvoRef`, `overflow-clip`) recorta; o quadro dentro dela recebe `transform` (`useVistaQuadro`).
// A janela é também a RAIZ do `IntersectionObserver` das fotos (`MuralRaizContext`): sem isso a margem de 600 px não valeria dentro do recorte.
// ⚠️ "vazio" NUNCA é decidido aqui por `faixas.length === 0` sozinho: o estado `pronto` só existe com a leitura concluída (`entrada !== null`, decidido por quem chama).
// A caixa (janela + barra) tem o modo TELA CHEIA (`useTelaCheia`): mesma árvore, só a classe muda (`fixed inset-0`), para as ~300 peças não serem refeitas.
// Abaixo de 35% de zoom as peças não pedem foto (`MuralFotosLigadasContext`; ver `MuralFoto`).
// A peça aberta no painel lateral ganha `data-selecionada` por um efeito no DOM (a borda azul): passar o id por `ConteudoDoQuadro` redesenharia todas as peças.
import { memo, useEffect, useLayoutEffect, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { Hand, LayoutGrid, Maximize2, Minimize2, Minus, Plus, WifiOff } from "lucide-react";
import { MuralFaixa } from "@/components/mural/MuralFaixa";
import { MuralFotosLigadasContext, MuralRaizContext } from "@/components/mural/MuralFoto";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { useTelaCheia } from "@/hooks/useTelaCheia";
import { useVistaQuadro, type PecasDoQuadro } from "@/hooks/useVistaQuadro";
import type { FaixaMural, MuralCard } from "@/lib/mural/tipos";
import { fotosLigadasNoZoom } from "@/lib/mural/vista";
import { cn } from "@/lib/utils";

export type EstadoQuadro = "convite" | "carregando" | "erro" | "pronto";

export type MuralQuadroProps = {
  estado: EstadoQuadro;
  faixas: readonly FaixaMural[];
  mostrarDatas: boolean;
  /** Chave da vista guardada (zoom e posição) por pessoa: `chaveDaVista(chaves das coleções)`. Trocou a seleção de coleções = outra vista. */
  chavePref: string;
  onAbrirPeca?: (card: MuralCard) => void;
  /**
   * Arrastar a peça para outro lançamento (Task 15B). OBJETO ESTÁVEL (`useMemo`): o hook o guarda numa ref. Sem ele o quadro não deixa arrastar peça (só o fundo move o quadro) e a
   * dica do botão Mover não fala da peça — é o caso de quem só vê o Planejamento.
   */
  pecas?: PecasDoQuadro;
  /** O id da peça aberta no painel lateral (ganha a borda azul); `null` = nenhuma. */
  selecionadaId?: string | null;
  onTentarDeNovo: () => void;
};

/**
 * "Tentar de novo" do estado de erro. Fica num componente PRÓPRIO porque `useIsFetching` assina o cache inteiro: qualquer leitura do Mural em andamento (as opções
 * e o quadro compartilham o token `mural-dados`, e o Realtime refaz a leitura quando outra pessoa salva) re-renderiza quem o chama. Aqui só re-renderiza o botão.
 */
function BotaoTentarDeNovo({ onTentarDeNovo }: { onTentarDeNovo: () => void }) {
  const loja = useActiveTenant();
  // "Tentando…": qualquer leitura do Mural em andamento ou a loja sendo relida
  const tentando = useIsFetching({ queryKey: ["mural-dados"] }) > 0 || loja.tentando;
  return (
    <Button type="button" onClick={onTentarDeNovo} disabled={tentando}>
      {tentando ? "Tentando…" : "Tentar de novo"}
    </Button>
  );
}

type ConteudoProps = { faixas: readonly FaixaMural[]; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void };

/** As faixas. `memo`: o zoom e o arrasto mudam a vista dezenas de vezes por segundo e NÃO podem re-renderizar as ~300 peças (a vista é só o `transform` do pai). */
const ConteudoDoQuadro = memo(function ConteudoDoQuadro({ faixas, mostrarDatas, onAbrirPeca }: ConteudoProps) {
  return (
    <div className="flex w-max items-start gap-8">
      {faixas.map((f) => <MuralFaixa key={f.chave} faixa={f} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />)}
    </div>
  );
});

type BarraProps = { zoom: number; onAproximar: () => void; onAfastar: () => void; onCaber: () => void; telaCheia: boolean; onTelaCheia: () => void; arrastaPeca: boolean };

const DICA_MOVER = "Arraste para mover. Pinça ou Ctrl/⌘ + roda para aproximar.";
const DICA_MOVER_COM_PECAS = "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar.";

/** A barra do quadro (desenho § 5.7; mockup aprovado): Mover (a única ferramenta desta parte, sempre marcada), "+", o zoom em %, "−", "Tudo" e "Tela cheia". Fica FORA da janela que arrasta. */
function BarraDoQuadro({ zoom, onAproximar, onAfastar, onCaber, telaCheia, onTelaCheia, arrastaPeca }: BarraProps) {
  const botao = "h-11 w-11";
  const rotuloTela = telaCheia ? "Sair da tela cheia" : "Tela cheia";
  const IconeTela = telaCheia ? Minimize2 : Maximize2;
  return (
    <div role="toolbar" aria-label="Ferramentas do quadro" className="absolute left-3 top-3 z-10 flex flex-col items-center gap-1 rounded-xl border bg-card p-1.5 text-card-foreground shadow-md">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-pressed="true"
        aria-label="Mover o quadro"
        title={arrastaPeca ? DICA_MOVER_COM_PECAS : DICA_MOVER}
        className={cn(botao, "bg-accent text-accent-foreground")}
      >
        <Hand aria-hidden />
      </Button>
      <div className="my-0.5 h-px w-8 bg-border" aria-hidden />
      <Button type="button" variant="ghost" size="icon" aria-label="Aproximar" title="Aproximar" onClick={onAproximar} className={botao}>
        <Plus aria-hidden />
      </Button>
      <span data-testid="mural-zoom-pct" title="Zoom atual" className="text-[11px] tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
      <Button type="button" variant="ghost" size="icon" aria-label="Afastar" title="Afastar" onClick={onAfastar} className={botao}>
        <Minus aria-hidden />
      </Button>
      <Button type="button" variant="ghost" aria-label="Ver o quadro inteiro" title="Ver o quadro inteiro" onClick={onCaber} className={cn(botao, "px-0 text-[11px]")}>
        Tudo
      </Button>
      <div className="my-0.5 h-px w-8 bg-border" aria-hidden />
      <Button type="button" variant="ghost" size="icon" aria-label={rotuloTela} aria-pressed={telaCheia} title={rotuloTela} onClick={onTelaCheia} className={botao}>
        <IconeTela aria-hidden />
      </Button>
    </div>
  );
}

/**
 * Põe `data-selecionada="true"` no botão da peça aberta e tira ao fechar/trocar (a classe `data-[selecionada=true]:border-primary` da peça pinta a borda). É DOM direto, sem estado:
 * o quadro é `memo` e abrir/fechar o painel não pode redesenhar as ~300 peças. Depende de `faixas` porque uma releitura (outra pessoa salva) pode refazer o botão da peça
 * aberta (mudou de lançamento): o botão novo precisa da marca de novo, com o painel ainda aberto.
 */
function useMarcarPecaAberta(janela: { current: HTMLElement | null }, selecionadaId: string | null | undefined, faixas: readonly FaixaMural[]) {
  useEffect(() => {
    if (!selecionadaId || !janela.current) return;
    const peca = Array.from(janela.current.querySelectorAll<HTMLElement>("button[data-mural-peca]")).find((b) => b.getAttribute("data-mural-peca") === selecionadaId);
    if (!peca) return;
    peca.setAttribute("data-selecionada", "true");
    return () => peca.removeAttribute("data-selecionada");
  }, [janela, selecionadaId, faixas]);
}

/** O quadro pronto, com zoom e arrastar. Componente próprio (e com `key={chavePref}` em quem o usa) para o hook só existir com a janela montada e a vista recomeçar ao trocar de coleção. */
function QuadroComZoom({ faixas, mostrarDatas, onAbrirPeca, chavePref, selecionadaId, pecas }: ConteudoProps & { chavePref: string; selecionadaId?: string | null; pecas?: PecasDoQuadro }) {
  const { vista, alvoRef, conteudoRef, sombraRef, aproximar, afastar, caber, arrastando } = useVistaQuadro(chavePref, pecas);
  const { cheia, alternar: alternarTelaCheia } = useTelaCheia();
  // a janela em ESTADO (não só em ref): as fotos só começam a observar depois que ela existe (`MuralRaizContext` = `null` espera)
  const [raiz, setRaiz] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => { setRaiz(alvoRef.current); }, [alvoRef]);
  useMarcarPecaAberta(alvoRef, selecionadaId, faixas);
  // Fotos só a partir de 35% de zoom. É um BOOLEANO: o contexto só muda ao cruzar o limiar (as fotos redesenham uma vez), não a cada passo de zoom nem a cada arrasto.
  const fotosLigadas = fotosLigadasNoZoom(vista.zoom);

  // Tela cheia: `fixed inset-0` acima do topo (z-30) e do menu, e abaixo do painel da peça e dos avisos (Sheet/AlertDialog = z-50, portais no `body`). A vista (zoom e posição) fica como está.
  return (
    <div data-mural-caixa data-tela-cheia={cheia ? "true" : "false"} className={cheia ? "fixed inset-0 z-40 bg-background" : "relative"}>
      <div
        ref={alvoRef}
        role="region"
        aria-label="Quadro do Mural"
        data-testid="mural-quadro"
        className={cn(
          "relative touch-none select-none overflow-clip bg-muted/30 [-webkit-touch-callout:none]",
          cheia ? "h-full" : "h-[75vh] min-h-[24rem] rounded-lg border",
          arrastando ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <MuralRaizContext.Provider value={raiz}>
          <MuralFotosLigadasContext.Provider value={fotosLigadas}>
            <div ref={conteudoRef} data-testid="mural-conteudo" className="absolute left-0 top-0 w-max p-4">
              <ConteudoDoQuadro faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />
            </div>
          </MuralFotosLigadasContext.Provider>
        </MuralRaizContext.Provider>
      </div>
      {/* a sombra da peça arrastada (o hook põe o clone aqui): irmã da janela e FORA do quadro que recebe o zoom, vazia e sem ponteiro. A camada tem o tamanho da caixa e RECORTA (`overflow-clip`, não rola):
          a sombra da peça arrastada para a borda não sai da janela nem aumenta a área de rolagem da página (as coordenadas do clone partem do canto da janela, o mesmo da camada). */}
      <div
        ref={sombraRef}
        data-testid="mural-sombra"
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0 z-20 overflow-clip", !cheia && "rounded-lg")}
      />
      <BarraDoQuadro arrastaPeca={pecas !== undefined} zoom={vista.zoom} onAproximar={aproximar} onAfastar={afastar} onCaber={caber} telaCheia={cheia} onTelaCheia={alternarTelaCheia} />
    </div>
  );
}

export function MuralQuadro({ estado, faixas, mostrarDatas, chavePref, onAbrirPeca, pecas, selecionadaId, onTentarDeNovo }: MuralQuadroProps) {
  if (estado === "convite") {
    // "convite" = a loja não tem coleção nenhuma (com o filtro vazio o quadro mostra TODAS; ele nunca pede para escolher)
    return (
      <EmptyState
        icon={LayoutGrid}
        title="Nenhuma coleção cadastrada."
        description="Cadastre uma coleção para ver o quadro do Mural."
        className="min-h-[40vh]"
      />
    );
  }
  if (estado === "carregando") {
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <p className="text-sm text-muted-foreground">Carregando o quadro…</p>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (estado === "erro") {
    return (
      <div role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3">
        <EmptyState
          icon={WifiOff}
          title="Não foi possível carregar o quadro"
          description="Tente de novo. Se continuar, verifique a conexão ou entre outra vez."
          className="max-w-lg"
        />
        <BotaoTentarDeNovo onTentarDeNovo={onTentarDeNovo} />
      </div>
    );
  }
  if (faixas.length === 0) {
    return <EmptyState icon={LayoutGrid} title="Nada para mostrar" description="As coleções escolhidas não têm subcoleção nem peça." className="min-h-[40vh]" />;
  }
  return <QuadroComZoom key={chavePref} faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} chavePref={chavePref} selecionadaId={selecionadaId} pecas={pecas} />;
}
