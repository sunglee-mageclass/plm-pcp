// Mural — as SETAS AO VIVO de quem mais está no quadro (Task 13L): liga o hook (`useCursoresAoVivo`) e o desenho (`CursoresAoVivo`) ao quadro, em coordenadas do QUADRO (as do conteúdo, sem zoom).
// ⚠️ Fica DENTRO do conteúdo que recebe o `transform` do zoom (irmão das faixas e dos adesivos, no `QuadroComZoom`), e é o ÚNICO que chama o hook: a posição de cada pessoa muda ~8 vezes por segundo e, se o hook estivesse no
// `QuadroComZoom`, cada seta alheia o redesenharia (o `memo` das faixas só poupa as peças). Aqui só este componente e a camada das setas redesenham quando elas mexem.
//  · Minha posição: um ouvinte PRÓPRIO e passivo (só lê `clientX/Y`: nunca `preventDefault`, `stopPropagation` nem `setPointerCapture`; o arrasto e o zoom seguem no `useVistaQuadro`): `pointermove` na CAIXA do quadro (na fase de bolha) e `pointerleave` na janela.
//    A conta é `telaParaQuadro` (com a vista de AGORA, por getter) → `pontoParaAncora` (o painel que contém o ponto, senão a faixa) → `mover`. Fora de qualquer faixa ou fora da janela = `mover(null)` (a seta some para os outros).
//    Dedo (`pointerType` "touch") não conta: ele arrasta o quadro, não aponta. Mouse e caneta contam. O Mural nem abre no celular.
//  · Só com companhia (`outros > 0`): sozinho nada é medido nem calculado nem enviado (o hook também não envia). Os painéis e as faixas (a âncora) são medidos por uma instância PRÓPRIA do medidor, ligada só com companhia
//    (o medidor dos adesivos continua sendo o do `QuadroComZoom`, ligado por haver adesivo). Medir é por dados e tamanho (`useRetangulosDoQuadro`), nunca por zoom nem por arrasto; o ouvinte usa o último resultado, sem medir a cada movimento.
//  · A seta dos outros: `ancoraParaPonto` com os painéis e faixas daqui. Âncora que não está neste quadro (outra coleção filtrada, painel que sumiu) não é desenhada. `escala={zoom}` mantém a seta do mesmo tamanho na tela.
//  · Um canal por LOJA (`colab-cursor:mural:<tenantId>`), não por filtro: quem filtra outra coleção só não vê a seta de quem está noutra. Trocar o filtro remonta o quadro (`key={chavePref}`) e reabre o canal.
//  · Leitor também vê e também aparece (presença não é edição). Nada disto grava no banco nem entra na Auditoria.
// ⚠️ POR QUE NA CAIXA, NÃO NA JANELA (Task 13L, correção 1): o gesto do quadro (`useVistaQuadro`) escuta `pointermove` NA JANELA e grava a vista nova no mesmo evento. O efeito do filho roda antes do efeito do pai, então um ouvinte
// também na janela viria ANTES do gesto e leria a vista do movimento anterior: no arrasto do quadro a seta de quem arrasta tremia (erro = passo ÷ zoom, e quem VÊ com outro zoom a via a até ~200 px do lugar). Um ouvinte na caixa (o pai da
// janela, fase de bolha) é chamado DEPOIS de todos os da janela, então já lê a vista de agora. A caixa também contém a barra de ferramentas e (em tela cheia) a legenda, que não são o quadro: ponteiro sobre elas = fora (`mover(null)`),
// como o `pointerleave` da janela. Um lugar a mais para quem mexer aqui: não volte o `pointermove` para a janela.
import { memo, useCallback, useEffect, useRef, type RefObject } from "react";
import { CursoresAoVivo } from "@/components/shared/CursoresAoVivo";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { useCursoresAoVivo } from "@/hooks/useCursoresAoVivo";
import { useRetangulosDoQuadro } from "@/hooks/useRetangulosDoQuadro";
import { ancoraParaPonto, pontoParaAncora, telaParaQuadro, type Ancora } from "@/lib/mural/ancora";
import type { FaixaMural } from "@/lib/mural/tipos";
import type { Vista } from "@/lib/mural/vista";

