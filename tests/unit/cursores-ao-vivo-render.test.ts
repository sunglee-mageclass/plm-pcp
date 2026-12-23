// @vitest-environment happy-dom
// Mural — Task 13: <CursoresAoVivo> desenhado de verdade (react-dom/client + happy-dom; sem testing-library, `createElement`).
// O componente é BURRO: recebe a lista de cursores e um `resolver` (âncora → ponto do quadro); desenha só os que resolvem.
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Ancora, Ponto } from "@/lib/mural/ancora";
import { CHART_CATEGORICAL } from "@/lib/chart-colors";
import { corDoCursor, type CursorRemoto } from "@/lib/mural/cursor";
import { CursoresAoVivo } from "@/components/shared/CursoresAoVivo";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const cur = (chave: string, nome: string, ancora: Ancora): CursorRemoto => ({ chave, userId: chave.split("::")[0], nome, ancora, visto: 0 });
const limpezas: Array<() => void> = [];
afterEach(() => { for (const f of limpezas.splice(0)) f(); });

function desenhar(props: Parameters<typeof CursoresAoVivo>[0]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(CursoresAoVivo, props)); });
  limpezas.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return { container, rerender: (p: Parameters<typeof CursoresAoVivo>[0]) => act(() => { root.render(createElement(CursoresAoVivo, p)); }) };
}
const setas = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>("[data-cursor-ao-vivo]"));

// o quadro tem 2 faixas conhecidas; "sub:fora" não está na tela
const PONTOS: Record<string, Ponto> = { "faixa:a": { x: 100, y: 200 }, "faixa:b": { x: 400, y: 50 } };
const resolver = (a: Ancora): Ponto | null => { const p = PONTOS[a.chave]; return p ? { x: p.x + a.dx, y: p.y + a.dy } : null; };

describe("<CursoresAoVivo>", () => {
  it("desenha seta e nome de cada cursor que resolve; ignora o que nao resolve", () => {
    const { container } = desenhar({
      cursores: [
        cur("u1::a", "Ana", { chave: "faixa:a", dx: 10, dy: 20 }),
        cur("u2::a", "Bruno", { chave: "faixa:b", dx: 0, dy: 5 }),
        cur("u3::a", "Carla", { chave: "sub:fora", dx: 1, dy: 1 }),
      ],
      resolver,
    });
    const lista = setas(container);
    expect(lista.map((e) => e.getAttribute("data-cursor-ao-vivo"))).toEqual(["u1::a", "u2::a"]);
    expect(lista[0].textContent).toContain("Ana");
    expect(lista[1].textContent).toContain("Bruno");
    expect(container.textContent).not.toContain("Carla");
    for (const e of lista) expect(e.querySelector("svg")).not.toBeNull();   // a seta
    // o lugar = o ponto que o `resolver` devolveu (110, 220) e (400, 55), em px do quadro
    expect(lista[0].getAttribute("style")).toContain("translate(110px, 220px)");
    expect(lista[1].getAttribute("style")).toContain("translate(400px, 55px)");
  });

  it("o resolver recebe a âncora de cada cursor", () => {
    const espiao = vi.fn(() => null);
    const a1: Ancora = { chave: "faixa:a", dx: 1, dy: 2 };
    desenhar({ cursores: [cur("u1::a", "Ana", a1)], resolver: espiao });
    expect(espiao).toHaveBeenCalledWith(a1);
  });

  it("a seta tem a cor da pessoa (categórica, pelo userId) e a mesma pessoa em 2 abas tem a mesma cor", () => {
    const { container } = desenhar({
      cursores: [
        cur("u1::a", "Ana", { chave: "faixa:a", dx: 0, dy: 0 }),
        cur("u1::b", "Ana", { chave: "faixa:b", dx: 0, dy: 0 }),
        cur("u2::a", "Bruno", { chave: "faixa:a", dx: 5, dy: 5 }),
      ],
      resolver,
    });
    const lista = setas(container);
    expect(lista).toHaveLength(3);                       // 2 abas da Ana = 2 setas (a chave é por aba)
    const cor = (e: HTMLElement) => e.getAttribute("data-cor") ?? "";
    expect(cor(lista[0])).toBe(corDoCursor("u1"));
    expect(cor(lista[1])).toBe(cor(lista[0]));
    expect(cor(lista[2])).toBe(corDoCursor("u2"));
    for (const e of lista) expect(CHART_CATEGORICAL).toContain(cor(e) as (typeof CHART_CATEGORICAL)[number]);
    expect(lista[0].querySelector("path")?.getAttribute("fill")).toBe(corDoCursor("u1"));
  });

  it("sem cursor nenhum (ou nenhum que resolva) não desenha nada, e a camada nunca pega o ponteiro", () => {
    const vazio = desenhar({ cursores: [], resolver });
    expect(setas(vazio.container)).toHaveLength(0);
    const semResolver = desenhar({ cursores: [cur("u1::a", "Ana", { chave: "sub:fora", dx: 0, dy: 0 })], resolver });
    expect(setas(semResolver.container)).toHaveLength(0);
    const com = desenhar({ cursores: [cur("u1::a", "Ana", { chave: "faixa:a", dx: 0, dy: 0 })], resolver });
    const camada = com.container.firstElementChild as HTMLElement;
    expect(camada.className).toContain("pointer-events-none");
    expect(camada.className).toContain("absolute");
    expect(camada.getAttribute("aria-hidden")).toBe("true");
  });

  it("acompanha a mudança: o cursor que sai da lista some, o que resolve passa a aparecer", () => {
    const a = cur("u1::a", "Ana", { chave: "faixa:a", dx: 0, dy: 0 });
    const b = cur("u2::a", "Bruno", { chave: "faixa:b", dx: 0, dy: 0 });
    const { container, rerender } = desenhar({ cursores: [a, b], resolver });
    expect(setas(container)).toHaveLength(2);
    rerender({ cursores: [b], resolver });
    expect(setas(container).map((e) => e.getAttribute("data-cursor-ao-vivo"))).toEqual(["u2::a"]);
    rerender({ cursores: [b], resolver: () => null });
    expect(setas(container)).toHaveLength(0);
  });

  it("escala: no quadro com zoom 2 a seta é desenhada pela metade, para continuar do mesmo tamanho na tela", () => {
    const c = cur("u1::a", "Ana", { chave: "faixa:a", dx: 0, dy: 0 });
    const normal = desenhar({ cursores: [c], resolver });
    expect(setas(normal.container)[0].getAttribute("style")).toContain("scale(1)");
    const zoom2 = desenhar({ cursores: [c], resolver, escala: 2 });
    expect(setas(zoom2.container)[0].getAttribute("style")).toContain("scale(0.5)");
    const absurdo = desenhar({ cursores: [c], resolver, escala: 0 });
    expect(setas(absurdo.container)[0].getAttribute("style")).toContain("scale(1)");   // escala sem sentido = 1, nunca divide por zero
  });

  it("o nome vai num rótulo legível (fundo do cartão, sem texto sobre a cor) e nunca estoura", () => {
    const longo = "N".repeat(200);
    const { container } = desenhar({ cursores: [cur("u1::a", longo, { chave: "faixa:a", dx: 0, dy: 0 })], resolver });
    const rotulo = setas(container)[0].querySelector<HTMLElement>("[data-cursor-nome]");
    expect(rotulo).not.toBeNull();
    expect(rotulo!.className).toContain("bg-card");
    expect(rotulo!.className).toContain("truncate");
    expect(rotulo!.textContent).toBe(longo);   // o corte é do CSS (truncate), não do texto
  });
});
