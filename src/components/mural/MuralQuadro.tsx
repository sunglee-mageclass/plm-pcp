// Mural — a ÁREA do quadro: decide o que a pessoa vê (convite · carregando · erro · quadro) e, com o quadro pronto, desenha as faixas lado a lado, em fluxo normal (flex),
// dentro de uma JANELA com zoom e arrastar (Task 5). A janela (`alvoRef`, `overflow-clip`) recorta; o quadro dentro dela recebe `transform` (`useVistaQuadro`).
// A janela é também a RAIZ do `IntersectionObserver` das fotos (`MuralRaizContext`): sem isso a margem de 600 px não valeria dentro do recorte.
// ⚠️ "vazio" NUNCA é decidido aqui por `faixas.length === 0` sozinho: o estado `pronto` só existe com a leitura concluída (`entrada !== null`, decidido por quem chama).
import { memo, useLayoutEffect, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { Hand, LayoutGrid, Minus, Plus, WifiOff } from "lucide-react";
import { MuralFaixa } from "@/components/mural/MuralFaixa";
import { MuralRaizContext } from "@/components/mural/MuralFoto";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { useVistaQuadro } from "@/hooks/useVistaQuadro";
import type { FaixaMural, MuralCard } from "@/lib/mural/tipos";
import { cn } from "@/lib/utils";

export type EstadoQuadro = "convite" | "carregando" | "erro" | "pronto";

export type MuralQuadroProps = {
  estado: EstadoQuadro;
  faixas: readonly FaixaMural[];
  mostrarDatas: boolean;
  /** Chave da vista guardada (zoom e posição) por pessoa: `chaveDaVista(chaves das coleções)`. Trocou a seleção de coleções = outra vista. */
  chavePref: string;
  onAbrirPeca?: (card: MuralCard) => void;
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

type BarraProps = { zoom: number; onAproximar: () => void; onAfastar: () => void; onCaber: () => void };

/** A barra do quadro (desenho § 5.7; mockup aprovado): Mover (a única ferramenta desta parte, sempre marcada), "+", o zoom em %, "−" e "Tudo". Fica FORA da janela que arrasta. */
function BarraDoQuadro({ zoom, onAproximar, onAfastar, onCaber }: BarraProps) {
  const botao = "h-11 w-11";
  return (
    <div role="toolbar" aria-label="Ferramentas do quadro" className="absolute left-3 top-3 z-10 flex flex-col items-center gap-1 rounded-xl border bg-card p-1.5 text-card-foreground shadow-md">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-pressed="true"
        aria-label="Mover o quadro"
        title="Mover o quadro: arraste o fundo. A roda do mouse aproxima e afasta."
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
    </div>
  );
}

/** O quadro pronto, com zoom e arrastar. Componente próprio (e com `key={chavePref}` em quem o usa) para o hook só existir com a janela montada e a vista recomeçar ao trocar de coleção. */
function QuadroComZoom({ faixas, mostrarDatas, onAbrirPeca, chavePref }: ConteudoProps & { chavePref: string }) {
  const { vista, alvoRef, conteudoRef, aproximar, afastar, caber, arrastando } = useVistaQuadro(chavePref);
  // a janela em ESTADO (não só em ref): as fotos só começam a observar depois que ela existe (`MuralRaizContext` = `null` espera)
  const [raiz, setRaiz] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => { setRaiz(alvoRef.current); }, [alvoRef]);

  return (
    <div className="relative">
      <div
        ref={alvoRef}
        role="region"
        aria-label="Quadro do Mural"
        data-testid="mural-quadro"
        className={cn(
          "relative h-[75vh] min-h-[24rem] touch-none select-none overflow-clip rounded-lg border bg-muted/30",
          arrastando ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <MuralRaizContext.Provider value={raiz}>
          <div ref={conteudoRef} data-testid="mural-conteudo" className="absolute left-0 top-0 w-max p-4">
            <ConteudoDoQuadro faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />
          </div>
        </MuralRaizContext.Provider>
      </div>
      <BarraDoQuadro zoom={vista.zoom} onAproximar={aproximar} onAfastar={afastar} onCaber={caber} />
    </div>
  );
}

export function MuralQuadro({ estado, faixas, mostrarDatas, chavePref, onAbrirPeca, onTentarDeNovo }: MuralQuadroProps) {
  if (estado === "convite") {
    return (
      <EmptyState
        icon={LayoutGrid}
        title="Escolha uma coleção"
        description="Marque uma ou mais coleções no filtro “Coleção” para ver o quadro."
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
  return <QuadroComZoom key={chavePref} faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} chavePref={chavePref} />;
}