export type MuralCursoresProps = {
  /** A janela que recorta o quadro (a origem das coordenadas da tela). */
  alvoRef: RefObject<HTMLElement | null>;
  /** O conteúdo que recebe o zoom (onde este componente está montado). */
  conteudoRef: RefObject<HTMLElement | null>;
  /** A vista de agora (o hook do zoom a guarda numa ref): lida só no momento do movimento, sem estado. */
  vistaAtual: () => Vista;
  /** Os dados do quadro: quando mudam, os painéis e as faixas são medidos de novo. */
  faixas: readonly FaixaMural[];
  /** O zoom do quadro: a seta é desenhada com 1/zoom e fica do mesmo tamanho na tela. */
  zoom: number;
};

/** O painel de subcoleção cadastrada (`sub:<uuid>`); o resto das âncoras medidas são as faixas. */
const ehPainel = (r: { chave: string }) => r.chave.startsWith("sub:");

export const MuralCursores = memo(function MuralCursores({ alvoRef, conteudoRef, vistaAtual, faixas, zoom }: MuralCursoresProps) {
  const loja = useActiveTenant();
  const { cursores, mover, outros } = useCursoresAoVivo({ canal: loja.tenantId ? `colab-cursor:mural:${loja.tenantId}` : null });
  const companhia = outros > 0;
  // `retangulos` = painéis + faixas, medidos em coordenadas do quadro; vazio enquanto não há companhia
  const { retangulos } = useRetangulosDoQuadro(alvoRef, conteudoRef, vistaAtual, faixas, companhia);
  // o ouvinte é feito uma vez só: lê o que precisa de agora por ref
  const agoraRef = useRef({ retangulos, companhia });
  useEffect(() => { agoraRef.current = { retangulos, companhia }; });

  useEffect(() => {
    const janela = alvoRef.current;
    if (!janela) return;
    // o pai da janela (a caixa do quadro): o evento chega aqui na bolha, DEPOIS do gesto do quadro, que está na janela
    const caixa = janela.closest<HTMLElement>("[data-mural-caixa]") ?? janela;
    const aoMover = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const { retangulos: todos, companhia: acompanhado } = agoraRef.current;
      if (!acompanhado) return;
      // a barra de ferramentas e a legenda ficam na caixa, fora da janela: não são "o ponteiro sobre o quadro"
      if (!janela.contains(e.target as Node | null)) { mover(null); return; }
      const r = janela.getBoundingClientRect();
      // a MESMA origem de `medirRetangulos`: o canto de dentro da borda da janela
      const x = e.clientX - r.left - (janela.clientLeft || 0), y = e.clientY - r.top - (janela.clientTop || 0);
      if (x < 0 || y < 0 || x >= janela.clientWidth || y >= janela.clientHeight) { mover(null); return; }
      mover(pontoParaAncora(telaParaQuadro({ x, y }, vistaAtual()), todos.filter(ehPainel), todos.filter((q) => !ehPainel(q))));
    };
    const aoSair = () => { if (agoraRef.current.companhia) mover(null); };
    caixa.addEventListener("pointermove", aoMover, { passive: true });
    janela.addEventListener("pointerleave", aoSair);
    return () => {
      caixa.removeEventListener("pointermove", aoMover);
      janela.removeEventListener("pointerleave", aoSair);
    };
  }, [alvoRef, vistaAtual, mover]);

  // identidade estável por medida: senão o `memo` do `CursoresAoVivo` não adianta
  const resolver = useCallback((a: Ancora) => ancoraParaPonto(a, retangulos), [retangulos]);
  return <CursoresAoVivo cursores={cursores} resolver={resolver} escala={zoom} />;
});
