// Mural — onde estão os PAINÉIS e as FAIXAS no quadro AGORA (Task 12): os adesivos gravam "âncora + deslocamento" e a camada deles precisa do canto atual de cada âncora (`@/lib/mural/ancora`).
// A medida sai de `getBoundingClientRect` dos elementos `[data-mural-ancora]` convertido para coordenadas do QUADRO (sem zoom) por `telaParaQuadro` com a vista de agora: o zoom e o arrasto da vista NÃO mudam esta medida
// (só o `transform` de fora muda), então ela é refeita só quando o QUADRO muda — os dados (`quando`) e o tamanho de qualquer âncora ou do próprio quadro (`ResizeObserver`: foto que carrega, peça nova, vaga).
//  · `data-mural-tipo` separa o que é faixa do que é painel. SÓ o painel de subcoleção cadastrada (`sub:<uuid>`) é âncora de painel: o painel "Sem subcoleção" tem a MESMA chave da faixa e o de subcoleção só em texto
//    (`solta:`) não tem subcoleção para gravar; ponto neles cai na faixa (`pontoParaAncora`).
//  · `medir()` mede na hora (sem passar pelo estado): quem cola ou solta um adesivo precisa da posição de agora, não da última renderização.
//  · Sem `ResizeObserver` (teste, navegador antigo) mede só quando os dados mudam.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { telaParaQuadro, type Retangulo } from "@/lib/mural/ancora";
import type { Vista } from "@/lib/mural/vista";

export type Medidas = { paineis: Retangulo[]; faixas: Retangulo[] };
const SEM_RETANGULOS: readonly Retangulo[] = [];
/** Diferença (px do quadro) abaixo da qual duas medidas são a mesma: ruído de arredondamento não redesenha as notas. */
const TOLERANCIA = 0.5;

/** Mede os painéis de subcoleção e as faixas dentro de `conteudo`, em coordenadas do quadro. `alvo` = a janela que recorta (a origem das coordenadas da tela). */
export function medirRetangulos(alvo: HTMLElement, conteudo: HTMLElement, vista: Vista): Medidas {
  const a = alvo.getBoundingClientRect();
  const ox = a.left + (alvo.clientLeft || 0), oy = a.top + (alvo.clientTop || 0);   // as coordenadas da tela partem do canto de DENTRO da borda da janela (onde o quadro está encostado)
  const saida: Medidas = { paineis: [], faixas: [] };
  for (const el of Array.from(conteudo.querySelectorAll("[data-mural-ancora]"))) {
    const chave = el.getAttribute("data-mural-ancora");
    const tipo = el.getAttribute("data-mural-tipo");
    if (!chave || (tipo !== "faixa" && !(tipo === "painel" && chave.startsWith("sub:")))) continue;
    const r = el.getBoundingClientRect();
    const de = telaParaQuadro({ x: r.left - ox, y: r.top - oy }, vista);
    const ate = telaParaQuadro({ x: r.right - ox, y: r.bottom - oy }, vista);
    (tipo === "faixa" ? saida.faixas : saida.paineis).push({ chave, x: de.x, y: de.y, w: ate.x - de.x, h: ate.y - de.y });
  }
  return saida;
}

const iguais = (a: readonly Retangulo[], b: readonly Retangulo[]): boolean =>
  a.length === b.length && a.every((r, i) => r.chave === b[i].chave && Math.abs(r.x - b[i].x) < TOLERANCIA && Math.abs(r.y - b[i].y) < TOLERANCIA && Math.abs(r.w - b[i].w) < TOLERANCIA && Math.abs(r.h - b[i].h) < TOLERANCIA);

/**
 * `retangulos` (estado, painéis + faixas) alimenta a camada dos adesivos; `medir` mede na hora. `quando` = o que, ao mudar, refaz a medida (os dados do quadro). `ativo` = há adesivo a desenhar: sem adesivo nada é medido
 * nem observado (o quadro sem adesivos não paga nada). `vistaAtual` lê a vista de agora (o hook do zoom a guarda numa ref).
 */
export function useRetangulosDoQuadro(
  alvoRef: RefObject<HTMLElement | null>, conteudoRef: RefObject<HTMLElement | null>, vistaAtual: () => Vista, quando: unknown, ativo: boolean,
): { retangulos: readonly Retangulo[]; medir: () => Medidas } {
  const [retangulos, setRetangulos] = useState<readonly Retangulo[]>(SEM_RETANGULOS);
  const vistaRef = useRef(vistaAtual);
  useEffect(() => { vistaRef.current = vistaAtual; });

  const medir = useCallback((): Medidas => {
    const a = alvoRef.current, c = conteudoRef.current;
    return a && c ? medirRetangulos(a, c, vistaRef.current()) : { paineis: [], faixas: [] };
  }, [alvoRef, conteudoRef]);

  const atualizar = useCallback(() => {
    const m = medir();
    const todos = [...m.paineis, ...m.faixas];
    setRetangulos((antes) => (iguais(antes, todos) ? antes : todos));
  }, [medir]);

  useLayoutEffect(() => {
    if (!ativo) { setRetangulos((antes) => (antes.length === 0 ? antes : SEM_RETANGULOS)); return; }
    atualizar();
    const c = conteudoRef.current;
    if (!c || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => atualizar());
    ro.observe(c);
    for (const el of Array.from(c.querySelectorAll("[data-mural-ancora]"))) ro.observe(el);
    return () => ro.disconnect();
  }, [ativo, quando, atualizar, conteudoRef]);

  return { retangulos, medir };
}
