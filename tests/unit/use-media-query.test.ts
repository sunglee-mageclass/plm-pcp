// @vitest-environment happy-dom
/**
 * `useMediaQuery` — o hook mínimo que diz se uma media query casa AGORA (e avisa quando muda).
 * Nasceu para o corvo: ele troca de lugar no MESMO corte do Sheet do Planejamento (`sm` = 40rem = 640 px), não nos 768 px do `useIsMobile`.
 * Como o `use-mobile.tsx`, o valor inicial é SÍNCRONO (nada de renderizar o lado errado por um quadro e saltar depois).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useMediaQuery } from "@/hooks/use-media-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Ouvinte = (e: { matches: boolean }) => void;
/** `matchMedia` falso e controlável: `matches` é o que a query "casa" agora; `mudar()` dispara o evento `change` de quem está ouvindo. */
function matchMediaFalso(inicial: boolean) {
  const estado = { matches: inicial, ouvintes: new Set<Ouvinte>(), consultas: [] as string[] };
  const mm = (query: string) => {
    estado.consultas.push(query);
    return {
      get matches() { return estado.matches; },
      media: query,
      addEventListener: (_t: string, f: Ouvinte) => { estado.ouvintes.add(f); },
      removeEventListener: (_t: string, f: Ouvinte) => { estado.ouvintes.delete(f); },
    } as unknown as MediaQueryList;
  };
  return { estado, mm, mudar: (v: boolean) => { estado.matches = v; estado.ouvintes.forEach((f) => f({ matches: v })); } };
}

let root: Root | null = null;
let el: HTMLElement | null = null;
const original = window.matchMedia;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  el?.remove();
  root = null; el = null;
  window.matchMedia = original;
  vi.restoreAllMocks();
});

/** Monta um componente que registra o valor do hook A CADA render (o 1º registro é o valor do 1º paint). */
async function montar(query: string, padrao?: boolean) {
  const vistos: boolean[] = [];
  function Sonda() {
    const v = padrao === undefined ? useMediaQuery(query) : useMediaQuery(query, padrao);
    vistos.push(v);
    return createElement("span", { "data-v": String(v) });
  }
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(createElement(Sonda)); });
  return { vistos, valor: () => el!.querySelector("span")!.getAttribute("data-v") };
}

describe("useMediaQuery", () => {
  it("o PRIMEIRO render já traz o valor certo (síncrono, sem `false` de passagem) — casando e não casando", async () => {
    const a = matchMediaFalso(true);
    window.matchMedia = a.mm;
    const m1 = await montar("(min-width: 40rem)");
    expect(m1.vistos[0]).toBe(true);
    await act(async () => root!.unmount()); el!.remove(); root = null;

    const b = matchMediaFalso(false);
    window.matchMedia = b.mm;
    const m2 = await montar("(min-width: 40rem)", true); // o `padrao` NÃO manda quando há matchMedia
    expect(m2.vistos[0]).toBe(false);
    expect(b.estado.consultas).toContain("(min-width: 40rem)");
  });

  it("acompanha a mudança (o evento `change`) e re-renderiza com o valor novo", async () => {
    const f = matchMediaFalso(true);
    window.matchMedia = f.mm;
    const m = await montar("(min-width: 40rem)");
    expect(m.valor()).toBe("true");
    await act(async () => { f.mudar(false); });
    expect(m.valor()).toBe("false");
    await act(async () => { f.mudar(true); });
    expect(m.valor()).toBe("true");
  });

  it("para de ouvir ao desmontar (nada de ouvinte vazando)", async () => {
    const f = matchMediaFalso(true);
    window.matchMedia = f.mm;
    await montar("(min-width: 40rem)");
    expect(f.estado.ouvintes.size).toBe(1);
    await act(async () => root!.unmount()); el!.remove(); root = null;
    expect(f.estado.ouvintes.size).toBe(0);
  });

  it("sem `matchMedia` (ambiente sem a API) devolve o `padrao` — e `false` se ele não for dado — sem quebrar", async () => {
    (window as any).matchMedia = undefined;
    const sem = await montar("(min-width: 40rem)");
    expect(sem.vistos[0]).toBe(false);
    await act(async () => root!.unmount()); el!.remove(); root = null;
    const com = await montar("(min-width: 40rem)", true);
    expect(com.vistos[0]).toBe(true);
    expect(com.valor()).toBe("true");
  });
});
