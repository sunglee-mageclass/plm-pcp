// Mural — a ÁREA do quadro: decide o que a pessoa vê (convite · carregando · erro · quadro) e desenha as faixas lado a lado, em fluxo normal (flex), dentro de uma
// caixa com rolagem. A caixa é também a RAIZ do `IntersectionObserver` das fotos (`MuralRaizContext`): sem isso a margem de 600 px não valeria dentro do `overflow`.
// ⚠️ "vazio" NUNCA é decidido aqui por `faixas.length === 0` sozinho: o estado `pronto` só existe com a leitura concluída (`entrada !== null`, decidido por quem chama).
import { useState } from "react";
import { LayoutGrid, WifiOff } from "lucide-react";
import { MuralFaixa } from "@/components/mural/MuralFaixa";
import { MuralRaizContext } from "@/components/mural/MuralFoto";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { FaixaMural, MuralCard } from "@/lib/mural/tipos";

export type EstadoQuadro = "convite" | "carregando" | "erro" | "pronto";

export type MuralQuadroProps = {
  estado: EstadoQuadro;
  faixas: readonly FaixaMural[];
  mostrarDatas: boolean;
  onAbrirPeca?: (card: MuralCard) => void;
  onTentarDeNovo: () => void;
  /** A nova tentativa está em andamento: o aviso fica na tela com o botão desabilitado em vez de sumir. */
  tentando?: boolean;
};

export function MuralQuadro({ estado, faixas, mostrarDatas, onAbrirPeca, onTentarDeNovo, tentando = false }: MuralQuadroProps) {
  // a caixa que rola, em ESTADO (não em ref): as fotos só começam a observar depois que ela existe
  const [raiz, setRaiz] = useState<HTMLDivElement | null>(null);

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
        <Button type="button" onClick={onTentarDeNovo} disabled={tentando}>
          {tentando ? "Tentando…" : "Tentar de novo"}
        </Button>
      </div>
    );
  }
  if (faixas.length === 0) {
    return <EmptyState icon={LayoutGrid} title="Nada para mostrar" description="As coleções escolhidas não têm subcoleção nem peça." className="min-h-[40vh]" />;
  }
  return (
    <div ref={setRaiz} data-testid="mural-quadro" className="h-[75vh] min-h-[24rem] overflow-auto rounded-lg border bg-muted/30 p-4">
      <MuralRaizContext.Provider value={raiz}>
        <div className="flex w-max items-start gap-8">
          {faixas.map((f) => <MuralFaixa key={f.chave} faixa={f} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} />)}
        </div>
      </MuralRaizContext.Provider>
    </div>
  );
}
